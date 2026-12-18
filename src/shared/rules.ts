export type Role = 'villager' | 'werewolf' | 'seer' | 'doctor';
export type Side = 'village' | 'wolf';

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 15;
/** Seconds the role card is shown before the first night starts. */
export const REVEAL_SECONDS = 10;

export const ROLE_INFO: Record<Role, { name: string; side: Side; blurb: string }> = {
  villager: { name: 'Villager', side: 'village', blurb: 'You have no special power. Listen, argue, and vote the Werewolves out.' },
  seer: { name: 'Seer', side: 'village', blurb: 'Each night, learn whether one player is a Werewolf. Share it carefully: they will come for you.' },
  doctor: { name: 'Doctor', side: 'village', blurb: 'Each night, protect one player from the Werewolves, yourself included, but never the same player two nights in a row.' },
  werewolf: { name: 'Werewolf', side: 'wolf', blurb: 'Each night, agree on a victim with your pack. By day, pass for a villager.' },
};

/** Number of Werewolves for a player count. */
export function werewolfCount(n: number): number {
  return n >= 12 ? 3 : n >= 7 ? 2 : 1;
}

/** The roles dealt for a player count, or none when the count is not playable. */
export function roleSet(n: number): Role[] {
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) return [];
  const wolves = werewolfCount(n);
  return [
    'seer', 'doctor',
    ...Array<Role>(wolves).fill('werewolf'),
    ...Array<Role>(n - wolves - 2).fill('villager'),
  ];
}

export function sideOf(role: Role): Side {
  return ROLE_INFO[role].side;
}

export type TimedPhase = 'night' | 'discussion' | 'vote';
export type TimerSpeed = 'off' | 'fast' | 'normal' | 'relaxed';

/** Seconds allowed for each timed phase at normal speed. */
export const PHASE_SECONDS: Record<TimedPhase, number> = {
  night: 45,
  discussion: 240,
  vote: 45,
};

export const TIMER_SPEEDS: Record<TimerSpeed, { label: string; factor: number | null }> = {
  off: { label: 'Off', factor: null },
  fast: { label: 'Fast', factor: 0.5 },
  normal: { label: 'Normal', factor: 1 },
  relaxed: { label: 'Relaxed', factor: 2 },
};

/** Seconds for a phase at the given speed, or null when it is untimed. */
export function phaseSeconds(phase: string, speed: TimerSpeed): number | null {
  const factor = TIMER_SPEEDS[speed].factor;
  if (factor === null || !(phase in PHASE_SECONDS)) return null;
  return Math.round(PHASE_SECONDS[phase as TimedPhase] * factor);
}
