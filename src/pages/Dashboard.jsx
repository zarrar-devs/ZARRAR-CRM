import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../context/AuthContext';
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronRight, Clock } from 'lucide-react';
import { Card, ErrorBox, PageHeader, Spinner, Stat, Table, useLoad } from '../components/ui';
import { C, CurrencyTabs, ChartCard, PIE, RangeFilter, axisProps, tooltipStyle } from '../components/Widgets';
import { loadEmployees } from '../context/AuthContext';
import { LatestClosings } from '../components/Announcements';
import { closingsRepo } from '../lib/closingsRepo';
import {
  currenciesIn, getRange, inRange, isRecurring, monthKeyOf, monthKeys, mrrAt, netReceived, serviceFinancials, signed, totalsByCurrency,
} from '../lib/finance';
import { date, money, moneyCompact, monthLabel, pct } from '../lib/format';
import { countsPerMonth, currenciesOf, currentMonthKey, inMonth, rankInMonth, summarize, byEmployee, monthShort } from '../lib/closings';
import { isManager } from '../lib/roles';
import { useFinancialData } from '../context/FinancialDataContext';
import { currentMonthKey as currentMonthKeyYmd, monthLong as monthLongYmd } from '../lib/closings';
import { profitForMonth } from '../lib/expenses';
import { buildWeeklyBusinessBrief } from '../lib/weeklyBusinessBrief';
import { formatBusinessDateRange } from '../lib/businessDates';
import { buildSmartAlerts } from '../lib/smartAlerts';

export default function Dashboard() {
  const { role } = useAuth();
  if (isManager(role)) return <OwnerDashboard />;
  if (role === 'developer') return <DeveloperDashboard />;
  return <ClosingsDashboard />;
}

/* ====================== Owner ====================== */
function OwnerDashboard() {
  const financialData = useFinancialData();
  const data = useMemo(() => (financialData.data ? { ...financialData.data, asOf: financialData.asOf } : null), [financialData.data, financialData.asOf]);
  const loading = financialData.loading;
  const error = financialData.error;
  const [preset, setPreset] = useState('this_year');
  const [custom, setCustom] = useState({});
  const [cur, setCur] = useState(null);

  const m = useMemo(() => {
    if (!data) return null;
    const now = data.asOf || new Date();
    const { clients, services, payments } = data;
    const currencies = currenciesIn(services, payments);
    const currency = cur && currencies.includes(cur) ? cur : currencies[0] || 'USD';
    const range = getRange(preset, custom, now);
    const svcById = Object.fromEntries(services.map((s) => [s.$id, s]));
    const clientById = Object.fromEntries(clients.map((c) => [c.$id, c]));
    const totals = totalsByCurrency(services, payments, now)[currency] || { contract: 0, received: 0, outstanding: 0 };
    const thisMonthR = getRange('this_month', {}, now);
    const lastMonthR = getRange('last_month', {}, now);

    const keys = monthKeys(range, 24);
    const revenueByMonth = keys.map((k) => ({
      label: monthLabel(k),
      revenue: payments.reduce((s, p) => (p.currency === currency && monthKeyOf(p.paidAt) === k ? s + signed(p) : s), 0),
    }));
    const splitByMonth = keys.map((k) => {
      let oneTime = 0; let recurring = 0;
      payments.forEach((p) => {
        if (p.currency !== currency || monthKeyOf(p.paidAt) !== k) return;
        if (isRecurring(svcById[p.clientServiceId]?.paymentType)) recurring += signed(p); else oneTime += signed(p);
      });
      return { label: monthLabel(k), oneTime, recurring };
    });
    const years = [...new Set(payments.map((p) => new Date(p.paidAt).getFullYear()))].sort();
    const revenueByYear = years.map((y) => ({
      label: String(y),
      revenue: payments.reduce((s, p) => (p.currency === currency && new Date(p.paidAt).getFullYear() === y ? s + signed(p) : s), 0),
    }));
    const mrrTrend = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (11 - i) + 1, 0, 23, 59);
      return { label: monthLabel(monthKeyOf(d)), mrr: mrrAt(services, d, now)[currency] || 0 };
    });
    const outstandingByClient = clients
      .map((c) => ({
        name: c.name,
        outstanding: services.filter((s) => s.clientId === c.$id && s.currency === currency)
          .reduce((sum, s) => sum + serviceFinancials(s, payments, now).outstanding, 0),
      }))
      .filter((x) => x.outstanding > 0.005).sort((a, b) => b.outstanding - a.outstanding).slice(0, 8);
    const byService = {};
    payments.forEach((p) => {
      if (p.currency !== currency || !inRange(p.paidAt, range)) return;
      const name = svcById[p.clientServiceId]?.serviceName || 'Other';
      byService[name] = (byService[name] || 0) + signed(p);
    });
    const revenueByService = Object.entries(byService).map(([name, value]) => ({ name, value })).filter((x) => x.value > 0);

    const overdue = services
      .map((s) => ({ s, f: serviceFinancials(s, payments, now) }))
      .filter((x) => x.s.currency === currency && x.f.status === 'overdue')
      .map((x) => ({ ...x.s, ...x.f, clientName: clientById[x.s.clientId]?.name || '-' }));

    return {
      currencies, currency, totals, revenueByMonth, splitByMonth, revenueByYear, mrrTrend, outstandingByClient, revenueByService, overdue,
      alerts: buildSmartAlerts({ clients, services, payments }, now),
      thisMonth: netReceived(payments, currency, thisMonthR),
      monthDelta: netReceived(payments, currency, lastMonthR) > 0 ? ((netReceived(payments, currency, thisMonthR) - netReceived(payments, currency, lastMonthR)) / netReceived(payments, currency, lastMonthR)) * 100 : null,
      lastMonth: netReceived(payments, currency, lastMonthR),
      inPeriod: netReceived(payments, currency, range),
      mrr: mrrAt(services, now, now)[currency] || 0,
      activeClients: clients.filter((c) => c.status === 'active').length,
      totalClients: clients.filter((c) => c.status !== 'lead').length,
      newClients: clients.filter((c) => inRange(c.$createdAt, thisMonthR)).length,
      others: Object.entries(totalsByCurrency(services, payments, now)).filter(([c]) => c !== currency),
    };
  }, [data, preset, custom, cur]);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const fmt = (n) => money(n, m.currency);
  const receivedShare = m.totals.received + m.totals.outstanding > 0 ? Math.max(0, m.totals.received) / (m.totals.received + m.totals.outstanding) : 0;

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Revenue is calculated only from payments actually received."
        actions={<><CurrencyTabs currencies={m.currencies} value={m.currency} onChange={setCur} /><RangeFilter preset={preset} setPreset={setPreset} custom={custom} setCustom={setCustom} /></>}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Received · selected period" value={fmt(m.inPeriod)} sub={`all-time ${fmt(m.totals.received)}`} tone="good" />
        <Stat label="This month" value={fmt(m.thisMonth)} sub={m.monthDelta == null ? (m.lastMonth === 0 ? 'No payments last month to compare' : 'Compared with last month: n/a') : `${m.monthDelta >= 0 ? '+' : ''}${m.monthDelta.toFixed(0)}% vs last month (${fmt(m.lastMonth)})`} />
        <Stat label="MRR" value={fmt(m.mrr)} sub="active recurring only" />
        <Stat label="Outstanding" value={fmt(m.totals.outstanding)} sub={m.totals.contract > 0 ? `${pct(receivedShare)} of billed collected` : 'Nothing billed yet'} tone={m.totals.outstanding > 0 ? 'bad' : undefined} />
        <Stat label="Overdue payments" value={m.overdue.length} sub={m.overdue.length ? `${fmt(m.overdue.reduce((t, x) => t + x.outstanding, 0))} past due` : 'None overdue'} tone={m.overdue.length ? 'bad' : 'good'} />
        <Stat label="Active clients" value={m.activeClients} sub={`${m.totalClients} total · ${m.newClients} new this month`} />
      </div>

      {data.payments.length === 0 && data.services.length === 0 && (
        <div className="card mb-4 px-4 py-3 text-[13px] text-muted">
          No financial records yet. Add your first client, then a service and a payment from the client's page: every figure here fills in automatically.
        </div>
      )}

      <div className="mb-4 grid items-start gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2"><NeedsAttention alerts={m.alerts} /></div>
        <LatestClosings limit={5} />
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <WeeklyBusinessBrief services={data.services} payments={data.payments} now={data.asOf || new Date()} />
        <ProfitStrip expenses={data.expenses || []} payments={data.payments} currency={m.currency} now={data.asOf || new Date()} />
        <Card title={`Money position · ${m.currency}`} className="min-w-0">
          <dl className="space-y-2 text-[13px]">
            <div className="flex items-baseline justify-between gap-3"><dt className="text-muted">Contract value</dt><dd className="font-bold tabular-nums">{fmt(m.totals.contract)}</dd></div>
            <div className="flex items-baseline justify-between gap-3"><dt className="text-muted">Received (net of refunds)</dt><dd className="font-bold tabular-nums text-good">{fmt(m.totals.received)}</dd></div>
            <div className="flex items-baseline justify-between gap-3"><dt className="text-muted">Outstanding</dt><dd className="font-bold tabular-nums text-warn">{fmt(m.totals.outstanding)}</dd></div>
          </dl>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label={`${pct(receivedShare)} collected`}><div className="h-full bg-good" style={{ width: `${receivedShare * 100}%` }} /></div>
          <p className="mt-1.5 text-[11px] text-muted">{m.totals.contract > 0 ? `${pct(receivedShare)} of billed value collected.` : 'No billed value yet.'} Contract value is never counted as revenue.</p>
        </Card>
      </div>

      {m.others.length > 0 && (
        <p className="mb-4 text-xs text-muted">
          Other currencies are kept separate (never converted): {m.others.map(([c, t]) => `${c} received ${money(t.received, c)}, outstanding ${money(t.outstanding, c)}`).join(' · ')}. Switch currency above to see them.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <ChartCard title="Revenue by month">
          <BarChart data={m.revenueByMonth}><CartesianGrid vertical={false} stroke={C.line} /><XAxis dataKey="label" {...axisProps} /><YAxis {...axisProps} tickFormatter={(v) => moneyCompact(v, m.currency)} width={60} /><Tooltip {...tooltipStyle} formatter={(v) => fmt(v)} /><Bar dataKey="revenue" name="Received" fill={C.accent} radius={[4, 4, 0, 0]} /></BarChart>
        </ChartCard>
        <ChartCard title="Current month vs previous month">
          <BarChart data={[{ label: 'Previous month', value: m.lastMonth }, { label: 'This month', value: m.thisMonth }]}><CartesianGrid vertical={false} stroke={C.line} /><XAxis dataKey="label" {...axisProps} /><YAxis {...axisProps} tickFormatter={(v) => moneyCompact(v, m.currency)} width={60} /><Tooltip {...tooltipStyle} formatter={(v) => fmt(v)} /><Bar dataKey="value" name="Received" radius={[4, 4, 0, 0]}><Cell fill={C.muted} /><Cell fill={C.accent} /></Bar></BarChart>
        </ChartCard>
        <ChartCard title="Total revenue by year">
          <BarChart data={m.revenueByYear}><CartesianGrid vertical={false} stroke={C.line} /><XAxis dataKey="label" {...axisProps} /><YAxis {...axisProps} tickFormatter={(v) => moneyCompact(v, m.currency)} width={60} /><Tooltip {...tooltipStyle} formatter={(v) => fmt(v)} /><Bar dataKey="revenue" name="Received" fill={C.good} radius={[4, 4, 0, 0]} /></BarChart>
        </ChartCard>
        <ChartCard title="Monthly recurring revenue (MRR), last 12 months">
          <LineChart data={m.mrrTrend}><CartesianGrid vertical={false} stroke={C.line} /><XAxis dataKey="label" {...axisProps} /><YAxis {...axisProps} tickFormatter={(v) => moneyCompact(v, m.currency)} width={60} /><Tooltip {...tooltipStyle} formatter={(v) => fmt(v)} /><Line type="monotone" dataKey="mrr" name="MRR" stroke={C.accent} strokeWidth={2.5} dot={false} /></LineChart>
        </ChartCard>
        <ChartCard title="One-time vs recurring payments">
          <BarChart data={m.splitByMonth}><CartesianGrid vertical={false} stroke={C.line} /><XAxis dataKey="label" {...axisProps} /><YAxis {...axisProps} tickFormatter={(v) => moneyCompact(v, m.currency)} width={60} /><Tooltip {...tooltipStyle} formatter={(v) => fmt(v)} /><Legend /><Bar dataKey="oneTime" name="One-time" stackId="a" fill={C.warn} /><Bar dataKey="recurring" name="Recurring" stackId="a" fill={C.accent} radius={[4, 4, 0, 0]} /></BarChart>
        </ChartCard>
        <ChartCard title="Outstanding payments by client" note={m.outstandingByClient.length ? undefined : 'No outstanding balances.'}>
          <BarChart data={m.outstandingByClient} layout="vertical"><CartesianGrid horizontal={false} stroke={C.line} /><XAxis type="number" {...axisProps} tickFormatter={(v) => moneyCompact(v, m.currency)} /><YAxis type="category" dataKey="name" {...axisProps} width={110} /><Tooltip {...tooltipStyle} formatter={(v) => fmt(v)} /><Bar dataKey="outstanding" name="Outstanding" fill={C.bad} radius={[0, 4, 4, 0]} /></BarChart>
        </ChartCard>
        <ChartCard title="Revenue by service (selected period)" note={m.revenueByService.length ? undefined : 'No payments in this period.'}>
          <PieChart><Pie data={m.revenueByService} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>{m.revenueByService.map((_, i) => <Cell key={i} fill={PIE[i % PIE.length]} />)}</Pie><Tooltip {...tooltipStyle} formatter={(v) => fmt(v)} /><Legend /></PieChart>
        </ChartCard>
        <Card title="Overdue payments" pad={false}>
          <Table
            rows={m.overdue}
            empty={<p className="px-4 py-5 text-[13px] text-muted">Nothing overdue.</p>}
            columns={[
              { key: 'c', label: 'Client', render: (r) => <Link className="font-semibold text-accent" to={`/clients/${r.clientId}`}>{r.clientName}</Link> },
              { key: 'serviceName', label: 'Service' },
              { key: 'due', label: 'Was due', render: (r) => date(r.nextPaymentDue) },
              { key: 'outstanding', label: 'Outstanding', right: true, render: (r) => fmt(r.outstanding) },
            ]}
          />
        </Card>
      </div>
    </>
  );
}

function WeeklyBusinessBrief({ services, payments, now }) {
  const brief = useMemo(() => buildWeeklyBusinessBrief({ services, payments }, now), [services, payments, now]);
  const dateRange = formatBusinessDateRange(brief.weekStart, brief.weekEnd);
  const moneyRows = (totals) => {
    const entries = Object.entries(totals || {}).sort(([a], [b]) => a.localeCompare(b));
    return entries.length ? entries.map(([currency, amount]) => (
      <div key={currency} className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">{currency}</span>
        <span className="font-bold tabular-nums">{money(amount, currency)}</span>
      </div>
    )) : <p className="text-sm text-muted">No activity yet</p>;
  };

  return (
    <section className="card min-w-0" aria-label="Weekly Business Brief">
      <header className="flex items-start justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="text-sm font-bold">Weekly brief</h2>
          <p className="truncate text-[11px] text-muted">{dateRange} · Asia/Karachi · so far</p>
        </div>
      </header>
      <div className="space-y-3 p-4">
        <div><p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Net received</p><div className="mt-1 space-y-1">{moneyRows(brief.netReceivedByCurrency)}</div></div>
        <div className="flex items-baseline justify-between border-t border-line pt-3"><p className="text-[13px] text-muted">Payments received</p><p className="text-lg font-extrabold tabular-nums">{brief.incomingPaymentCount}</p></div>
        <div className="border-t border-line pt-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Due this week <span className="font-normal normal-case">(expected, not revenue)</span></p><div className="mt-1 space-y-1">{moneyRows(brief.dueByCurrency)}</div></div>
      </div>
    </section>
  );
}

function NeedsAttention({ alerts }) {
  const LABEL = { overdue: ['Overdue', 'bg-bad/12 text-bad', AlertTriangle], due_today: ['Due today', 'bg-warn/15 text-warn', Clock], upcoming_payment: ['Due soon', 'bg-accent/12 text-accent', CalendarClock], service_ending: ['Ending', 'bg-sunken text-muted', CalendarClock] };
  const shown = alerts.slice(0, 7);
  return (
    <section className="card" aria-label="Needs attention">
      <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-bold">Needs attention {alerts.length > 0 && <span className="rounded-full bg-bad/12 px-1.5 text-[11px] font-bold text-bad">{alerts.length}</span>}</h2>
        <Link to="/pending-payments" className="text-xs font-semibold text-accent hover:underline">Pending payments</Link>
      </header>
      {shown.length === 0 ? (
        <div className="flex items-center gap-3 px-4 py-6 text-[13px] text-muted"><CheckCircle2 className="h-5 w-5 text-good" /> Nothing needs attention: no overdue, due-today or upcoming payments in the next 7 days.</div>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((a) => {
            const [label, tone, Icon] = LABEL[a.type] || LABEL.upcoming_payment;
            const when = a.type === 'overdue' ? `${a.daysOverdue} day${a.daysOverdue === 1 ? '' : 's'} overdue` : a.type === 'due_today' ? 'due today' : a.type === 'service_ending' ? `ends in ${a.daysRemaining} day${a.daysRemaining === 1 ? '' : 's'}` : `due in ${a.daysRemaining} day${a.daysRemaining === 1 ? '' : 's'}`;
            return (
              <li key={a.id}>
                <Link to={`/clients/${a.clientId}`} className="flex items-center gap-3 px-4 py-2 transition-colors hover:bg-sunken">
                  <span className={`inline-flex w-[84px] shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold ${tone}`}><Icon className="h-3 w-3" />{label}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold">{a.clientName}</span><span className="block truncate text-xs text-muted">{a.serviceName} · {when}</span></span>
                  {a.outstanding != null && <span className="shrink-0 text-[13px] font-bold tabular-nums">{money(a.outstanding, a.currency)}</span>}
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {alerts.length > shown.length && <p className="border-t border-line px-4 py-2 text-xs text-muted">+{alerts.length - shown.length} more in the notification centre.</p>}
    </section>
  );
}

/* ====================== Sales / Outreach ====================== */
function ClosingsDashboard() {
  const { user } = useAuth();
  const { data, loading, error } = useLoad(async () => ({ closings: await closingsRepo.all(), employees: await loadEmployees() }));
  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const mine = byEmployee(data.closings, user.$id);
  const now = currentMonthKey();
  const people = data.employees.map((e) => ({ userId: e.userId, name: e.name }));
  const currency = currenciesOf(mine)[0] || currenciesOf(data.closings)[0] || 'USD';
  const thisMonth = summarize(inMonth(mine, now));
  const all = summarize(mine);
  const rank = rankInMonth(data.closings, people, user.$id, now, currency);
  const series = countsPerMonth(mine, 6).map((x) => ({ label: monthShort(x.key), closings: x.count }));
  return (
    <>
      <PageHeader title={`Welcome, ${user.name.split(' ')[0]}`} subtitle="Your personal performance, from your own paid closing records." actions={<Link to="/closings" className="btn btn-primary">Record a paid closing</Link>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Closings this month" value={thisMonth.count} sub={rank ? `rank #${rank} on the team` : 'close your first one!'} />
        <Stat label="Received this month" value={money(thisMonth.amounts[currency] || 0, currency)} tone="good" />
        <Stat label="Closings, all time" value={all.count} />
        <Stat label="Received, all time" value={money(all.amounts[currency] || 0, currency)} sub={currency} tone="good" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="My paid closings, last 6 months">
          <BarChart data={series}><CartesianGrid vertical={false} stroke={C.line} /><XAxis dataKey="label" {...axisProps} /><YAxis {...axisProps} allowDecimals={false} width={30} /><Tooltip {...tooltipStyle} /><Bar dataKey="closings" name="Closings" fill={C.accent} radius={[4, 4, 0, 0]} /></BarChart>
        </ChartCard>
        <LatestClosings />
      </div>
    </>
  );
}

function ProfitStrip({ expenses, payments, currency, now }) {
  const month = currentMonthKeyYmd(now);
  const p = profitForMonth(expenses, payments, currency, month);
  const tone = p.profit < 0 ? 'text-bad' : 'text-good';
  return (
    <section className="card min-w-0" aria-label="Profit this month">
      <header className="flex items-start justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="text-sm font-bold">Profit this month</h2>
          <p className="truncate text-[11px] text-muted">{monthLongYmd(month)} · {currency}</p>
        </div>
        <Link to="/expenses" className="text-xs font-semibold text-accent hover:underline">Expenses</Link>
      </header>
      <dl className="space-y-2 px-4 pb-1 pt-4 text-[13px]">
        <div className="flex items-baseline justify-between gap-3"><dt className="text-muted">Received</dt><dd className="font-bold tabular-nums">{money(p.revenue, currency)}</dd></div>
        <div className="flex items-baseline justify-between gap-3"><dt className="text-muted">Spent</dt><dd className="font-bold tabular-nums">{money(p.expenses, currency)}</dd></div>
        <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2"><dt className="font-semibold">Net profit</dt><dd className={`text-lg font-extrabold tabular-nums ${tone}`}>{money(p.profit, currency)}</dd></div>
      </dl>
      <p className="px-4 pb-3 text-[11px] text-muted">{p.margin != null ? `Margin ${(p.margin * 100).toFixed(0)}% · ` : 'Margin n/a (no revenue yet) · '}received payments minus expenses</p>
    </section>
  );
}

/* ====================== Developer ====================== */
function DeveloperDashboard() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title={`Welcome, ${user.name.split(' ')[0]}`} subtitle="Your team's latest wins, plus your workspace tools." />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2"><LatestClosings /></div>
        <Card title="Quick links">
          <div className="flex flex-col gap-2">
            <Link to="/performance" className="btn btn-ghost justify-start">Performance</Link>
            <Link to="/materials" className="btn btn-ghost justify-start">Material Library</Link>
            <Link to="/tools" className="btn btn-ghost justify-start">Tools</Link>
          </div>
        </Card>
      </div>
    </>
  );
}
