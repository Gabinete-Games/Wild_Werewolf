/** Helpers shared by the tests. */
import { applyAction, createGame, type GameState, type Seat } from './engine';
import type { Role } from './rules';

export const seats = (n: number): Seat[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));

/** Deterministic RNG for repeatable tests. */
export function rng(seed: number) {
  let x = seed;
  return () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
}

/** A game at night 1, with these roles dealt in seat order (p0, p1...). */
export function dealt(roles: Role[]): GameState {
  const s = createGame(seats(roles.length), {}, rng(1));
  return applyAction({ ...s, roles: Object.fromEntries(roles.map((r, i) => [`p${i}`, r])) }, null, { type: 'beginRound' });
}
