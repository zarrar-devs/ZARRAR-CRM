import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { Copy, Download, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinancialData } from '../context/FinancialDataContext';
import { Button, Card, Empty, ErrorBox, Field, FormModal, Input, PageHeader, Select, Spinner, Stat, Table, Textarea, useToast } from '../components/ui';
import { C, ChartCard, CurrencyTabs, axisProps, tooltipStyle } from '../components/Widgets';
import { DatePicker } from '../components/DatePicker';
import { createRow, deleteRow, updateRow, T } from '../lib/api';
import { addMonths, closedDate, currentMonthKey, monthLong, monthShort, todayYmd } from '../lib/closings';
import { download, money, moneyCompact, pct, toCsv } from '../lib/format';
import {
  EXPENSE_CATEGORIES, EXPENSE_CURRENCIES, EXPENSE_METHODS, byCategory, categoryLabel, currenciesOfExpenses, emptyExpenseForm, expenseFieldErrors, expenseMonths, expenseToForm, expenseTotals,
  filterExpenses, methodLabel, monthlyProfit, newestFirst, parseExpenseForm, profitAllTime, profitForMonth, round2, totalSpent, totalsByCurrency,
} from '../lib/expenses';

const BAR_TONES = ['bg-accent', 'bg-good', 'bg-warn', 'bg-bad', 'bg-muted', 'bg-accent/60', 'bg-good/60', 'bg-warn/60', 'bg-bad/60', 'bg-muted/60'];

export default function Expenses() {
  const { user } = useAuth();
  const toast = useToast();
  const fin = useFinancialData();
  const [month, setMonth] = useState(currentMonthKey()); // '' = all time
  const [curPick, setCurPick] = useState(null);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [form, setForm] = useState(null); // null | { id?, values }
  const [showAllMonths, setShowAllMonths] = useState(false);

  const expenses = fin.data?.expenses;
  const payments = fin.data?.payments;

  const v = useMemo(() => {
    if (!expenses) return null;
    const currencies = [...new Set([...currenciesOfExpenses(expenses), ...(payments || []).map((p) => p.currency)])].filter(Boolean);
    const currency = curPick && currencies.includes(curPick) ? curPick : currencies[0] || 'USD';
    const months = expenseMonths(expenses);
    const inCur = expenses.filter((e) => e.currency === currency);
    const list = filterExpenses(inCur, { q, category, month }).sort(newestFirst);
    const categories = byCategory(expenses, currency, month || null);
    const pnl = month ? profitForMonth(expenses, payments || [], currency, month) : null;
    const spent = totalSpent(expenses, currency, month || null);
    const listTotal = round2(list.reduce((sum, e) => sum + (Number(e.amount) || 0), 0));
    const totals = expenseTotals(expenses, currency);
    const period = pnl || profitAllTime(expenses, payments || [], currency);
    const summary = monthlyProfit(expenses, payments || [], currency, Math.max(1, Math.min(months.length, 36))).reverse(); // newest first
    const counts = new Map();
    inCur.forEach((e) => { const k = e.spentAt.slice(0, 7); counts.set(k, (counts.get(k) || 0) + 1); });
    return { currencies, currency, months, list, listTotal, categories, pnl, period, spent, totals, summary, counts, others: totalsByCurrency(expenses).filter(([c]) => c !== currency), series: monthlyProfit(expenses, payments || [], currency, 6) };
  }, [expenses, payments, curPick, month, q, category]);

  if (fin.loading && !expenses) return <Spinner />;
  if (fin.error) return <ErrorBox error={fin.error} />;
  if (!v) return <Spinner />;

  const fmt = (n) => money(n, v.currency);
  const top = v.categories[0];
  const label = month ? monthLong(month) : 'All time';

  const save = async (values) => {
    const row = parseExpenseForm(values);
    if (form?.id) await updateRow(T.expenses, form.id, row);
    else await createRow(T.expenses, { ...row, createdBy: user.$id });
    // Jump to where the saved expense lives so it never seems to vanish (e.g. an expense dated last month).
    const savedMonth = row.spentAt.slice(0, 7);
    const moved = month && month !== savedMonth;
    if (moved) setMonth(savedMonth);
    if (v.currency !== row.currency) setCurPick(row.currency);
    setQ(''); setCategory('');
    toast(`${form?.id ? 'Expense updated' : 'Expense added'}${moved ? ` · showing ${monthLong(savedMonth)}` : ''}`);
  };
  const remove = async (e) => {
    if (!window.confirm(`Delete "${e.title}" (${money(e.amount, e.currency)})? This cannot be undone.`)) return;
    try { await deleteRow(T.expenses, e.$id); toast('Expense deleted'); } catch (err) { toast(err.message, 'err'); }
  };
  const exportCsv = () => {
    const rows = v.list.map((e) => ({ date: e.spentAt.slice(0, 10), title: e.title, category: categoryLabel(e.category), vendor: e.vendor || '', method: methodLabel(e.method), amount: e.amount, currency: e.currency, notes: e.notes || '' }));
    download(`expenses-${month || 'all'}-${v.currency}.csv`, toCsv(rows), 'text/csv');
  };

  return (
    <>
      <PageHeader
        title="Expenses"
        subtitle="Everything the business spends. Profit is calculated from payments actually received minus these expenses."
        actions={<>
          <CurrencyTabs currencies={v.currencies} value={v.currency} onChange={setCurPick} />
          <select className="input w-auto" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
            <option value="">All time</option>
            {v.months.map((m) => <option key={m} value={m}>{monthLong(m)}</option>)}
          </select>
          <Button onClick={() => setForm({ values: emptyExpenseForm(v.currency) })}><Plus className="h-4 w-4" /> Add expense</Button>
        </>}
      />

      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Total spent · all time" value={fmt(v.totals.total)} sub={v.totals.count ? `${v.totals.count} expense${v.totals.count === 1 ? '' : 's'} since ${monthLong(v.totals.firstMonth)}` : 'No expenses yet'} tone={v.totals.total > 0 ? 'bad' : undefined} />
        <Stat label={`This month · ${monthShort(currentMonthKey())}`} value={fmt(v.totals.thisMonth)} sub={v.totals.lastMonth > 0 ? `${v.totals.delta >= 0 ? '+' : ''}${(v.totals.delta * 100).toFixed(0)}% vs last month` : 'No spending last month to compare'} />
        <Stat label="Last month" value={fmt(v.totals.lastMonth)} sub={monthLong(addMonths(currentMonthKey(), -1))} />
        <Stat label="Average per month" value={fmt(v.totals.average)} sub={v.totals.months ? `over ${v.totals.months} month${v.totals.months === 1 ? '' : 's'}, incl. this one` : 'n/a'} />
        <Stat label={`Received · ${label}`} value={fmt(v.period.revenue)} sub="payments received, minus refunds" />
        <Stat label={`Net profit · ${label}`} value={fmt(v.period.profit)} tone={v.period.profit < 0 ? 'bad' : v.period.revenue > 0 || v.period.expenses > 0 ? 'good' : undefined} sub={v.period.margin != null ? `${pct(v.period.margin)} margin` : 'margin n/a (nothing received)'} />
      </div>
      {v.others.length > 0 && (
        <p className="mb-3 text-xs text-muted">Other currencies are never converted or added together: {v.others.map(([c, t]) => `${c} ${money(t, c)} spent in total`).join(' · ')}. Use the currency switch above to view them.</p>
      )}

      <div className="mb-4 grid items-start gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <ChartCard title={`Received vs spent, last 6 months (${v.currency})`} note="Received = payments marked received, minus refunds. Pending and failed payments never count.">
            <BarChart data={v.series.map((r) => ({ ...r, label: monthShort(r.month) }))}>
              <CartesianGrid vertical={false} stroke={C.line} />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} width={48} tickFormatter={(n) => moneyCompact(n, v.currency)} />
              <Tooltip {...tooltipStyle} formatter={(n) => money(n, v.currency)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="revenue" name="Received" fill={C.good} radius={[4, 4, 0, 0]} />
              <Bar dataKey="expenses" name="Spent" fill={C.bad} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartCard>
        </div>
        <Card title={`Where the money goes · ${label}`} className="lg:col-span-2" actions={top ? <span className="text-xs text-muted">Biggest: <b className="text-ink">{top.label}</b></span> : null}>
          {v.categories.length === 0 ? <p className="text-sm text-muted">No expenses in this period.</p> : (
            <ul className="space-y-3">
              {v.categories.map((c, i) => (
                <li key={c.category}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-semibold">{c.label} <span className="font-normal text-muted">· {c.count}</span></span>
                    <span className="shrink-0 tabular-nums">{fmt(c.total)} <span className="text-xs text-muted">{pct(c.share)}</span></span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-sunken"><div className={`h-full rounded-full ${BAR_TONES[i % BAR_TONES.length]}`} style={{ width: `${Math.max(2, c.share * 100)}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title={`Month by month (${v.currency})`} pad={false} className="mb-4"
        actions={v.summary.length > 6 ? <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={() => setShowAllMonths((x) => !x)}>{showAllMonths ? 'Show fewer' : `Show all ${v.summary.length} months`}</button> : null}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse">
            <thead className="border-b border-line bg-sunken"><tr>
              <th className="th">Month</th><th className="th text-right">Expenses</th><th className="th text-right">Spent</th><th className="th text-right">Received</th><th className="th text-right">Net profit</th>
            </tr></thead>
            <tbody className="divide-y divide-line">
              {(showAllMonths ? v.summary : v.summary.slice(0, 6)).map((r) => (
                <tr key={r.month} onClick={() => setMonth(r.month)} className={`cursor-pointer transition-colors hover:bg-sunken/70 ${r.month === month ? 'bg-accent/8' : ''}`} aria-selected={r.month === month}>
                  <td className="td font-semibold">{monthLong(r.month)}{r.month === currentMonthKey() && <span className="ml-1.5 text-[11px] font-semibold text-muted">(so far)</span>}</td>
                  <td className="td text-right tabular-nums text-muted">{v.counts.get(r.month) || 0}</td>
                  <td className="td text-right font-bold tabular-nums">{fmt(r.expenses)}</td>
                  <td className="td text-right tabular-nums">{fmt(r.revenue)}</td>
                  <td className={`td text-right font-bold tabular-nums ${r.profit < 0 ? 'text-bad' : r.profit > 0 ? 'text-good' : 'text-muted'}`}>{fmt(r.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-4 py-2 text-[11px] text-muted">Click a month to filter the expense list below. Received counts only payments marked received, minus refunds.</p>
      </Card>

      <Card
        title={`Expenses · ${label}`}
        pad={false}
        actions={<><span className="hidden text-xs tabular-nums text-muted sm:inline">{v.list.length} expense{v.list.length === 1 ? '' : 's'} · <b className="text-ink">{fmt(v.listTotal)}</b>{(q || category) ? ' (filtered)' : ''}</span><Button variant="ghost" onClick={exportCsv} disabled={!v.list.length}><Download className="h-4 w-4" /> CSV</Button></>}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
            <input className="input pl-9" placeholder="Search title, vendor or notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search expenses" />
          </div>
          <select className="input w-auto" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
            <option value="">All categories</option>
            {EXPENSE_CATEGORIES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
          </select>
        </div>
        <Table
          rows={v.list}
          empty={<Empty title={expenses.length ? 'No expenses match' : 'No expenses yet'} hint={expenses.length ? 'Try another month, category or search.' : 'Add your first expense: subscriptions, ads, contractors, anything the business pays for.'} action={<Button onClick={() => setForm({ values: emptyExpenseForm(v.currency) })}><Plus className="h-4 w-4" /> Add expense</Button>} />}
          columns={[
            { key: 'spentAt', label: 'Date', render: (e) => closedDate(e.spentAt) },
            { key: 'title', label: 'Expense', render: (e) => <div className="min-w-0"><p className="font-semibold">{e.title}</p>{(e.vendor || e.notes) && <p className="max-w-xs truncate text-xs text-muted">{[e.vendor, e.notes].filter(Boolean).join(' · ')}</p>}</div> },
            { key: 'category', label: 'Category', render: (e) => categoryLabel(e.category) },
            { key: 'method', label: 'Paid by', render: (e) => methodLabel(e.method) || '-' },
            { key: 'amount', label: 'Amount', right: true, render: (e) => <span className="font-bold">{money(e.amount, e.currency)}</span> },
            {
              key: 'actions', label: '', right: true,
              render: (e) => (
                <div className="flex justify-end gap-1">
                  <button className="rounded p-1.5 text-muted hover:bg-sunken hover:text-ink" aria-label={`Edit ${e.title}`} title="Edit" onClick={() => setForm({ id: e.$id, values: expenseToForm(e) })}><Pencil className="h-4 w-4" /></button>
                  <button className="rounded p-1.5 text-muted hover:bg-sunken hover:text-ink" aria-label={`Duplicate ${e.title}`} title="Duplicate with today's date" onClick={() => setForm({ values: { ...expenseToForm(e), spentAt: todayYmd() } })}><Copy className="h-4 w-4" /></button>
                  <button className="rounded p-1.5 text-muted hover:bg-bad/10 hover:text-bad" aria-label={`Delete ${e.title}`} title="Delete" onClick={() => remove(e)}><Trash2 className="h-4 w-4" /></button>
                </div>
              ),
            },
          ]}
        />
      </Card>

      <FormModal open={!!form} title={form?.id ? 'Edit expense' : 'Add expense'} initial={form?.values} onClose={() => setForm(null)} onSave={save} validate={(vals) => expenseFieldErrors(vals)} saveLabel={form?.id ? 'Save changes' : 'Add expense'}>
        {(val, set, errors = {}) => (
          <>
            <Field label="What was it for? *" error={errors.title}><Input maxLength={160} autoFocus value={val.title || ''} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Notion team plan" /></Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Amount *" className="sm:col-span-2" error={errors.amount}><Input inputMode="decimal" value={val.amount ?? ''} onChange={(e) => set('amount', e.target.value)} placeholder="0.00" /></Field>
              <Field label="Currency *" error={errors.currency}><Select options={EXPENSE_CURRENCIES} value={val.currency} onChange={(e) => set('currency', e.target.value)} /></Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Category *" error={errors.category}><Select options={EXPENSE_CATEGORIES} value={val.category} onChange={(e) => set('category', e.target.value)} /></Field>
              <Field label="Date *" error={errors.spentAt}><DatePicker value={val.spentAt || ''} onChange={(d) => set('spentAt', d)} max={todayYmd()} placeholder="Choose date" clearable={false} /></Field>
              <Field label="Vendor" error={errors.vendor}><Input maxLength={120} value={val.vendor || ''} onChange={(e) => set('vendor', e.target.value)} placeholder="Who was paid" /></Field>
              <Field label="Paid by"><Select placeholder="Not specified" options={EXPENSE_METHODS} value={val.method || ''} onChange={(e) => set('method', e.target.value)} /></Field>
            </div>
            <Field label="Notes" hint="Optional, up to 500 characters." error={errors.notes}><Textarea maxLength={500} value={val.notes || ''} onChange={(e) => set('notes', e.target.value)} /></Field>
          </>
        )}
      </FormModal>
    </>
  );
}
