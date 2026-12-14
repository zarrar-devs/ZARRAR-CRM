/**
 * Monthly employee ranking used for the animated rank badges (Team, Messages, avatars, profiles).
 * Pure functions: no React, no Appwrite. Same rule as the Performance leaderboard
 * (more paid closings first, then more money received, equal count AND amount share a rank).
 */
import { CLOSING_CURRENCIES, counted, inMonth, leaderboard } from './closings.js';

export const RANK_META = {
  1: { emoji: '👑', title: 'Spartan King', ordinal: '1st' },
  2: { emoji: '⚔️', title: 'Warlord', ordinal: '2nd' },
  3: { emoji: '🛡️', title: 'Hoplite', ordinal: '3rd' },
};
export const BADGE_RANKS = [1, 2, 3];

/** The currency used only to break ties on equal closing counts: the most used one in that month. */
export function tieBreakCurrency(closings, monthKey) {
  const tally = new Map();
  inMonth(counted(closings), monthKey).forEach((c) => tally.set(c.currency, (tally.get(c.currency) || 0) + 1));
  const best = [...tally.entries()].sort((a, b) => b[1] - a[1] || CLOSING_CURRENCIES.indexOf(a[0]) - CLOSING_CURRENCIES.indexOf(b[0]))[0];
  return best ? best[0] : 'USD';
}

/** Everyone with at least one counted closing in the month, best first: [{ employeeId, rank, count, amount }]. */
export function rankEntries(closings, monthKey, people = []) {
  const currency = tieBreakCurrency(closings, monthKey);
  return leaderboard(closings, people, monthKey, currency)
    .filter((r) => r.count > 0)
    .map(({ employeeId, rank, count, amount }) => ({ employeeId, rank, count, amount }));
}

/** Map of employeeId -> { rank, count } for everyone ranked this month. */
export function rankMap(closings, monthKey, people = []) {
  return new Map(rankEntries(closings, monthKey, people).map((r) => [r.employeeId, { rank: r.rank, count: r.count }]));
}

export const ordinal = (n) => {
  const v = Number(n) || 0;
  const mod100 = v % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${v}th`;
  return `${v}${({ 1: 'st', 2: 'nd', 3: 'rd' })[v % 10] || 'th'}`;
};
