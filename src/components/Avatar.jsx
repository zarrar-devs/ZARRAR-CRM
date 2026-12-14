import { avatarFor } from '../lib/avatar';
import { useRank } from '../context/RankContext';
import { RankAdornment } from './RankBadge';

const SIZES = {
  xs: 'h-6 w-6 text-sm',
  sm: 'h-8 w-8 text-lg',
  md: 'h-10 w-10 text-xl',
  lg: 'h-14 w-14 text-3xl',
  xl: 'h-20 w-20 text-5xl',
};

/**
 * Emoji avatar derived from the employee ID. Purely visual: nothing is stored or uploaded.
 * Top-3 employees of the month get an animated emoji outside the avatar (`badge={false}` turns it off).
 */
export default function Avatar({ id, size = 'md', ring = false, badge = true, className = '' }) {
  const a = avatarFor(id);
  const ranked = useRank(badge ? id : null);
  const rank = ranked && ranked.rank <= 3 ? ranked.rank : 0;
  return (
    <span
      aria-hidden="true"
      className={`relative inline-grid shrink-0 select-none place-items-center rounded-full leading-none shadow-sm ${SIZES[size]} ${ring ? 'ring-2 ring-[#F4B942] ring-offset-2 ring-offset-surface' : ''} ${rank ? `rank-av rank-av-${rank} rank-sz-${size}` : ''} ${className}`}
      style={{ background: a.background }}
    >
      {a.emoji}
      {rank > 0 && <RankAdornment rank={rank} size={size} />}
    </span>
  );
}

/** Avatar + name on one line. */
export function Person({ id, name, size = 'sm', sub }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5">
      <Avatar id={id} size={size} />
      <span className="min-w-0">
        <span className="block truncate font-semibold">{name || 'Former employee'}</span>
        {sub && <span className="block truncate text-xs text-muted">{sub}</span>}
      </span>
    </span>
  );
}
