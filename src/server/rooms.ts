import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { RuleError, applyAction, createGame, stepKey, viewFor, type GameState, type PlayerAction } from '../shared/engine';
import { botAction } from '../shared/bot';
import {
  MAX_PLAYERS, MIN_PLAYERS, REVEAL_SECONDS, TIMER_SPEEDS, phaseSeconds, roleSet, type Role, type TimerSpeed,
} from '../shared/rules';
import type { RoomState, Session } from '../shared/protocol';

export interface Player { id: string; name: string; token: string; sockets: Set<string>; isBot: boolean }

export interface Room {
  code: string;
  hostId: string;
  players: Player[];
  timerSpeed: TimerSpeed;
  /** Role the only human will be dealt; null = random. */
  playAs: Role | null;
  game: GameState | null;
  /** The running countdown: role reveal or a timed phase. `key` is the game step it belongs to. */
  timer: { key: string; endsAt: number; totalMs: number; handle: NodeJS.Timeout } | null;
  /** The next bot move. `key` is the game step it was queued in. */
  botTimer: { key: string; handle: NodeJS.Timeout } | null;
  lastActivity: number;
}

export class UserError extends Error {}

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_ROOMS = 1000;
const ROOM_TTL_MS = 3 * 60 * 60 * 1000;
const MAX_NAME = 20;
/** Each bot move waits a random time in this range, so a person can follow along. */
const BOT_DELAY_MS = [1000, 2000] as const;
const BOT_NAMES = [
  'Ada', 'Bram', 'Clara', 'Dmitri', 'Elsa', 'Felix', 'Greta', 'Hugo', 'Ingrid', 'Jonas', 'Klara', 'Ludwig', 'Marta',
  'Nils', 'Olga',
];

/** Holds all rooms in memory. `onChange` is called whenever a room's players must be re-sent their state. */
export class RoomStore {
  rooms = new Map<string, Room>();
  /** `options.bots` turns on the solo testing features: bots and choosing your role. */
  constructor(private onChange: (room: Room) => void, private options: { bots: boolean } = { bots: false }) {}

  private newCode(): string {
    for (;;) {
      const code = Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }

  private cleanName(name: unknown): string {
    if (typeof name !== 'string') throw new UserError('Enter a name');
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
    if (!clean) throw new UserError('Enter a name');
    return clean;
  }

  private newPlayer(name: string, isBot = false): Player {
    return { id: randomBytes(6).toString('hex'), name, token: randomUUID(), sockets: new Set(), isBot };
  }

  get(code: unknown): Room {
    const room = typeof code === 'string' ? this.rooms.get(code.trim().toUpperCase()) : undefined;
    if (!room) throw new UserError('Room not found. Check the code.');
    return room;
  }

  touch(room: Room) {
    room.lastActivity = Date.now();
  }

  create(name: unknown): { room: Room; player: Player } {
    if (this.rooms.size >= MAX_ROOMS) throw new UserError('The server is full, try again later');
    const player = this.newPlayer(this.cleanName(name));
    const room: Room = {
      code: this.newCode(), hostId: player.id, players: [player], timerSpeed: 'normal',
      playAs: null, game: null, timer: null, botTimer: null, lastActivity: Date.now(),
    };
    this.rooms.set(room.code, room);
    return { room, player };
  }

  join(code: unknown, name: unknown): { room: Room; player: Player } {
    const room = this.get(code);
    const clean = this.cleanName(name);
    if (room.game) throw new UserError('This game has already started');
    if (room.players.length >= MAX_PLAYERS) throw new UserError(`This room is full (${MAX_PLAYERS} players)`);
    if (room.players.some((p) => p.name.toLowerCase() === clean.toLowerCase())) {
      throw new UserError('Someone in this room already has that name');
    }
    const player = this.newPlayer(clean);
    room.players.push(player);
    this.checkPlayAs(room);
    this.touch(room);
    return { room, player };
  }

  resume(code: unknown, token: unknown): { room: Room; player: Player } {
    const room = this.get(code);
    const player = room.players.find((p) => p.token === token);
    if (!player) throw new UserError('Your seat in this room is gone');
    return { room, player };
  }

  /** Removes a player from the lobby. Returns false when the room was deleted. */
  remove(room: Room, playerId: string): boolean {
    if (room.game) throw new UserError('You cannot leave during a game');
    room.players = room.players.filter((p) => p.id !== playerId);
    const heir = room.players.find((p) => !p.isBot);
    if (!heir) {
      this.delete(room);
      return false;
    }
    if (room.hostId === playerId) room.hostId = heir.id;
    this.checkPlayAs(room);
    this.touch(room);
    return true;
  }

  requireHost(room: Room, playerId: string) {
    if (room.hostId !== playerId) throw new UserError('Only the host can do that');
  }

  setTimers(room: Room, playerId: string, speed: unknown) {
    this.requireHost(room, playerId);
    if (room.game) throw new UserError('The game has started');
    if (typeof speed !== 'string' || !(speed in TIMER_SPEEDS)) throw new UserError('Invalid timer setting');
    room.timerSpeed = speed as TimerSpeed;
    this.touch(room);
  }

  private requireBots(room: Room, playerId: string) {
    if (!this.options.bots) throw new UserError('Bots are only available in development');
    this.requireHost(room, playerId);
    if (room.game) throw new UserError('The game has started');
  }

  /** Adds up to `count` bots, stopping when the room is full. */
  addBots(room: Room, playerId: string, count: unknown) {
    this.requireBots(room, playerId);
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) throw new UserError('Invalid number of bots');
    if (room.players.length >= MAX_PLAYERS) throw new UserError(`This room is full (${MAX_PLAYERS} players)`);
    const taken = new Set(room.players.map((p) => p.name.toLowerCase()));
    const names = BOT_NAMES.filter((name) => !taken.has(name.toLowerCase()));
    for (const name of names.slice(0, Math.min(count, MAX_PLAYERS - room.players.length))) {
      room.players.push(this.newPlayer(name, true));
    }
    this.checkPlayAs(room);
    this.touch(room);
  }

  setPlayAs(room: Room, playerId: string, role: unknown) {
    this.requireBots(room, playerId);
    if (role !== null && !this.canPlayAs(room, role)) {
      throw new UserError('You can only choose a role in this game, and only when everyone else is a bot');
    }
    room.playAs = role as Role | null;
    this.touch(room);
  }

  private canPlayAs(room: Room, role: unknown): boolean {
    return room.players.filter((p) => !p.isBot).length === 1
      && roleSet(room.players.length).includes(role as Role);
  }

  /** Goes back to a random role when a change of players rules out the chosen one. */
  private checkPlayAs(room: Room) {
    if (room.playAs && !this.canPlayAs(room, room.playAs)) room.playAs = null;
  }

  start(room: Room, playerId: string) {
    this.requireHost(room, playerId);
    if (room.game) throw new UserError('The game has already started');
    const n = room.players.length;
    if (n < MIN_PLAYERS || n > MAX_PLAYERS) throw new UserError(`You need ${MIN_PLAYERS}–${MAX_PLAYERS} players`);
    room.game = createGame(room.players.map((p) => ({ id: p.id, name: p.name })), {
      forced: room.playAs ? { id: room.hostId, role: room.playAs } : undefined,
    });
    this.schedule(room);
    this.touch(room);
  }

  endGame(room: Room, playerId: string) {
    this.requireHost(room, playerId);
    this.clearTimer(room);
    this.clearBotTimer(room);
    room.game = null;
    this.touch(room);
  }

  act(room: Room, playerId: string, action: PlayerAction) {
    if (!room.game) throw new UserError('No game in progress');
    const type = (action as { type?: unknown } | null)?.type;
    if (type === 'beginRound' || type === 'timeout') throw new UserError('Invalid action');
    try {
      room.game = applyAction(room.game, playerId, action);
    } catch (e) {
      if (e instanceof RuleError) throw new UserError(e.message);
      throw new UserError('Invalid action');
    }
    this.schedule(room);
    this.touch(room);
  }

  /** Starts a countdown when the game reaches a new timed step; on expiry, applies the timeout defaults. */
  schedule(room: Room) {
    this.scheduleBot(room);
    const game = room.game;
    const key = game ? stepKey(game) : null;
    if (key !== null && room.timer?.key === key) return;
    this.clearTimer(room);
    if (!game || key === null) return;
    const secs = game.phase === 'reveal' ? REVEAL_SECONDS : phaseSeconds(game.phase, room.timerSpeed);
    if (secs === null) return;
    const totalMs = secs * 1000;
    const handle = setTimeout(() => {
      room.timer = null;
      if (!room.game || stepKey(room.game) !== key) return;
      room.game = applyAction(room.game, null, { type: 'timeout' });
      this.schedule(room);
      this.onChange(room);
    }, totalMs);
    room.timer = { key, endsAt: Date.now() + totalMs, totalMs, handle };
  }

  /** Queues the next bot move, if any bot has one to make. Moves are made one at a time. */
  private scheduleBot(room: Room) {
    const key = room.game ? stepKey(room.game) : null;
    if (key !== null && room.botTimer?.key === key) return;
    this.clearBotTimer(room);
    const { game } = room;
    if (!game || key === null) return;
    if (!room.players.some((p) => p.isBot && botAction(viewFor(game, p.id)))) return;
    const [min, max] = BOT_DELAY_MS;
    const handle = setTimeout(() => {
      room.botTimer = null;
      if (!room.game || stepKey(room.game) !== key) return;
      for (const p of room.players) {
        const action = p.isBot ? botAction(viewFor(room.game, p.id)) : null;
        if (!action) continue;
        this.act(room, p.id, action);
        this.onChange(room);
        return;
      }
    }, min + Math.random() * (max - min));
    room.botTimer = { key, handle };
  }

  private clearBotTimer(room: Room) {
    if (room.botTimer) clearTimeout(room.botTimer.handle);
    room.botTimer = null;
  }

  private clearTimer(room: Room) {
    if (room.timer) clearTimeout(room.timer.handle);
    room.timer = null;
  }

  delete(room: Room) {
    this.clearTimer(room);
    this.clearBotTimer(room);
    this.rooms.delete(room.code);
  }

  sweep(now = Date.now()) {
    for (const room of this.rooms.values()) {
      if (now - room.lastActivity > ROOM_TTL_MS) this.delete(room);
    }
  }

  session(room: Room, player: Player): Session {
    return { code: room.code, token: player.token, playerId: player.id };
  }

  stateFor(room: Room, playerId: string): RoomState {
    return {
      code: room.code,
      hostId: room.hostId,
      players: room.players.map((p) => ({ id: p.id, name: p.name, connected: p.isBot || p.sockets.size > 0, isBot: p.isBot })),
      timerSpeed: room.timerSpeed,
      playAs: room.playAs,
      deadline: room.timer ? { msLeft: Math.max(0, room.timer.endsAt - Date.now()), totalMs: room.timer.totalMs } : null,
      game: room.game ? viewFor(room.game, playerId) : null,
    };
  }
}
