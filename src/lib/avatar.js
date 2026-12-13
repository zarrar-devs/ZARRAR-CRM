/**
 * Frontend-only employee avatars. Nothing is uploaded or stored anywhere: the avatar is a pure
 * function of the employee's ID, so it is identical on every device and after every refresh.
 */

const EMOJIS = [
  '🦊', '🐼', '🦁', '🐯', '🐨', '🐸', '🦄', '🐙', '🦉', '🐧', '🦅', '🐬',
  '🦋', '🐺', '🦈', '🐝', '🐢', '🦜', '🦒', '🐳', '🦩', '🐮', '🐵', '🦖',
  '🦥', '🦦', '🐲', '🦔', '🦚', '🐞', '🦭', '🐘',
];

/** [from, to] gradient pairs, all dark enough for white-ish emoji backdrops in light and dark mode. */
const GRADIENTS = [
  ['#6366F1', '#8B5CF6'], ['#0EA5E9', '#2563EB'], ['#10B981', '#059669'], ['#F59E0B', '#EA580C'],
  ['#EC4899', '#DB2777'], ['#14B8A6', '#0D9488'], ['#EF4444', '#DC2626'], ['#84CC16', '#16A34A'],
  ['#A855F7', '#7E22CE'], ['#06B6D4', '#0891B2'], ['#F97316', '#C2410C'], ['#64748B', '#334155'],
];

/**
 * FNV-1a (32-bit) followed by the murmur3 finalizer. FNV alone has weak low bits, which made the emoji and
 * colour picks correlate; the finalizer mixes every input bit into every output bit. Stable across browsers.
 */
export function hash32(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** Same ID in, same avatar out. Emoji and colour use independent hashes so combinations spread out. */
export function avatarFor(id) {
  const key = String(id || '?');
  const emoji = EMOJIS[hash32(key) % EMOJIS.length];
  const [from, to] = GRADIENTS[hash32(key, 0x9e3779b1) % GRADIENTS.length];
  return { emoji, from, to, background: `linear-gradient(135deg, ${from}, ${to})` };
}

export const AVATAR_COMBINATIONS = EMOJIS.length * GRADIENTS.length;
