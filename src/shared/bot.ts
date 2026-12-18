/**
 * Simple computer players for solo testing. Pure: a bot decides from its own `PlayerView` only,
 * so it knows exactly what a person in its seat would know.
 */
import type { PlayerAction, PlayerView, Rng } from './engine';

/** The bot's next move, or null when it has nothing to do right now. */
export function botAction(v: PlayerView, rng: Rng = Math.random): PlayerAction | null {
  if (v.dead.includes(v.me)) return null;
  const any = (ids: string[]) => ids[Math.floor(rng() * ids.length)]!;
  const others = v.seats.map((s) => s.id).filter((id) => id !== v.me && !v.dead.includes(id));
  const checked = (isWerewolf: boolean) =>
    (v.checks ?? []).filter((c) => c.isWerewolf === isWerewolf).map((c) => c.target);

  switch (v.phase) {
    case 'night': {
      if (v.card.role === 'werewolf') {
        // Follow the pack's newest pick, so the pack always ends up agreeing with whoever insists.
        const newest = v.packPicks?.at(-1)?.target;
        if (v.myNightPick !== null && (!newest || newest === v.myNightPick)) return null;
        return { type: 'nightPick', target: newest ?? any(v.nightTargets) };
      }
      if (v.myNightPick !== null) return null;
      const known = [...checked(true), ...checked(false)];
      const fresh = v.nightTargets.filter((id) => !known.includes(id));
      return { type: 'nightPick', target: any(fresh.length ? fresh : v.nightTargets) };
    }

    case 'discussion':
      return v.readyIds.includes(v.me) ? null : { type: 'ready' };

    case 'vote': {
      if (v.votedIds.includes(v.me)) return null;
      const wolf = others.find((id) => checked(true).includes(id));
      if (wolf) return { type: 'vote', target: wolf };
      if (rng() < 0.1) return { type: 'vote', target: null };
      const trusted = [...checked(false), ...(v.card.pack ?? [])];
      const suspects = others.filter((id) => !trusted.includes(id));
      return { type: 'vote', target: suspects.length ? any(suspects) : null };
    }

    default:
      return null;
  }
}
