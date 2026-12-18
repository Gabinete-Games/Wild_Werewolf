/** Role illustrations (see CREDITS.md) and original SVG icons. */
import type { Role } from '../shared/rules';

const VILLAGER_ART = 2;

/** Picture for a role. Villagers get one of two portraits, chosen from the player id so it never hints at seats. */
export function roleArt(role: Role, playerId: string): string {
  if (role !== 'villager') return `/art/${role}.webp`;
  let h = 0;
  for (const ch of playerId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `/art/villager${(h % VILLAGER_ART) + 1}.webp`;
}

export function MoonIcon({ size = 40 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <circle cx="24" cy="24" r="18" fill="#e9e4cf" />
      <g fill="#c9c2a6">
        <circle cx="17" cy="18" r="4" />
        <circle cx="30" cy="28" r="5.5" />
        <circle cx="19" cy="32" r="2.5" />
        <circle cx="30" cy="14" r="2" />
      </g>
    </svg>
  );
}

export function SunIcon({ size = 40 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <circle cx="24" cy="24" r="10" fill="#f0b840" />
      <g stroke="#f0b840" strokeWidth="3" strokeLinecap="round">
        {Array.from({ length: 8 }, (_, i) => <path key={i} d="M24 5 V9" transform={`rotate(${i * 45} 24 24)`} />)}
      </g>
    </svg>
  );
}
