import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomStore, type Room } from './rooms';
import { MAX_PLAYERS, PHASE_SECONDS, REVEAL_SECONDS } from '../shared/rules';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const REVEAL = REVEAL_SECONDS * 1000;
const NIGHT = PHASE_SECONDS.night * 1000;
const DISCUSSION = PHASE_SECONDS.discussion * 1000;

function setup(speed: 'off' | 'normal' = 'normal') {
  const changes: Room[] = [];
  const store = new RoomStore((r) => changes.push(r));
  const { room, player: host } = store.create('Host');
  for (const n of ['B', 'C', 'D', 'E']) store.join(room.code, n);
  store.setTimers(room, host.id, speed);
  store.start(room, host.id);
  return { store, room, host, changes };
}

describe('rooms', () => {
  it('lets a player back into their seat mid-game, but nobody new', () => {
    const { store, room } = setup();
    const p = room.players[2]!;
    expect(store.resume(room.code, p.token).player.id).toBe(p.id);
    expect(() => store.resume(room.code, 'wrong')).toThrow(/gone/);
    expect(() => store.join(room.code, 'Late')).toThrow(/started/);
  });
});

describe('phase timers', () => {
  it('run through the reveal, night, discussion and vote', () => {
    const { store, room } = setup();
    expect(room.game!.phase).toBe('reveal');
    vi.advanceTimersByTime(REVEAL);
    expect(room.game!.phase).toBe('night');
    expect(store.stateFor(room, room.hostId).deadline!.totalMs).toBe(NIGHT);
    vi.advanceTimersByTime(NIGHT);
    expect(room.game!.phase).toBe('discussion');
    vi.advanceTimersByTime(DISCUSSION);
    expect(room.game!.phase).toBe('vote');
    vi.advanceTimersByTime(PHASE_SECONDS.vote * 1000);
    expect([room.game!.phase, room.game!.day]).toEqual(['night', 2]);
  });

  it('keep one deadline while players act, and drop it when the phase ends early', () => {
    const { store, room } = setup();
    vi.advanceTimersByTime(REVEAL + NIGHT + 20_000);
    const [a, b, c] = room.players;
    store.act(room, a!.id, { type: 'ready' });
    expect(store.stateFor(room, a!.id).deadline!.msLeft).toBe(DISCUSSION - 20_000);
    store.act(room, b!.id, { type: 'ready' });
    store.act(room, c!.id, { type: 'ready' });
    expect(room.game!.phase).toBe('vote');
    expect(store.stateFor(room, a!.id).deadline!.msLeft).toBe(PHASE_SECONDS.vote * 1000);
  });

  it('are absent when turned off', () => {
    const { store, room } = setup('off');
    vi.advanceTimersByTime(REVEAL);
    expect(store.stateFor(room, room.hostId).deadline).toBeNull();
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(room.game!.phase).toBe('night');
  });

  it('reject malformed and server-only actions from players', () => {
    const { store, room } = setup();
    for (const bad of [{ type: 'timeout' }, { type: 'beginRound' }, { type: 'x' }, {}, null, undefined, 'ready']) {
      expect(() => store.act(room, room.hostId, bad as never)).toThrow();
    }
    expect(room.game!.phase).toBe('reveal');
  });
});

describe('bots', () => {
  function solo(bots = 4) {
    const changes: Room[] = [];
    const store = new RoomStore((r) => changes.push(r), { bots: true });
    const { room, player: host } = store.create('Host');
    store.setTimers(room, host.id, 'off');
    store.addBots(room, host.id, bots);
    return { store, room, host, changes };
  }

  it('are refused unless enabled', () => {
    const store = new RoomStore(() => {});
    const { room, player } = store.create('Host');
    expect(() => store.addBots(room, player.id, 4)).toThrow(/development/);
    expect(() => store.setPlayAs(room, player.id, 'seer')).toThrow(/development/);
    expect(room.players).toHaveLength(1);
  });

  it('fill the room up to the cap with unique names, for the host only', () => {
    const { store, room, host } = solo(50);
    expect(room.players).toHaveLength(MAX_PLAYERS);
    expect(new Set(room.players.map((p) => p.name)).size).toBe(MAX_PLAYERS);
    expect(() => store.addBots(room, host.id, 1)).toThrow(/full/);
    expect(() => store.addBots(room, room.players[1]!.id, 1)).toThrow(/host/);
    for (const bad of [0, -1, 1.5, '2', undefined]) expect(() => store.addBots(room, host.id, bad)).toThrow(/Invalid/);
  });

  it('never become host, and do not keep a room alive', () => {
    const { store, room, host } = solo();
    const { player: second } = store.join(room.code, 'Second');
    expect(store.remove(room, host.id)).toBe(true);
    expect(room.hostId).toBe(second.id);
    expect(store.remove(room, second.id)).toBe(false);
    expect(store.rooms.size).toBe(0);
  });

  it('act at night on their own, then wait for the human', () => {
    const { store, room, host } = solo();
    store.start(room, host.id);
    vi.advanceTimersByTime(REVEAL + 60_000);
    expect(room.game!.phase).toBe('night');
    expect(room.game!.nightPicks).toHaveLength(4);
    expect(room.botTimer).toBeNull();
  });

  it('stop when the game ends early', () => {
    const { store, room, host, changes } = solo();
    store.start(room, host.id);
    vi.advanceTimersByTime(REVEAL);
    store.endGame(room, host.id);
    const before = changes.length;
    vi.advanceTimersByTime(60_000);
    expect(room.game).toBeNull();
    expect(changes.length).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('let the only human choose a role, until a second one joins', () => {
    const { store, room, host } = solo();
    expect(() => store.setPlayAs(room, host.id, 'witch')).toThrow(/role/);
    for (let i = 0; i < 20; i++) {
      store.setPlayAs(room, host.id, 'werewolf');
      store.start(room, host.id);
      expect(room.game!.roles[host.id]).toBe('werewolf');
      store.endGame(room, host.id);
    }
    store.join(room.code, 'Second');
    expect(room.playAs).toBeNull();
    expect(() => store.setPlayAs(room, host.id, 'seer')).toThrow(/role/);
  });
});
