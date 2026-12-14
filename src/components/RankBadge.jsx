import { RANK_META, ordinal } from '../lib/ranks';
import { useRank } from '../context/RankContext';

const EMOJI_PX = { sm: 11, md: 14, lg: 19, xl: 28 };

/**
 * Animated rank decoration that lives OUTSIDE/around an avatar (decorative, CSS-only, nothing stored):
 * spinning gradient ring + aura (pseudo-elements in index.css), a shine sweep, orbiting sparks,
 * rising embers and the crown/medal emoji.
 */
const EMBERS = [{ x: '-6%', d: '0s', dx: '-8px' }, { x: '104%', d: '.9s', dx: '9px' }, { x: '24%', d: '1.7s', dx: '-4px' }, { x: '78%', d: '2.5s', dx: '5px' }, { x: '50%', d: '3.1s', dx: '0px' }];
export function RankAdornment({ rank, size = 'md' }) {
  const meta = RANK_META[rank];
  const px = EMOJI_PX[size];
  if (!meta || !px) return null;
  return (
    <>
      <span aria-hidden="true" className="rank-shine" />
      <span aria-hidden="true" className="rank-orbit"><i className="rank-dot" /><i className="rank-dot rank-dot-b" /></span>
      {EMBERS.slice(0, rank === 1 ? 5 : rank === 2 ? 3 : 4).map((e, i) => <i key={i} aria-hidden="true" className="rank-ember" style={{ '--x': e.x, '--d': e.d, '--dx': e.dx }} />)}
      <span aria-hidden="true" className={`rank-emoji rank-emoji-${rank}`} style={{ fontSize: px }}>{meta.emoji}</span>
    </>
  );
}

const TONES = {
  1: 'bg-[#F4B942]/20 text-[#8a5d00] dark:text-[#F4B942]',
  2: 'bg-slate-400/20 text-slate-600 dark:text-slate-300',
  3: 'bg-[#CD7F32]/20 text-[#8a4e14] dark:text-[#e5a066]',
};

/**
 * Rank pill. Each top rank has its own name: 👑 Spartan King, ⚔️ Warlord, 🛡️ Hoplite. `compact` = emoji + name (chat); `full` = same, with "1st/2nd/3rd" added.
 * Pass either `id` (looked up in this month's ranking) or an explicit `rank`.
 */
export default function RankTag({ id, rank: rankProp, count, variant = 'compact', className = '' }) {
  const looked = useRank(rankProp == null ? id : null);
  const rank = rankProp ?? looked?.rank;
  const closings = count ?? looked?.count;
  if (!rank) return null;
  const meta = RANK_META[rank];
  const label = `Ranked ${ordinal(rank)} this month by paid closings${closings ? ` (${closings} closing${closings === 1 ? '' : 's'})` : ''}`;
  if (!meta) return <span className={`inline-flex items-center rounded-full bg-sunken px-1.5 py-px text-[11px] font-bold tabular-nums text-muted ${className}`} title={label}>#{rank}</span>;
  return (
    <span className={`rank-tag rank-tag-${rank} inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-px text-[11px] font-extrabold ${TONES[rank]} ${className}`} title={label}>
      <span aria-hidden="true" className="rank-tag-emoji">{meta.emoji}</span>
      {meta.title}{variant === 'full' && <span className="font-bold opacity-60">· {ordinal(rank)}</span>}
    </span>
  );
}
