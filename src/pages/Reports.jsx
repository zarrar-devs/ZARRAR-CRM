import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { loadEmployees, useAuth } from '../context/AuthContext';
import { Button, Card, ErrorBox, PageHeader, Spinner, Table, useLoad } from '../components/ui';
import { C, ChartCard, PIE, axisProps, tooltipStyle } from '../components/Widgets';
import { listAll, T } from '../lib/api';
import { signed } from '../lib/finance';
import { download, money, toCsv } from '../lib/format';
import { closingsRepo } from '../lib/closingsRepo';
import { addMonths, averageDeal, byEmployee, counted, currenciesOf, currentMonthKey, inMonth, monthLong, monthShort, summarize } from '../lib/closings';
import { isManager } from '../lib/roles';
import { Person } from '../components/Avatar';
import { Amounts } from './Performance';
import { currenciesOfExpenses, monthlyProfit } from '../lib/expenses';

export default function Reports() {
  const { role, user } = useAuth();
  const owner = isManager(role); // owner + admin
  const { data, loading, error } = useLoad(async () => ({
    closings: await closingsRepo.all(),
    employees: await loadEmployees(),
    clients: owner ? await listAll(T.clients) : [],
    services: owner ? await listAll(T.clientServices) : [],
    payments: owner ? await listAll(T.payments) : [],
    expenses: owner ? await listAll(T.expenses) : [],
  }));

  const v = useMemo(() => {
    if (!data) return null;
    const people = owner
      ? data.employees.filter((e) => ['sales', 'outreach', 'admin', 'owner'].includes(e.role) && (e.status === 'active' || byEmployee(counted(data.closings), e.userId).length))
      : [{ userId: user.$id, name: user.name, role }];
    const now = currentMonthKey();
    const last = addMonths(now, -1);
    const year = now.slice(0, 4);
    const currency = currenciesOf(data.closings)[0] || 'USD';
    const perf = people.map((p) => {
      const mine = byEmployee(data.closings, p.userId);
      const all = summarize(mine);
      return {
        employee: p, total: all.count, amounts: all.amounts, thisMonth: summarize(inMonth(mine, now)).count, lastMonth: summarize(inMonth(mine, last)).count,
        thisYear: summarize(mine.filter((c) => c.closedAt.startsWith(year))).count, avg: averageDeal(mine, currency),
      };
    }).sort((a, b) => b.total - a.total);
    const compare = Array.from({ length: 6 }, (_, i) => {
      const key = addMonths(now, i - 5);
      const row = { label: monthShort(key) };
      people.forEach((p) => { row[p.name] = summarize(inMonth(byEmployee(data.closings, p.userId), key)).count; });
      return row;
    });
    const byClient = {};
    const byService = {};
    const svc = Object.fromEntries(data.services.map((s) => [s.$id, s]));
    const cl = Object.fromEntries(data.clients.map((c) => [c.$id, c]));
    data.payments.forEach((p) => {
      const a = signed(p);
      if (!a) return;
      const ck = `${cl[p.clientId]?.name || '-'}|${p.currency}`;
      byClient[ck] = (byClient[ck] || 0) + a;
      const sk = `${svc[p.clientServiceId]?.serviceName || 'Other'}|${p.currency}`;
      byService[sk] = (byService[sk] || 0) + a;
    });
    const toRows = (o) => Object.entries(o).map(([k, val]) => { const [name, currency] = k.split('|'); return { id: k, name, currency, value: val }; }).sort((a, b) => b.value - a.value);
    // Profit and loss per currency (never converted): received payments minus expenses, last 6 months.
    const pnlCurrencies = [...new Set([...currenciesOfExpenses(data.expenses), ...data.payments.map((p) => p.currency)])].filter(Boolean);
    const pnl = pnlCurrencies.flatMap((c) => monthlyProfit(data.expenses, data.payments, c, 6).reverse().map((r) => ({ ...r, id: `${c}-${r.month}`, currency: c })));
    return { pnl, people, perf, compare, currency, byClient: toRows(byClient), byService: toRows(byService) };
  }, [data, owner, role, user]);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;

  return (
    <>
      <PageHeader title="Reports" subtitle={owner ? 'Employee performance (paid closings) and revenue breakdowns, all from real records.' : 'Your paid-closing performance.'}
        actions={owner && <Button variant="ghost" onClick={() => download('employee-performance.csv', toCsv(v.perf.map((p) => ({ employee: p.employee.name, role: p.employee.role, paidClosings: p.total, thisMonth: p.thisMonth, lastMonth: p.lastMonth, thisYear: p.thisYear, amountReceived: Object.entries(p.amounts).map(([c, n]) => `${c} ${n}`).join('; ') }))), 'text/csv')}><Download className="h-4 w-4" /> Export performance</Button>} />
      <Card title={owner ? 'Employee performance (paid closings)' : 'My performance'} pad={false} className="mb-4">
        <Table rows={v.perf.map((p) => ({ ...p, id: p.employee.userId }))}
          empty={<p className="px-4 py-5 text-[13px] text-muted">No employees yet.</p>}
          columns={[
            { key: 'n', label: 'Employee', render: (r) => <Person id={r.employee.userId} name={r.employee.name} /> },
            { key: 'total', label: 'Paid closings', right: true }, { key: 'thisMonth', label: 'This month', right: true }, { key: 'lastMonth', label: 'Last month', right: true },
            { key: 'thisYear', label: 'This year', right: true },
            { key: 'amt', label: 'Total received', right: true, render: (r) => <span className="font-semibold text-good"><Amounts amounts={r.amounts} /></span> },
            { key: 'avg', label: `Avg deal (${v.currency})`, right: true, render: (r) => (r.avg === null ? '-' : money(r.avg, v.currency)) },
          ]} />
      </Card>
      <div className="mb-4">
        <ChartCard title="Monthly performance comparison (paid closings, last 6 months)">
          <BarChart data={v.compare}><CartesianGrid vertical={false} stroke={C.line} /><XAxis dataKey="label" {...axisProps} /><YAxis {...axisProps} allowDecimals={false} width={30} /><Tooltip {...tooltipStyle} /><Legend />
            {v.people.map((p, i) => <Bar key={p.userId} dataKey={p.name} fill={PIE[i % PIE.length]} radius={[4, 4, 0, 0]} />)}</BarChart>
        </ChartCard>
      </div>
      {owner && (
        <Card title="Profit & loss, last 6 months" pad={false} className="mb-4">
          <Table rows={v.pnl} empty={<p className="px-4 py-5 text-[13px] text-muted">No payments or expenses yet.</p>} columns={[
            { key: 'month', label: 'Month', render: (r) => monthLong(r.month) },
            { key: 'currency', label: 'Currency' },
            { key: 'revenue', label: 'Received', right: true, render: (r) => money(r.revenue, r.currency) },
            { key: 'expenses', label: 'Spent', right: true, render: (r) => money(r.expenses, r.currency) },
            { key: 'profit', label: 'Net profit', right: true, render: (r) => <span className={`font-bold ${r.profit < 0 ? 'text-bad' : 'text-good'}`}>{money(r.profit, r.currency)}</span> },
          ]} />
        </Card>
      )}
      {owner && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Revenue received by client (all time)" pad={false}>
            <Table rows={v.byClient} empty={<p className="px-4 py-5 text-[13px] text-muted">No payments yet.</p>} columns={[{ key: 'name', label: 'Client' }, { key: 'value', label: 'Net received', right: true, render: (r) => money(r.value, r.currency) }]} />
          </Card>
          <Card title="Revenue received by service (all time)" pad={false}>
            <Table rows={v.byService} empty={<p className="px-4 py-5 text-[13px] text-muted">No payments yet.</p>} columns={[{ key: 'name', label: 'Service' }, { key: 'value', label: 'Net received', right: true, render: (r) => money(r.value, r.currency) }]} />
          </Card>
        </div>
      )}
    </>
  );
}
