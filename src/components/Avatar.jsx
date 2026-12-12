import { avatarFor } from '../lib/avatar';

const SIZES = {
  xs: 'h-6 w-6 text-sm',
  sm: 'h-8 w-8 text-lg',
  md: 'h-10 w-10 text-xl',
  lg: 'h-14 w-14 text-3xl',
  xl: 'h-20 w-20 text-5xl',
};

/** Emoji avatar derived from the employee ID. Purely visual: nothing is stored or uploaded. */
export default function Avatar({ id, size = 'md', ring = false, className = '' }) {
  const a = avatarFor(id);
  return (
    <span
      aria-hidden="true"
      className={`inline-grid shrink-0 select-none place-items-center rounded-full leading-none shadow-sm ${SIZES[size]} ${ring ? 'ring-2 ring-[#F4B942] ring-offset-2 ring-offset-surface' : ''} ${className}`}
      style={{ background: a.background }}
    >
      {a.emoji}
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
