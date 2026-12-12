import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { Copy, Download, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinancialData } from '../context/FinancialDataContext';
import { Button, Card, Empty, ErrorBox, Field, FormModal, Input, PageHeader, Select, Spinner, Stat, Table, Textarea, useToast } from '../components/ui';
import { C, ChartCard, CurrencyTabs, axisProps, tooltipStyle } from '../components/Widgets';
import { DatePicker } from '../components/DatePicker';
import { createRow, deleteRow, updateRow, T } from '../lib/api';
import { closedDate, currentMonthKey, monthLong, monthShort, todayYmd } from '../lib/closings';
import { download, money, moneyCompact, pct, toCsv } from '../lib/format';
import {
  EXPENSE_CATEGORIES, EXPENSE_CURRENCIES, EXPENSE_METHODS, byCategory, categoryLabel, currenciesOfExpenses, emptyExpenseForm, expenseMonths, expenseToForm,
  filterExpenses, methodLabel, monthlyProfit, newestFirst, parseExpenseForm, profitForMonth, totalSpent,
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
    return { currencies, currency, months, list, categories, pnl, spent, series: monthlyProfit(expenses, payments || [], currency, 6) };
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
    toast(form?.id ? 'Expense updated' : 'Expense added');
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

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Spent · ${label}`} value={fmt(v.spent)} sub={`${v.list.length} shown`} tone={v.spent > 0 ? 'bad' : undefined} />
        <Stat label="Received" value={v.pnl ? fmt(v.pnl.revenue) : '-'} sub={month ? 'payments received that month' : 'pick a month to compare'} />
        <Stat label="Net profit" value={v.pnl ? fmt(v.pnl.profit) : '-'} tone={v.pnl ? (v.pnl.profit < 0 ? 'bad' : 'good') : undefined} sub={v.pnl?.margin != null ? `${pct(v.pnl.margin)} margin` : 'received minus expenses'} />
        <Stat label="Biggest cost" value={top ? top.label : '-'} sub={top ? `${fmt(top.total)} · ${pct(top.share)} of spend` : 'no expenses yet'} />
      </div>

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
        <Card title={`Where the money goes · ${label}`} className="lg:col-span-2">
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

      <Card
        title="Expenses"
        pad={false}
        actions={<Button variant="ghost" onClick={exportCsv} disabled={!v.list.length}><Download className="h-4 w-4" /> CSV</Button>}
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

      <FormModal open={!!form} title={form?.id ? 'Edit expense' : 'Add expense'} initial={form?.values} onClose={() => setForm(null)} onSave={save} saveLabel={form?.id ? 'Save changes' : 'Add expense'}>
        {(val, set) => (
          <>
            <Field label="What was it for? *"><Input required maxLength={160} autoFocus value={val.title || ''} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Notion team plan" /></Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Amount *" className="sm:col-span-2"><Input required inputMode="decimal" value={val.amount ?? ''} onChange={(e) => set('amount', e.target.value)} placeholder="0.00" /></Field>
              <Field label="Currency *"><Select options={EXPENSE_CURRENCIES} value={val.currency} onChange={(e) => set('currency', e.target.value)} /></Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Category *"><Select options={EXPENSE_CATEGORIES} value={val.category} onChange={(e) => set('category', e.target.value)} /></Field>
              <Field label="Date *"><DatePicker value={val.spentAt || ''} onChange={(d) => set('spentAt', d)} max={todayYmd()} placeholder="Choose date" clearable={false} /></Field>
              <Field label="Vendor"><Input maxLength={120} value={val.vendor || ''} onChange={(e) => set('vendor', e.target.value)} placeholder="Who was paid" /></Field>
              <Field label="Paid by"><Select placeholder="Not specified" options={EXPENSE_METHODS} value={val.method || ''} onChange={(e) => set('method', e.target.value)} /></Field>
            </div>
            <Field label="Notes" hint="Optional, up to 500 characters."><Textarea maxLength={500} value={val.notes || ''} onChange={(e) => set('notes', e.target.value)} /></Field>
          </>
        )}
      </FormModal>
    </>
  );
}
