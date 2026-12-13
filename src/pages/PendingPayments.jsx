import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Search, X } from 'lucide-react';
import { Badge, Card, Empty, ErrorBox, Input, PageHeader, Select, Spinner, Stat, StatusBadge, Table, Tabs } from '../components/ui';
import { useFinancialData } from '../context/FinancialDataContext';
import { buildPendingPaymentData } from '../lib/pendingPayments';
import { date, money, titleCase } from '../lib/format';
import { DatePicker } from '../components/DatePicker';

const EMPTY_FILTERS = { search: '', currency: '', dueFrom: '', dueTo: '' };

function TransactionDetails({ row }) {
  const transactions = [
    ...row.pendingTransactions.map((payment) => ({ ...payment, displayStatus: 'pending' })),
    ...row.failedTransactions.map((payment) => ({ ...payment, displayStatus: 'failed' })),
  ];
  if (!transactions.length) return <span className="text-muted">—</span>;

  return (
    <div className="min-w-[150px] space-y-2">
      {transactions.map((payment) => (
        <div key={payment.$id} className="text-xs">
          <div className="flex items-center gap-2">
            <StatusBadge value={payment.displayStatus} />
            <span className="font-semibold tabular-nums">{money(payment.amount, payment.currency || row.currency)}</span>
          </div>
          <p className="mt-0.5 text-muted">{titleCase(payment.paymentType || 'payment')} · {date(payment.paidAt)}</p>
        </div>
      ))}
    </div>
  );
}

function Progress({ value }) {
  const progress = Math.round(value || 0);
  return (
    <div className="min-w-[95px]">
      <div className="mb-1 text-right text-xs font-semibold tabular-nums">{progress}%</div>
      <div className="h-1.5 overflow-hidden rounded-full bg-sunken" aria-label={`${progress}% received`}>
        <div className="h-full rounded-full bg-good" style={{ width: `${progress}%` }} />
      </div>
    </div>
  );
}

function MobileServiceCard({ row }) {
  return (
    <article className={`card p-4 ${row.status === 'overdue' ? 'border-bad/40' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {row.client ? <Link className="font-bold text-accent hover:underline" to={`/clients/${row.client.$id}`}>{row.client.name}</Link> : <span className="font-bold">Client unavailable</span>}
          {row.client?.company && <p className="mt-0.5 text-xs text-muted">{row.client.company}</p>}
          <p className="mt-2 text-sm font-semibold">{row.serviceName || 'Unnamed service'}</p>
          <p className="mt-0.5 text-xs text-muted">{titleCase(row.paymentType || '')}</p>
        </div>
        <StatusBadge value={row.status} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div><p className="text-xs text-muted">Contract value</p><p className="mt-0.5 font-semibold">{money(row.value, row.currency)}</p></div>
        <div><p className="text-xs text-muted">Received</p><p className="mt-0.5 font-semibold">{money(row.received, row.currency)}</p></div>
        <div><p className="text-xs text-muted">Remaining</p><p className="mt-0.5 text-base font-extrabold text-bad">{money(row.outstanding, row.currency)}</p></div>
        <div><p className="text-xs text-muted">Next payment due</p><p className="mt-0.5 font-semibold">{date(row.nextPaymentDue)}</p></div>
      </div>
      <div className="mt-4"><Progress value={row.paymentProgress} /></div>
      {(row.pendingTransactions.length > 0 || row.failedTransactions.length > 0) && (
        <div className="mt-4 border-t border-line pt-3">
          <p className="mb-2 text-xs font-semibold text-muted">Unconfirmed transactions</p>
          <TransactionDetails row={row} />
        </div>
      )}
    </article>
  );
}

export default function PendingPayments() {
  const financialData = useFinancialData();
  const data = useMemo(() => financialData.data ? buildPendingPaymentData(financialData.data, financialData.asOf) : null, [financialData.data, financialData.asOf]);
  const { loading, error, refresh: reload } = financialData;
  const [viewFilter, setViewFilter] = useState('all');
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  const filteredRows = useMemo(() => {
    if (!data) return [];
    const term = filters.search.trim().toLocaleLowerCase();
    return data.rows.filter((row) => {
      if (viewFilter === 'fully_unpaid' && !row.isFullyUnpaid) return false;
      if (viewFilter === 'partially_paid' && !row.isPartiallyPaid) return false;
      if (viewFilter === 'overdue' && row.status !== 'overdue') return false;
      if (filters.currency && row.currency !== filters.currency) return false;
      if (term) {
        const name = row.client?.name || '';
        const company = row.client?.company || '';
        if (!`${name} ${company}`.toLocaleLowerCase().includes(term)) return false;
      }
      const due = row.nextPaymentDue ? String(row.nextPaymentDue).slice(0, 10) : '';
      if (filters.dueFrom && (!due || due < filters.dueFrom)) return false;
      if (filters.dueTo && (!due || due > filters.dueTo)) return false;
      return true;
    });
  }, [data, filters, viewFilter]);

  if (loading) return <Spinner label="Loading pending payments" />;
  if (error) return <ErrorBox error={error} />;

  const { rows, summary, currencies } = data;
  const hasFilters = Object.values(filters).some(Boolean);
  const setFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event?.target ? event.target.value : event }));

  const tableRows = filteredRows.map((row) => ({ ...row, id: row.id }));

  return (
    <>
      <PageHeader
        title="Pending Payments"
        subtitle="A live view of unpaid service balances calculated from existing contracts and received transactions."
        actions={<button className="btn btn-ghost" onClick={reload}><RefreshCw className="h-4 w-4" /> Refresh</button>}
      />

      <section aria-label="Pending payment summary" className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {Object.entries(summary.outstandingByCurrency).map(([currency, amount]) => (
          <Stat key={`outstanding-${currency}`} label={`Total outstanding · ${currency}`} value={money(amount, currency)} tone="bad" />
        ))}
        <Stat label="Fully unpaid services" value={String(summary.fullyUnpaidCount)} />
        <Stat label="Partially paid services" value={String(summary.partiallyPaidCount)} tone="warn" />
        <Stat label="Overdue services" value={String(summary.overdueCount)} tone="bad" />
        {Object.keys(summary.outstandingByCurrency).map((currency) => (
          <Stat key={`partial-${currency}`} label={`Partial balances · ${currency}`} value={money(summary.partiallyPaidOutstandingByCurrency[currency] || 0, currency)} tone="warn" />
        ))}
        {!rows.length && <Stat label="Total outstanding" value="—" sub="No unpaid service balances" />}
      </section>

      <Card pad={false}>
        <div className="border-b border-line px-4 pt-2">
          <Tabs value={viewFilter} onChange={setViewFilter} tabs={[
            ['all', `All outstanding (${rows.length})`],
            ['fully_unpaid', `Fully unpaid (${summary.fullyUnpaidCount})`],
            ['partially_paid', `Partially paid (${summary.partiallyPaidCount})`],
            ['overdue', `Overdue (${summary.overdueCount})`],
          ]} />
        </div>

        <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 xl:grid-cols-5">
          <label className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
            <Input className="input pl-9" placeholder="Search client or company" value={filters.search} onChange={setFilter('search')} aria-label="Search client or company" />
          </label>
          <Select placeholder="All currencies" options={currencies} value={filters.currency} onChange={setFilter('currency')} aria-label="Currency" />
          <DatePicker value={filters.dueFrom} onChange={setFilter('dueFrom')} ariaLabel="Due date from" placeholder="Due from" />
          <DatePicker value={filters.dueTo} onChange={setFilter('dueTo')} ariaLabel="Due date to" placeholder="Due to" />
          <button className="btn btn-ghost" onClick={() => setFilters(EMPTY_FILTERS)} disabled={!hasFilters}><X className="h-4 w-4" /> Clear filters</button>
        </div>

        <div className="hidden lg:block">
          <Table rows={tableRows} empty={<Empty title="No outstanding services match" hint="Try changing the status, currency, search or due-date filters." />}
            columns={[
              { key: 'client', label: 'Client', render: (row) => (
                <div className="min-w-[130px]">
                  {row.client ? <Link className="font-semibold text-accent hover:underline" to={`/clients/${row.client.$id}`}>{row.client.name}</Link> : <span>—</span>}
                  {row.client?.company && <p className="mt-0.5 text-xs text-muted">{row.client.company}</p>}
                </div>
              ) },
              { key: 'serviceName', label: 'Service', render: (row) => <span className="font-semibold">{row.serviceName || '—'}</span> },
              { key: 'paymentType', label: 'Payment type', render: (row) => titleCase(row.paymentType || '') },
              { key: 'value', label: 'Contract value', right: true, render: (row) => money(row.value, row.currency) },
              { key: 'received', label: 'Received', right: true, render: (row) => money(row.received, row.currency) },
              { key: 'outstanding', label: 'Remaining', right: true, render: (row) => <span className="whitespace-nowrap text-sm font-extrabold text-bad">{money(row.outstanding, row.currency)}</span> },
              { key: 'progress', label: 'Progress', render: (row) => <Progress value={row.paymentProgress} /> },
              { key: 'nextPaymentDue', label: 'Next due', render: (row) => <span className={row.status === 'overdue' ? 'whitespace-nowrap font-semibold text-bad' : 'whitespace-nowrap'}>{date(row.nextPaymentDue)}</span> },
              { key: 'pendingTransactions', label: 'Pending / failed transactions', render: (row) => <TransactionDetails row={row} /> },
              { key: 'status', label: 'Status', render: (row) => <StatusBadge value={row.status} /> },
            ]} />
        </div>

        <div className="grid gap-3 p-3 lg:hidden">
          {filteredRows.length ? filteredRows.map((row) => <MobileServiceCard key={row.id} row={row} />) : (
            <Empty title="No outstanding services match" hint="Try changing the status, currency, search or due-date filters." />
          )}
        </div>
      </Card>

      <div className="mt-4 flex flex-wrap items-start gap-2 text-xs text-muted">
        <Badge tone="muted">Read-only</Badge>
        <p>Pending and failed transaction records are shown for context only. They are never counted as received or added to the remaining balance. Refunds and contract values follow the existing finance calculation logic.</p>
      </div>
    </>
  );
}
