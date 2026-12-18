import { describe, expect, it } from 'vitest';
import { applyAction, createGame, nightTargets, stepKey, viewFor, type GameState } from './engine';
import { MAX_PLAYERS, MIN_PLAYERS, roleSet, type Role } from './rules';
import { dealt, rng, seats } from './testing';

const FIVE: Role[] = ['werewolf', 'seer', 'doctor', 'villager', 'villager'];
const SEVEN: Role[] = ['werewolf', 'werewolf', 'seer', 'doctor', 'villager', 'villager', 'villager'];

type Picks = Record<string, string>;
function night(s: GameState, picks: Picks): GameState {
  for (const [actor, target] of Object.entries(picks)) s = applyAction(s, actor, { type: 'nightPick', target });
  return s;
}
function toVote(s: GameState): GameState {
  return applyAction(s, null, { type: 'timeout' });
}
function ballots(s: GameState, votes: Record<string, string | null>): GameState {
  for (const [actor, target] of Object.entries(votes)) s = applyAction(s, actor, { type: 'vote', target });
  return s;
}
const timeout = (s: GameState, seed = 1) => applyAction(s, null, { type: 'timeout' }, rng(seed));

describe('setup', () => {
  it('deals one Seer, one Doctor and the agreed number of Werewolves', () => {
    for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
      const dealtRoles = Object.values(createGame(seats(n), {}, rng(n)).roles);
      const count = (r: Role) => dealtRoles.filter((x) => x === r).length;
      expect(dealtRoles).toHaveLength(n);
      expect([count('seer'), count('doctor')]).toEqual([1, 1]);
      expect(count('werewolf')).toBe(n <= 6 ? 1 : n <= 11 ? 2 : 3);
    }
  });

  it('refuses too few or too many players', () => {
    expect(() => createGame(seats(MIN_PLAYERS - 1))).toThrow(/needs/);
    expect(() => createGame(seats(MAX_PLAYERS + 1))).toThrow(/needs/);
  });

  it('can force a role, leaving the role set intact', () => {
    for (const role of new Set(roleSet(8))) {
      const s = createGame(seats(8), { forced: { id: 'p2', role } }, rng(31));
      expect(s.roles['p2']).toBe(role);
      expect(Object.values(s.roles).sort()).toEqual(roleSet(8).sort());
    }
  });
});

describe('night', () => {
  it('kills the victim once everyone has acted', () => {
    let s = night(dealt(FIVE), { p0: 'p3', p1: 'p0', p2: 'p4', p3: 'p0' });
    expect(s.phase).toBe('night');
    s = night(s, { p4: 'p0' });
    expect(s.phase).toBe('discussion');
    expect(s.dead).toEqual(['p3']);
  });

  it('spares a protected victim', () => {
    const s = night(dealt(FIVE), { p0: 'p3', p1: 'p0', p2: 'p3', p3: 'p0', p4: 'p0' });
    expect(s.dead).toEqual([]);
    expect(viewFor(s, 'p3').nights).toEqual([{ day: 1, killed: null, details: null }]);
  });

  it('waits until the Werewolves agree, letting only them change their pick', () => {
    let s = night(dealt(SEVEN), { p0: 'p4', p1: 'p5', p2: 'p0', p3: 'p3', p4: 'p0', p5: 'p0', p6: 'p0' });
    expect(s.phase).toBe('night');
    expect(() => night(s, { p2: 'p1' })).toThrow(/already/);
    s = night(s, { p0: 'p5' });
    expect(s.phase).toBe('discussion');
    expect(s.dead).toEqual(['p5']);
  });

  it('does not let the Doctor protect the same player two nights in a row', () => {
    let s = night(dealt(SEVEN), { p3: 'p3' });
    s = timeout(toVote(timeout(s)));
    expect([s.phase, s.day]).toEqual(['night', 2]);
    expect(() => night(s, { p3: 'p3' })).toThrow(/cannot choose/);
    s = timeout(toVote(timeout(night(s, { p3: 'p4' }))));
    expect(nightTargets(s, 'p3')).toContain('p3');
    expect(nightTargets(s, 'p3')).not.toContain('p4');
  });

  it('refuses Werewolves attacking each other, self-checks, and unknown players', () => {
    const s = dealt(SEVEN);
    expect(() => night(s, { p0: 'p1' })).toThrow(/cannot choose/);
    expect(() => night(s, { p2: 'p2' })).toThrow(/cannot choose/);
    expect(() => night(s, { p4: 'nobody' })).toThrow(/cannot choose/);
    expect(() => night(s, { nobody: 'p1' })).toThrow(/Not in this game/);
  });

  it('on timeout uses the top pick, picks a tied one at random, or kills nobody', () => {
    const twelve = roleSet(12); // seer, doctor, 3 werewolves (p2-p4), villagers
    expect(timeout(night(dealt(twelve), { p2: 'p5', p3: 'p6', p4: 'p6' })).dead).toEqual(['p6']);
    const split = night(dealt(SEVEN), { p0: 'p4', p1: 'p5' });
    const victims = new Set(Array.from({ length: 40 }, (_, i) => timeout(split, (i + 1) * 99991).dead[0]));
    expect(victims).toEqual(new Set(['p4', 'p5']));
    expect(timeout(dealt(SEVEN)).dead).toEqual([]);
  });
});

describe('discussion and vote', () => {
  const day = () => timeout(dealt(SEVEN)); // nobody died

  it('starts the vote when more than half the living players are ready', () => {
    let s = day();
    for (const id of ['p0', 'p1', 'p2']) s = applyAction(s, id, { type: 'ready' });
    expect(s.phase).toBe('discussion');
    expect(() => applyAction(s, 'p0', { type: 'ready' })).toThrow(/already/);
    expect(applyAction(s, 'p3', { type: 'ready' }).phase).toBe('vote');
  });

  it('eliminates whoever has the most votes, ignoring abstentions', () => {
    const s = ballots(toVote(day()), { p0: 'p4', p1: 'p4', p2: 'p0', p3: null, p4: null, p5: null, p6: null });
    expect(s.dead).toEqual(['p4']);
    expect([s.phase, s.day]).toEqual(['night', 2]);
  });

  it('eliminates nobody on a tie or when everyone abstains', () => {
    const tie = ballots(toVote(day()), { p0: 'p4', p1: 'p4', p2: 'p0', p3: 'p0', p4: null, p5: null, p6: null });
    expect(tie.dead).toEqual([]);
    expect(tie.votes[0]!.eliminated).toBeNull();
    expect(timeout(toVote(day())).dead).toEqual([]);
  });

  it('counts missing votes as abstentions on timeout', () => {
    const s = timeout(ballots(toVote(day()), { p0: 'p4' }));
    expect(s.dead).toEqual(['p4']);
    expect(s.votes[0]!.timedOut).toHaveLength(6);
  });

  it('refuses self-votes, second votes, and the dead', () => {
    const s = toVote(timeout(night(dealt(SEVEN), { p0: 'p6', p1: 'p6' })));
    expect(() => ballots(s, { p0: 'p0' })).toThrow(/cannot vote/);
    expect(() => ballots(s, { p0: 'p6' })).toThrow(/cannot vote/);
    expect(() => ballots(s, { p6: 'p0' })).toThrow(/dead/);
    expect(() => ballots(ballots(s, { p0: 'p4' }), { p0: 'p5' })).toThrow(/already/);
  });
});

describe('winning', () => {
  it('the village wins when the last Werewolf dies', () => {
    const s = ballots(toVote(timeout(dealt(FIVE))), { p0: null, p1: 'p0', p2: null, p3: null, p4: null });
    expect([s.phase, s.winner]).toEqual(['gameOver', 'village']);
  });

  it('the Werewolves win when they equal the others', () => {
    let s = timeout(night(dealt(FIVE), { p0: 'p1' }));
    expect(s.winner).toBeNull();
    s = timeout(ballots(toVote(s), { p0: 'p2' })); // 1 wolf, 2 villagers
    expect(s.phase).toBe('night');
    s = night(s, { p0: 'p3', p3: 'p0', p4: 'p0' });
    expect([s.phase, s.winner]).toEqual(['gameOver', 'wolf']);
  });
});

describe('secrecy', () => {
  it('does not tell anyone else who has acted at night, or what they chose', () => {
    const before = dealt(SEVEN);
    for (const [actor, target] of [['p0', 'p4'], ['p2', 'p0'], ['p3', 'p4'], ['p4', 'p0']] as const) {
      const after = night(before, { [actor]: target });
      for (const { id } of before.seats) {
        const packmate = actor === 'p0' && id === 'p1';
        if (id === actor || packmate) expect(viewFor(after, id)).not.toEqual(viewFor(before, id));
        else expect(viewFor(after, id)).toEqual(viewFor(before, id));
      }
    }
  });

  it('shows the pack only to Werewolves and the checks only to the Seer', () => {
    const s = night(dealt(SEVEN), { p2: 'p0' });
    expect(viewFor(s, 'p0').card.pack).toEqual(['p1']);
    expect(viewFor(s, 'p2').checks).toEqual([{ day: 1, target: 'p0', isWerewolf: true }]);
    for (const id of ['p2', 'p3', 'p4']) {
      expect(viewFor(s, id).card.pack).toBeNull();
      expect(viewFor(s, id).packPicks).toBeNull();
    }
    for (const id of ['p0', 'p3', 'p4']) expect(viewFor(s, id).checks).toBeNull();
  });

  it('a death reveals no role, to the living or the dead', () => {
    // The Seer dies. Swapping which other player is the Seer must look the same to a Villager.
    const a = timeout(night(dealt(SEVEN), { p0: 'p2', p1: 'p2' }));
    const b = timeout(night(dealt(['werewolf', 'werewolf', 'villager', 'doctor', 'villager', 'seer', 'villager']), { p0: 'p2', p1: 'p2' }));
    expect(a.dead).toEqual(['p2']);
    expect(viewFor(a, 'p4')).toEqual(viewFor(b, 'p4'));
    expect(viewFor(a, 'p2').allRoles).toBeNull();
  });

  it('hides ballots until the vote is over', () => {
    const s = toVote(timeout(dealt(SEVEN)));
    expect(viewFor(ballots(s, { p0: 'p4' }), 'p5')).toEqual(viewFor(ballots(s, { p0: null }), 'p5'));
  });

  it('reveals everything once the game is over', () => {
    const s = timeout(ballots(toVote(timeout(dealt(FIVE))), { p1: 'p0' }));
    expect(viewFor(s, 'p4').allRoles).toEqual(s.roles);
    expect(viewFor(s, 'p4').nights[0]!.details).not.toBeNull();
  });
});

it('a timed step keeps its key while players act in it', () => {
  const s = dealt(SEVEN);
  expect(stepKey(night(s, { p0: 'p4' }))).toBe(stepKey(s));
  expect(stepKey(timeout(s))).not.toBe(stepKey(s));
});
