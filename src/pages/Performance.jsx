import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Crown, Trophy } from 'lucide-react';
import { RANK_META } from '../lib/ranks';
import { loadEmployees, useAuth } from '../context/AuthContext';
import { Badge, Card, Empty, ErrorBox, PageHeader, Select, Spinner, Table, useLoad } from '../components/ui';
import { CurrencyTabs } from '../components/Widgets';
import Avatar, { Person } from '../components/Avatar';
import { closingsRepo } from '../lib/closingsRepo';
import {
  availableMonths, averageDeal, byEmployee, closedDate, counted, currenciesOf, currentMonthKey, inMonth, leaderboard, monthLong, summarize,
} from '../lib/closings';
import { money } from '../lib/format';
import { CLOSER_ROLES, ROLES } from '../lib/roles';

const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };

/** One line per currency, never summed together. */
export const Amounts = ({ amounts, empty = '-', inline = false }) => {
  const e = Object.entries(amounts || {});
  if (!e.length) return <span className="text-muted">{empty}</span>;
  if (inline) return <span className="tabular-nums">{e.map(([c, n]) => money(n, c)).join(' · ')}</span>;
  return <>{e.map(([c, n]) => <div key={c} className="tabular-nums">{money(n, c)}</div>)}</>;
};

export default function Performance() {
  const { user } = useAuth();
  const nav = useNavigate();
  const { data, loading, error } = useLoad(async () => ({ closings: await closingsRepo.all(), employees: await loadEmployees() }));
  const [month, setMonth] = useState(currentMonthKey());
  const [curPick, setCurPick] = useState(null);

  const v = useMemo(() => {
    if (!data) return null;
    const people = data.employees.map((e) => ({ userId: e.userId, name: e.name, role: e.role, status: e.status, joinedAt: e.joinedAt }));
    const isCloser = (p) => p.status === 'active' && CLOSER_ROLES.includes(p.role);
    const currencies = currenciesOf(data.closings);
    const currency = curPick && currencies.includes(curPick) ? curPick : currencies[0] || 'USD';
    const months = availableMonths(data.closings);
    // Anyone with closings that month, plus every active employee who can close (so zero-closing people are visible too).
    const board = leaderboard(data.closings, people, month, currency).filter((r) => r.count > 0 || isCloser(r.employee));
    const thisMonth = currentMonthKey();
    const overview = people.filter((p) => isCloser(p) || byEmployee(counted(data.closings), p.userId).length > 0).map((p) => {
      const mine = byEmployee(data.closings, p.userId);
      const all = summarize(mine);
      const cur = summarize(inMonth(mine, thisMonth));
      return { id: p.userId, person: p, total: all.count, amounts: all.amounts, monthCount: cur.count, avg: averageDeal(mine, currency), last: all.lastClosedAt };
    }).sort((a, b) => b.total - a.total || a.person.name.localeCompare(b.person.name));
    return { currencies, currency, months, board, overview, podium: board.filter((r) => r.count > 0 && r.rank <= 3).sort((x, y) => x.rank - y.rank).slice(0, 3), top: board.filter((r) => r.isTop), maxCount: Math.max(1, ...board.map((r) => r.count)) };
  }, [data, month, curPick]);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const isNow = month === currentMonthKey();
  const monthTotal = summarize(inMonth(data.closings, month));

  return (
    <>
      <PageHeader
        title="Performance"
        subtitle="Live from paid closing records; only payments actually received count."
        actions={<>
          <CurrencyTabs currencies={v.currencies} value={v.currency} onChange={setCurPick} />
          <div className="w-64 max-w-full"><Select options={v.months.map((k) => [k, `${monthLong(k)}${k === currentMonthKey() ? ' (this month)' : ''}`])} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Leaderboard month" /></div>
        </>}
      />

      {/* ---- top three ---- */}
      <section aria-label="Top performers" className="mb-4">
        {v.podium.length === 0 ? (
          <div className="card flex items-center gap-3 px-4 py-3 text-[13px] text-muted"><Trophy className="h-5 w-5 text-warn" /> <p>No paid closings recorded for <b className="text-ink">{monthLong(month)}</b> yet.{isNow ? ' The first closing of the month takes the lead.' : ''}</p></div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            {v.podium.map((r) => (
              <button key={r.employeeId} onClick={() => nav(`/performance/${r.employeeId}`)}
                className={`card group relative flex items-center gap-3 px-4 py-3 text-left transition-shadow hover:shadow-pop ${r.rank === 1 ? 'border-[#F4B942]/70 bg-gradient-to-br from-[#F4B942]/15 via-surface to-surface' : ''}`}>
                <Avatar id={r.employeeId} size="lg" ring={r.rank === 1} badge={false} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-muted">
                    {r.rank === 1 && <Crown className="h-3.5 w-3.5 text-warn" />}<span aria-hidden>{MEDAL[r.rank]}</span> {RANK_META[r.rank]?.title}{r.isTop && v.podium.filter((x) => x.isTop).length > 1 ? ' · tied' : ''}
                  </span>
                  <span className="block truncate text-[15px] font-extrabold">{r.employee.name}{r.employeeId === user.$id ? <span className="ml-1.5 text-xs font-semibold text-muted">(you)</span> : null}</span>
                  <span className="block text-xs text-muted"><b className="text-sm tabular-nums text-ink">{r.count}</b> paid closing{r.count === 1 ? '' : 's'} · <span className="font-bold text-good"><Amounts amounts={r.amounts} empty="" inline /></span></span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* ---- monthly ranking ---- */}
      <Card className="mb-4" pad={false} title={`Ranking · ${monthLong(month)}`}
        actions={<span className="text-xs text-muted">{monthTotal.count} closing{monthTotal.count === 1 ? '' : 's'} team-wide · ranked by closings{v.currencies.length > 1 ? `, then ${v.currency} received` : ', then amount received'}</span>}>
        {v.board.length === 0 ? <Empty title="No employees yet" /> : (
          <ol className="divide-y divide-line">
            {v.board.map((r) => (
              <li key={r.employeeId}>
                <button onClick={() => nav(`/performance/${r.employeeId}`)}
                  className={`flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-sunken/60 sm:px-4 ${r.isTop ? 'bg-[#F4B942]/10' : ''}`}>
                  <span className="w-7 shrink-0 text-center text-[13px] font-extrabold tabular-nums text-muted">{r.count > 0 ? MEDAL[r.rank] || `#${r.rank}` : '–'}</span>
                  <Avatar id={r.employeeId} size="sm" ring={r.isTop} badge={false} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 text-[13px] font-semibold"><span className="min-w-0 break-words">{r.employee.name}</span>{r.employeeId === user.$id && <Badge tone="accent">You</Badge>}</span>
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-sunken" aria-hidden>
                      <span className={`block h-full rounded-full ${r.isTop ? 'bg-[#F4B942]' : 'bg-accent'}`} style={{ width: `${(r.count / v.maxCount) * 100}%` }} />
                    </span>
                    <span className="mt-1 flex flex-wrap items-baseline gap-x-3 text-xs text-muted sm:hidden">
                      <span><b className="text-ink">{r.count}</b> closing{r.count === 1 ? '' : 's'}</span>
                      {r.count > 0 && <span className="font-bold text-good"><Amounts amounts={r.amounts} empty="" inline /></span>}
                    </span>
                  </span>
                  <span className="hidden w-16 shrink-0 text-right sm:block"><span className="text-[15px] font-extrabold tabular-nums">{r.count}</span> <span className="text-[11px] text-muted">{r.count === 1 ? "closing" : "closings"}</span></span>
                  <span className="hidden w-28 shrink-0 text-right text-[13px] font-bold text-good sm:block"><Amounts amounts={r.amounts} empty="" /></span>
                  <ChevronRight className="hidden h-4 w-4 shrink-0 text-muted sm:block" />
                </button>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {/* ---- all employees ---- */}
      <Card pad={false} title="All employees: all-time totals">
        <Table rows={v.overview} onRowClick={(r) => nav(`/performance/${r.id}`)}
          empty={<Empty title="No employees yet" />}
          columns={[
            { key: 'p', label: 'Employee', render: (r) => <Person id={r.id} name={r.person.name} sub={ROLES[r.person.role]?.label} /> },
            { key: 'total', label: 'Paid closings', right: true, render: (r) => <b>{r.total}</b> },
            { key: 'amt', label: 'Total received', right: true, render: (r) => <span className="font-semibold text-good"><Amounts amounts={r.amounts} /></span> },
            { key: 'mc', label: 'This month', right: true, render: (r) => r.monthCount },
            { key: 'avg', label: `Average deal (${v.currency})`, right: true, render: (r) => (r.avg === null ? <span className="text-muted">-</span> : money(r.avg, v.currency)) },
            { key: 'last', label: 'Last closing', render: (r) => (r.last ? closedDate(r.last) : <span className="text-muted">-</span>) },
            { key: 'go', label: '', right: true, render: () => <ChevronRight className="ml-auto h-4 w-4 text-muted" /> },
          ]} />
      </Card>
    </>
  );
}
