import type { PlayerAction, PlayerView } from './engine';
import type { Role, TimerSpeed } from './rules';

export interface LobbyPlayer { id: string; name: string; connected: boolean; isBot: boolean }

export interface RoomState {
  code: string;
  hostId: string;
  players: LobbyPlayer[];
  timerSpeed: TimerSpeed;
  /** Role the only human asked to be dealt (development only); null = random. */
  playAs: Role | null;
  /** Time left on the current phase's countdown (role reveal or a timed phase), when one is running. */
  deadline: { msLeft: number; totalMs: number } | null;
  game: PlayerView | null;
}

export interface Session { code: string; token: string; playerId: string }

export type Ack<T = undefined> = (res: { ok: true; data: T } | { ok: false; error: string }) => void;

export interface ClientToServer {
  createRoom: (p: { name: string }, ack: Ack<Session>) => void;
  joinRoom: (p: { code: string; name: string }, ack: Ack<Session>) => void;
  resume: (p: { code: string; token: string }, ack: Ack<Session>) => void;
  leaveRoom: (ack: Ack) => void;
  setTimers: (p: { speed: TimerSpeed }, ack: Ack) => void;
  /** Development only. */
  addBots: (p: { count: number }, ack: Ack) => void;
  /** Development only. */
  setPlayAs: (p: { role: Role | null }, ack: Ack) => void;
  kick: (p: { playerId: string }, ack: Ack) => void;
  startGame: (ack: Ack) => void;
  backToLobby: (ack: Ack) => void;
  action: (p: { action: PlayerAction }, ack: Ack) => void;
}

export interface ServerToClient {
  state: (s: RoomState) => void;
  kicked: () => void;
}
