import { describe, expect, it } from 'vitest';
import { botAction } from './bot';
import { applyAction, createGame, viewFor, type GameState } from './engine';
import { MAX_PLAYERS, MIN_PLAYERS } from './rules';
import { dealt, rng, seats } from './testing';

/** Makes the first available bot move. An illegal move throws RuleError and fails the test. */
function step(s: GameState, r: () => number, skip?: string): GameState | null {
  for (const p of s.seats) {
    const action = p.id === skip ? null : botAction(viewFor(s, p.id), r);
    if (action) return applyAction(s, p.id, action, r);
  }
  return null;
}

function play(n: number, seed: number): GameState {
  const r = rng(seed);
  let s = applyAction(createGame(seats(n), {}, r), null, { type: 'beginRound' });
  for (let moves = 0; s.phase !== 'gameOver'; moves++) {
    if (moves > 5000) throw new Error('The game does not end');
    const next = step(s, r);
    if (!next) throw new Error(`No bot can move in ${s.phase}`);
    s = next;
  }
  return s;
}

describe('bots', () => {
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    it(`finish legal games with ${n} players, won by either side`, () => {
      const winners = new Set(Array.from({ length: 100 }, (_, i) => play(n, (i + 1) * 7919).winner));
      expect(winners).toEqual(new Set(['village', 'wolf']));
    });
  }

  it('in a pack follow the human Werewolf', () => {
    const r = rng(5);
    let s = dealt(['werewolf', 'werewolf', 'werewolf', 'seer', 'doctor', ...Array(7).fill('villager')]);
    for (let next: GameState | null = s; next; next = step(s, r, 'p0')) s = next;
    const picked = s.nightPicks.find((p) => p.actor === 'p1')!.target;
    const target = ['p5', 'p6'].find((id) => id !== picked)!;
    s = applyAction(s, 'p0', { type: 'nightPick', target });
    for (let i = 0; i < 2; i++) s = step(s, r, 'p0')!;
    expect(s.phase).toBe('discussion');
    expect(s.nights[0]!.attacked).toBe(target);
  });

  it('the Seer votes for a Werewolf they found', () => {
    let s = dealt(['werewolf', 'seer', 'doctor', 'villager', 'villager']);
    s = applyAction(s, 'p1', { type: 'nightPick', target: 'p0' });
    s = applyAction(applyAction(s, null, { type: 'timeout' }), null, { type: 'timeout' });
    expect(botAction(viewFor(s, 'p1'))).toEqual({ type: 'vote', target: 'p0' });
  });
});
