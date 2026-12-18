/**
 * Pure Werewolf rules engine. No I/O, no timers: the server feeds it actions and
 * sends each player only `viewFor(state, playerId)`, so secrets never leave the server.
 */
import { MAX_PLAYERS, MIN_PLAYERS, ROLE_INFO, roleSet, sideOf, type Role, type Side } from './rules';

export type Phase = 'reveal' | 'night' | 'discussion' | 'vote' | 'gameOver';

export interface Seat { id: string; name: string }

/** Everything that happened in one night. Secret until the game is over, except `killed`. */
export interface NightRecord {
  day: number;
  /** Who the Werewolves attacked. */
  attacked: string | null;
  protected: string | null;
  checked: string | null;
  /** Who died: the attacked player, unless the Doctor protected them. */
  killed: string | null;
}

export interface VoteRecord {
  day: number;
  /** Each voter's choice; null = abstained. */
  votes: Record<string, string | null>;
  eliminated: string | null;
  /** Players who abstained because time ran out. */
  timedOut: string[];
}

export interface GameState {
  seats: Seat[];
  roles: Record<string, Role>;
  phase: Phase;
  /** Night 1 is followed by day 1, and so on. */
  day: number;
  dead: string[];
  /** This night's picks, oldest first; a Werewolf who changes their mind moves to the end. */
  nightPicks: { actor: string; target: string }[];
  nights: NightRecord[];
  ready: string[];
  ballots: Record<string, string | null>;
  votes: VoteRecord[];
  winner: Side | null;
  winReason: string | null;
}

export type Action =
  | { type: 'beginRound' }
  /** Sent by the server when a phase's time runs out: moves on without whoever has not acted. */
  | { type: 'timeout' }
  /** Attack, check, protect or (for Villagers) suspect someone, depending on the actor's role. */
  | { type: 'nightPick'; target: string }
  /** Ready to end the discussion and vote. */
  | { type: 'ready' }
  | { type: 'vote'; target: string | null };

/** Actions a player may send; the others come from the server only. */
export type PlayerAction = Exclude<Action, { type: 'beginRound' } | { type: 'timeout' }>;

export class RuleError extends Error {}

export type Rng = () => number;

export function shuffle<T>(items: T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export interface GameOptions {
  /** Deals this role to this player and the rest at random (solo testing only). */
  forced?: { id: string; role: Role };
}

export function createGame(seats: Seat[], options: GameOptions = {}, rng: Rng = Math.random): GameState {
  const n = seats.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) throw new RuleError(`Werewolf needs ${MIN_PLAYERS}–${MAX_PLAYERS} players`);
  const dealt = shuffle(roleSet(n), rng);
  if (options.forced) {
    const { id, role } = options.forced;
    const seat = seats.findIndex((s) => s.id === id);
    const at = dealt[seat] === role ? seat : dealt.indexOf(role);
    if (seat < 0 || at < 0) throw new RuleError('That role is not in this game');
    [dealt[seat], dealt[at]] = [dealt[at]!, dealt[seat]!];
  }
  const roles: Record<string, Role> = {};
  seats.forEach((s, i) => { roles[s.id] = dealt[i]!; });
  return {
    seats: [...seats],
    roles,
    phase: 'reveal',
    day: 1,
    dead: [],
    nightPicks: [],
    nights: [],
    ready: [],
    ballots: {},
    votes: [],
    winner: null,
    winReason: null,
  };
}

export const livingIds = (s: GameState) => s.seats.map((p) => p.id).filter((id) => !s.dead.includes(id));
const livingWith = (s: GameState, role: Role) => livingIds(s).filter((id) => s.roles[id] === role);
const pickOf = (s: GameState, actor: string | undefined) => s.nightPicks.find((p) => p.actor === actor)?.target ?? null;

/** Votes to end the discussion: more than half of the living players. */
export const readyNeeded = (s: GameState) => Math.floor(livingIds(s).length / 2) + 1;

/** Who the Doctor protected last night, and so cannot protect tonight. */
const lastProtected = (s: GameState) => s.nights[s.nights.length - 1]?.protected ?? null;

/** Who this player may pick tonight. */
export function nightTargets(s: GameState, actor: string): string[] {
  const living = livingIds(s);
  if (s.phase !== 'night' || !living.includes(actor)) return [];
  switch (s.roles[actor]!) {
    case 'werewolf': return living.filter((id) => s.roles[id] !== 'werewolf');
    case 'doctor': return living.filter((id) => id !== lastProtected(s));
    default: return living.filter((id) => id !== actor);
  }
}

function requireLiving(s: GameState, actor: string | null): string {
  if (actor === null || !s.seats.some((p) => p.id === actor)) throw new RuleError('Not in this game');
  if (s.dead.includes(actor)) throw new RuleError('You are dead');
  return actor;
}

/** Ends the game if a side has won. */
function checkWin(s: GameState): GameState {
  const wolves = livingWith(s, 'werewolf').length;
  const others = livingIds(s).length - wolves;
  if (wolves === 0) return { ...s, phase: 'gameOver', winner: 'village', winReason: 'All the Werewolves are dead' };
  if (wolves >= others) {
    return { ...s, phase: 'gameOver', winner: 'wolf', winReason: 'The village can no longer outvote the Werewolves' };
  }
  return s;
}

/** The choice with the most votes, or every choice tied for the most. */
function leaders(choices: string[]): string[] {
  const counts = new Map<string, number>();
  for (const c of choices) counts.set(c, (counts.get(c) ?? 0) + 1);
  const most = Math.max(0, ...counts.values());
  return [...counts].filter(([, c]) => c === most).map(([id]) => id);
}

function resolveNight(s: GameState, rng: Rng): GameState {
  const wolves = livingWith(s, 'werewolf');
  const top = leaders(s.nightPicks.filter((p) => wolves.includes(p.actor)).map((p) => p.target));
  const attacked = top.length ? top[Math.floor(rng() * top.length)]! : null;
  const guarded = pickOf(s, livingWith(s, 'doctor')[0]);
  const killed = attacked !== guarded ? attacked : null;
  const record: NightRecord = {
    day: s.day, attacked, protected: guarded, checked: pickOf(s, livingWith(s, 'seer')[0]), killed,
  };
  return checkWin({
    ...s,
    phase: 'discussion',
    nightPicks: [],
    nights: [...s.nights, record],
    ready: [],
    dead: killed ? [...s.dead, killed] : s.dead,
  });
}

function resolveVote(s: GameState, timedOut: string[]): GameState {
  const top = leaders(Object.values(s.ballots).filter((t) => t !== null));
  const eliminated = top.length === 1 ? top[0]! : null;
  return checkWin({
    ...s,
    phase: 'night',
    day: s.day + 1,
    ballots: {},
    votes: [...s.votes, { day: s.day, votes: s.ballots, eliminated, timedOut }],
    dead: eliminated ? [...s.dead, eliminated] : s.dead,
  });
}

/** Applies an action from `actor` (null = the server itself). Returns a new state or throws RuleError. */
export function applyAction(s: GameState, actor: string | null, action: Action, rng: Rng = Math.random): GameState {
  switch (action.type) {
    case 'beginRound': {
      if (actor !== null) throw new RuleError('Only the server can start the game');
      if (s.phase !== 'reveal') throw new RuleError('The game has already started');
      return { ...s, phase: 'night' };
    }

    case 'timeout': {
      if (actor !== null) throw new RuleError('Only the server can time out a phase');
      return timeout(s, rng);
    }

    case 'nightPick': {
      if (s.phase !== 'night') throw new RuleError('It is not night');
      const me = requireLiving(s, actor);
      const isWolf = s.roles[me] === 'werewolf';
      // Only Werewolves may change their pick, because they have to agree.
      if (!isWolf && pickOf(s, me) !== null) throw new RuleError('You already chose tonight');
      if (!nightTargets(s, me).includes(action.target)) throw new RuleError('You cannot choose that player');
      const nightPicks = [...s.nightPicks.filter((p) => p.actor !== me), { actor: me, target: action.target }];
      const next = { ...s, nightPicks };
      const packTargets = new Set(livingWith(s, 'werewolf').map((id) => pickOf(next, id)));
      const done = nightPicks.length === livingIds(s).length && packTargets.size === 1;
      return done ? resolveNight(next, rng) : next;
    }

    case 'ready': {
      if (s.phase !== 'discussion') throw new RuleError('There is no discussion right now');
      const me = requireLiving(s, actor);
      if (s.ready.includes(me)) throw new RuleError('You are already ready');
      const ready = [...s.ready, me];
      return ready.length >= readyNeeded(s) ? { ...s, ready: [], phase: 'vote', ballots: {} } : { ...s, ready };
    }

    case 'vote': {
      if (s.phase !== 'vote') throw new RuleError('No vote in progress');
      const me = requireLiving(s, actor);
      if (me in s.ballots) throw new RuleError('You already voted');
      if (action.target !== null && (action.target === me || !livingIds(s).includes(action.target))) {
        throw new RuleError('You cannot vote for that player');
      }
      const next = { ...s, ballots: { ...s.ballots, [me]: action.target } };
      return Object.keys(next.ballots).length === livingIds(s).length ? resolveVote(next, []) : next;
    }

    default:
      throw new RuleError('Unknown action');
  }
}

function timeout(s: GameState, rng: Rng): GameState {
  switch (s.phase) {
    case 'reveal': return { ...s, phase: 'night' };
    case 'night': return resolveNight(s, rng);
    case 'discussion': return { ...s, ready: [], phase: 'vote', ballots: {} };
    case 'vote': {
      const missing = livingIds(s).filter((id) => !(id in s.ballots));
      const ballots = { ...s.ballots };
      for (const id of missing) ballots[id] = null;
      return resolveVote({ ...s, ballots }, missing);
    }
    default: return s;
  }
}

/** Identifies the current timed step: it changes exactly when a new timer should start. */
export function stepKey(s: GameState): string {
  return `${s.phase}:${s.day}`;
}

// ---------------------------------------------------------------------------
// Per-player view: everything a single phone is allowed to know.
// ---------------------------------------------------------------------------

export interface RoleCard {
  role: Role;
  name: string;
  side: Side;
  blurb: string;
  /** The other Werewolves, for a Werewolf; null for everyone else. */
  pack: string[] | null;
}

export interface PlayerView {
  phase: Phase;
  day: number;
  seats: Seat[];
  me: string;
  card: RoleCard;
  dead: string[];
  /** Who died each night. The secret details are filled in only once the game is over. */
  nights: { day: number; killed: string | null; details: NightRecord | null }[];
  votes: VoteRecord[];
  /** Who I may pick tonight (empty when I have nothing to do). */
  nightTargets: string[];
  myNightPick: string | null;
  /** Tonight's picks by the other living Werewolves, oldest first; null unless I am a living Werewolf. */
  packPicks: { actor: string; target: string }[] | null;
  /** Everything the Seer has learned, tonight's check included; null for everyone else. */
  checks: { day: number; target: string; isWerewolf: boolean }[] | null;
  /** For the Doctor: who cannot be protected tonight. */
  lastProtected: string | null;
  readyIds: string[];
  readyNeeded: number;
  /** Who has voted (not how). */
  votedIds: string[];
  /** My own vote; null when I abstained or have not voted (see `votedIds`). */
  myVote: string | null;
  winner: Side | null;
  winReason: string | null;
  /** All roles, only once the game is over. */
  allRoles: Record<string, Role> | null;
}

export function viewFor(s: GameState, me: string): PlayerView {
  const role = s.roles[me]!;
  const info = ROLE_INFO[role];
  const over = s.phase === 'gameOver';
  const alive = !s.dead.includes(me);
  const isWolf = role === 'werewolf';

  let checks: PlayerView['checks'] = null;
  if (role === 'seer') {
    const done = s.nights.map((n) => ({ day: n.day, target: n.checked }));
    done.push({ day: s.day, target: pickOf(s, me) });
    checks = done.flatMap(({ day, target }) =>
      target ? [{ day, target, isWerewolf: sideOf(s.roles[target]!) === 'wolf' }] : []);
  }

  return {
    phase: s.phase,
    day: s.day,
    seats: s.seats,
    me,
    card: {
      role, name: info.name, side: info.side, blurb: info.blurb,
      pack: isWolf ? s.seats.map((p) => p.id).filter((id) => id !== me && s.roles[id] === 'werewolf') : null,
    },
    dead: s.dead,
    nights: s.nights.map((n) => ({ day: n.day, killed: n.killed, details: over ? n : null })),
    votes: s.votes,
    nightTargets: nightTargets(s, me),
    myNightPick: pickOf(s, me),
    packPicks: isWolf && alive ? s.nightPicks.filter((p) => p.actor !== me && s.roles[p.actor] === 'werewolf') : null,
    checks,
    lastProtected: role === 'doctor' ? lastProtected(s) : null,
    readyIds: s.ready,
    readyNeeded: readyNeeded(s),
    votedIds: Object.keys(s.ballots),
    myVote: s.ballots[me] ?? null,
    winner: s.winner,
    winReason: s.winReason,
    allRoles: over ? s.roles : null,
  };
}
