import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Tooltip, XAxis, YAxis } from 'recharts';
import { loadEmployees, useAuth } from '../context/AuthContext';
import { Badge, Card, Empty, ErrorBox, PageHeader, Select, Spinner, Stat, Table, useLoad } from '../components/ui';
import { C, ChartCard, CurrencyTabs, axisProps, tooltipStyle } from '../components/Widgets';
import Avatar from '../components/Avatar';
import RankTag from '../components/RankBadge';
import { Amounts } from './Performance';
import { closingsRepo } from '../lib/closingsRepo';
import { listAll, T } from '../lib/api';
import {
  averageDeal, byEmployee, closedDate, counted, countsPerMonth, currenciesOf, currentMonthKey, dealValueOf, inMonth, monthLong, monthShort,
  monthlyHistory, outstandingOf, rankInMonth, summarize,
} from '../lib/closings';
import { date, money } from '../lib/format';
import { isManager } from '../lib/roles';

export default function EmployeeProfile() {
  const { id } = useParams();
  const { user, role } = useAuth();
  const manager = isManager(role);
  const mine = id === user.$id;
  const { data, loading, error } = useLoad(async () => {
    const [closings, employees, priv, catalog] = await Promise.all([closingsRepo.all(), loadEmployees(), closingsRepo.privateMap(), listAll(T.services).catch(() => [])]);
    return { closings, employees, priv, catalog };
  }, [id]);
  const [pickedMonth, setPickedMonth] = useState(null);
  const [curPick, setCurPick] = useState(null);

  const v = useMemo(() => {
    if (!data) return null;
    const people = data.employees.map((e) => ({ userId: e.userId, name: e.name, role: e.role, status: e.status }));
    const emp = data.employees.find((e) => e.userId === id) || null;
    const all = byEmployee(data.closings, id);
    const list = counted(all);
    const currencies = currenciesOf(list);
    const currency = curPick && currencies.includes(curPick) ? curPick : currencies[0] || 'USD';
    const now = currentMonthKey();
    const history = monthlyHistory(data.closings, people, id, currency);
    const best = [...history].sort((a, b) => b.count - a.count || (b.amounts[currency] || 0) - (a.amounts[currency] || 0))[0] || null;
    const monthsWithClosings = history.map((h) => h.key);
    const monthOptions = [...new Set([now, ...monthsWithClosings])].sort().reverse();
    return {
      emp, all, list, currencies, currency, history, best, monthOptions, now,
      total: summarize(all), thisMonth: summarize(inMonth(all, now)), rankNow: rankInMonth(data.closings, people, id, now, currency),
      chart: countsPerMonth(all, 12).map((m) => ({ label: monthShort(m.key), key: m.key, closings: m.count, received: m.amounts[currency] || 0 })),
    };
  }, [data, id, curPick]);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  if (!v.emp && v.all.length === 0) {
    return (<><Link to="/performance" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Performance</Link><Empty title="Employee not found" /></>);
  }

  const name = v.emp?.name || 'Former employee';
  const month = pickedMonth && v.monthOptions.includes(pickedMonth) ? pickedMonth : v.now;
  const records = inMonth(v.all, month).filter((r) => manager || !r.voidedAt).sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  const canSee = manager || mine; // private deal value / note
  const svc = Object.fromEntries(data.catalog.map((s) => [s.$id, s.name]));
  const monthSummary = summarize(records);

  return (
    <>
      <Link to="/performance" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> All employees</Link>
      <div className="mb-4 mt-4 flex flex-wrap items-center gap-4">
        <Avatar id={id} size="xl" />
        <div className="min-w-0 flex-1">
          <PageHeader title={name} subtitle={<span className="inline-flex flex-wrap items-center gap-2"><RankTag id={id} variant="full" />{`${v.emp ? '' : 'Former employee'}${v.emp?.joinedAt ? `joined ${date(v.emp.joinedAt)}` : ''}${mine ? ' · this is you' : ''}`.replace(/^ · /, '')}</span>} />
        </div>
        <CurrencyTabs currencies={v.currencies} value={v.currency} onChange={setCurPick} />
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total paid closings" value={v.total.count} sub="all time" />
        <div className="card p-4">
          <p className="text-xs font-semibold text-muted">Total amount received</p>
          <div className="mt-1 text-2xl font-extrabold tracking-tight text-good"><Amounts amounts={v.total.amounts} /></div>
          <p className="mt-0.5 text-xs text-muted">{v.total.count ? `avg ${money(averageDeal(v.all, v.currency) ?? 0, v.currency)} per closing` : 'no closings yet'}</p>
        </div>
        <Stat label={`${monthLong(v.now)}`} value={v.thisMonth.count} sub={v.rankNow ? `rank #${v.rankNow} this month` : 'no closings this month'} />
        <Stat label="Best month" value={v.best ? monthLong(v.best.key) : '-'} sub={v.best ? `${v.best.count} closing${v.best.count === 1 ? '' : 's'}` : undefined} />
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Paid closings per month (last 12 months)">
          <BarChart data={v.chart}><CartesianGrid vertical={false} stroke={C.line} /><XAxis dataKey="label" {...axisProps} /><YAxis {...axisProps} allowDecimals={false} width={28} />
            <Tooltip {...tooltipStyle} formatter={(val, key, p) => (key === 'closings' ? [`${val}  (${money(p.payload.received, v.currency)})`, 'Closings'] : [val, key])} labelFormatter={(_, p) => (p?.[0] ? monthLong(p[0].payload.key) : '')} />
            <Bar dataKey="closings" radius={[4, 4, 0, 0]}>{v.chart.map((m) => <Cell key={m.key} fill={m.key === month ? C.good : C.accent} />)}</Bar></BarChart>
        </ChartCard>

        <Card title="Monthly history" pad={false}>
          {v.history.length === 0 ? <Empty title="No closings yet" hint="Closed-client history appears here month by month." /> : (
            <ul className="max-h-[260px] divide-y divide-line overflow-y-auto">
              {v.history.map((h) => (
                <li key={h.key}>
                  <button onClick={() => setPickedMonth(h.key)} aria-current={h.key === month}
                    className={`flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-sunken/60 ${h.key === month ? 'bg-accent/5' : ''}`}>
                    <span className="min-w-0 flex-1">
                      <span className={`block ${h.key === month ? 'font-bold text-accent' : 'font-semibold'}`}>{monthLong(h.key)}</span>
                      {h.rank ? <span className="mt-1 inline-block"><Badge tone={h.rank === 1 ? 'warn' : 'muted'}>{h.rank === 1 ? '🏆 Best of the month' : `Rank #${h.rank}`}</Badge></span> : null}
                    </span>
                    <span className="text-right text-sm">
                      <span className="block font-bold tabular-nums">{h.count} closing{h.count === 1 ? '' : 's'}</span>
                      <span className="block font-semibold text-good"><Amounts amounts={h.amounts} /></span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card pad={false} title={`Closed clients: ${monthLong(month)}`}
        actions={<><span className="hidden text-xs text-muted sm:inline">{monthSummary.count} closing{monthSummary.count === 1 ? '' : 's'}</span><div className="w-44"><Select options={v.monthOptions.map((k) => [k, monthLong(k)])} value={month} onChange={(e) => setPickedMonth(e.target.value)} aria-label="Month" /></div></>}>
        <Table rows={records}
          empty={<Empty title={`No closings in ${monthLong(month)}`} />}
          columns={[
            { key: 'd', label: 'Paid on', render: (r) => closedDate(r.closedAt) },
            { key: 'c', label: 'Client', render: (r) => <div><p className="font-semibold">{r.clientName}</p><p className="text-xs text-muted">{r.company || ''}</p></div> },
            { key: 's', label: 'Service', render: (r) => svc[r.serviceId] || <span className="text-muted">-</span> },
            { key: 'a', label: 'Received', right: true, render: (r) => <span className={r.voidedAt ? 'text-muted line-through' : 'font-bold text-good'}>{money(r.amountReceived, r.currency)}</span> },
            ...(canSee ? [
              { key: 'dv', label: 'Deal value', right: true, render: (r) => { const p = data.priv[r.id]; return p?.dealValue ? <div>{money(dealValueOf(r, p), r.currency)}<p className="text-xs text-warn">{money(outstandingOf(r, p), r.currency)} still due</p></div> : <span className="text-muted">-</span>; } },
              { key: 'n', label: 'Note', render: (r) => <span className="line-clamp-2 max-w-[14rem] text-xs text-muted">{data.priv[r.id]?.note || ''}</span> },
            ] : []),
            { key: 'v', label: '', render: (r) => (r.voidedAt ? <Badge tone="bad">Voided</Badge> : null) },
          ]} />
      </Card>
      {!canSee && <p className="mt-3 text-xs text-muted">Deal values and notes are private to the employee and to owners/admins.</p>}
    </>
  );
}
