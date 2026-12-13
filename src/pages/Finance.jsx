import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinancialData } from '../context/FinancialDataContext';
import { Button, Card, Empty, ErrorBox, Field, Modal, PageHeader, Select, Spinner, Stat, StatusBadge, Table, Tabs, useToast } from '../components/ui';
import { PaymentForm } from './ClientDetail';
import { DatePicker } from '../components/DatePicker';
import { createRow, T } from '../lib/api';
import { isRecurring, mrrAt, serviceFinancials, signed } from '../lib/finance';
import { date, download, money, titleCase, toCsv } from '../lib/format';
import { PAY_STATUS } from '../lib/forms';

export default function Finance() {
  const { user } = useAuth();
  const toast = useToast();
  const financialData = useFinancialData();
  const data = useMemo(() => financialData.data ? ({
    ...financialData.data,
    // Keep the ledger's previous newest-first ordering without another Appwrite query.
    payments: [...financialData.data.payments].sort((a, b) => new Date(b.paidAt) - new Date(a.paidAt)),
  }) : null, [financialData.data]);
  const { loading, error, refresh: reload } = financialData;
  const [tab, setTab] = useState('ledger');
  const [f, setF] = useState({ client: '', currency: '', status: '', from: '', to: '' });
  const [pick, setPick] = useState(null); // null | '' (choosing client) | clientId
  const now = financialData.asOf || new Date();

  const view = useMemo(() => {
    if (!data) return null;
    const cName = Object.fromEntries(data.clients.map((c) => [c.$id, c]));
    const sName = Object.fromEntries(data.services.map((s) => [s.$id, s]));
    const payments = data.payments.filter((p) =>
      (!f.client || p.clientId === f.client) && (!f.currency || p.currency === f.currency) && (!f.status || p.status === f.status)
      && (!f.from || new Date(p.paidAt) >= new Date(`${f.from}T00:00:00`)) && (!f.to || new Date(p.paidAt) <= new Date(`${f.to}T23:59:59`)));
    const totals = {};
    payments.forEach((p) => { totals[p.currency] = (totals[p.currency] || 0) + signed(p); });
    const open = data.services.map((s) => ({ s, fin: serviceFinancials(s, data.payments, now) }))
      .filter((x) => x.fin.outstanding > 0.005).sort((a, b) => (b.fin.status === 'overdue') - (a.fin.status === 'overdue'));
    const owed = {};
    open.forEach((x) => { owed[x.s.currency] = (owed[x.s.currency] || 0) + x.fin.outstanding; });
    const recurring = data.services.filter((s) => isRecurring(s.paymentType) && s.status === 'active');
    return { cName, sName, payments, totals, open, owed, recurring, mrr: mrrAt(data.services, now, now), currencies: [...new Set(data.payments.map((p) => p.currency))] };
  }, [data, f, now]);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <>
      <PageHeader title="Finance" subtitle="The payment ledger is the single source of truth for revenue. Currencies are never combined."
        actions={<>
          <Button variant="ghost" onClick={() => download(`payments-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(view.payments.map((p) => ({ date: p.paidAt, client: view.cName[p.clientId]?.name, service: view.sName[p.clientServiceId]?.serviceName, type: p.paymentType, method: p.method, status: p.status, amount: p.amount, currency: p.currency, reference: p.reference }))), 'text/csv')}><Download className="h-4 w-4" /> Export CSV</Button>
          <Button onClick={() => setPick('')}><Plus className="h-4 w-4" /> Record payment</Button>
        </>} />

      <div className="mb-3 grid grid-cols-2 gap-3 empty:hidden lg:grid-cols-4">
        {Object.entries(view.totals).map(([c, v]) => <Stat key={c} label={`Net received (${c}, filtered)`} value={money(v, c)} tone="good" />)}
        {Object.entries(view.owed).map(([c, v]) => <Stat key={c} label={`Outstanding (${c})`} value={money(v, c)} tone="bad" />)}
        {Object.entries(view.mrr).map(([c, v]) => <Stat key={c} label={`MRR (${c})`} value={money(v, c)} />)}
      </div>
      {!Object.keys(view.totals).length && !Object.keys(view.owed).length && Object.keys(view.mrr).length === 0 && (
        <div className="card mb-4 px-4 py-3 text-[13px] text-muted">No financial records match yet. Totals appear here once payments or services are recorded; currencies are never combined.</div>
      )}

      <Tabs value={tab} onChange={setTab} tabs={[['ledger', `Payment ledger (${view.payments.length})`], ['outstanding', `Outstanding (${view.open.length})`], ['recurring', `Recurring (${view.recurring.length})`]]} />
      <div className="mt-3">
        {tab === 'ledger' && (
          <Card pad={false}>
            <div className="grid gap-2 border-b border-line p-3 sm:grid-cols-5">
              <Select placeholder="All clients" options={data.clients.map((c) => [c.$id, c.name])} value={f.client} onChange={set('client')} aria-label="Client" />
              <Select placeholder="All currencies" options={view.currencies} value={f.currency} onChange={set('currency')} aria-label="Currency" />
              <Select placeholder="All statuses" options={PAY_STATUS} value={f.status} onChange={set('status')} aria-label="Status" />
              <DatePicker value={f.from} onChange={(value) => setF((current) => ({ ...current, from: value }))} ariaLabel="From date" placeholder="From date" className="min-w-0" />
              <DatePicker value={f.to} onChange={(value) => setF((current) => ({ ...current, to: value }))} ariaLabel="To date" placeholder="To date" className="min-w-0" />
            </div>
            <Table rows={view.payments} empty={<Empty title="No payments found" hint="Record the first payment with the button above." />}
              columns={[
                { key: 'paidAt', label: 'Date', render: (r) => date(r.paidAt) },
                { key: 'cl', label: 'Client', render: (r) => <Link className="font-semibold text-accent" to={`/clients/${r.clientId}`}>{view.cName[r.clientId]?.name || '-'}</Link> },
                { key: 'sv', label: 'Service', render: (r) => view.sName[r.clientServiceId]?.serviceName || '-' },
                { key: 'paymentType', label: 'Type', render: (r) => titleCase(r.paymentType) },
                { key: 'method', label: 'Method', render: (r) => titleCase(r.method) },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
                { key: 'amount', label: 'Amount', right: true, render: (r) => <span className={signed(r) < 0 ? 'text-bad' : ''}>{r.paymentType === 'refund' ? '-' : ''}{money(r.amount, r.currency)}</span> },
              ]} />
          </Card>
        )}
        {tab === 'outstanding' && (
          <Card pad={false}>
            <Table rows={view.open.map((x) => ({ ...x.s, ...x.fin, id: x.s.$id }))} empty={<Empty title="Nothing outstanding" hint="Every contract is fully paid." />}
              columns={[
                { key: 'cl', label: 'Client', render: (r) => <Link className="font-semibold text-accent" to={`/clients/${r.clientId}`}>{view.cName[r.clientId]?.name || '-'}</Link> },
                { key: 'serviceName', label: 'Service' },
                { key: 'due', label: 'Next due', render: (r) => date(r.nextPaymentDue) },
                { key: 'value', label: 'Contract value', right: true, render: (r) => money(r.value, r.currency) },
                { key: 'received', label: 'Received', right: true, render: (r) => money(r.received, r.currency) },
                { key: 'outstanding', label: 'Outstanding', right: true, render: (r) => <b>{money(r.outstanding, r.currency)}</b> },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
              ]} />
          </Card>
        )}
        {tab === 'recurring' && (
          <Card pad={false}>
            <Table rows={view.recurring.map((s) => ({ ...s, id: s.$id }))} empty={<Empty title="No active recurring services" />}
              columns={[
                { key: 'cl', label: 'Client', render: (r) => <Link className="font-semibold text-accent" to={`/clients/${r.clientId}`}>{view.cName[r.clientId]?.name || '-'}</Link> },
                { key: 'serviceName', label: 'Service' },
                { key: 'paymentType', label: 'Billing', render: (r) => titleCase(r.paymentType) },
                { key: 'start', label: 'Starts', render: (r) => date(r.startDate) },
                { key: 'price', label: 'Fee', right: true, render: (r) => money(r.price, r.currency) },
                { key: 'mrr', label: 'MRR contribution', right: true, render: (r) => (r.startDate && new Date(r.startDate) > now ? <span className="text-muted">starts {date(r.startDate)}</span> : money(r.paymentType === 'quarterly' ? r.price / 3 : r.price, r.currency)) },
              ]} />
          </Card>
        )}
      </div>

      <Modal open={pick === ''} onClose={() => setPick(null)} title="Record payment: choose client">
        <Field label="Client"><Select placeholder="Choose…" options={data.clients.map((c) => [c.$id, `${c.name} (${c.clientCode})`])} value="" onChange={(e) => setPick(e.target.value)} /></Field>
      </Modal>
      <PaymentForm open={!!pick} onClose={() => setPick(null)} initial={{ paymentType: 'initial', status: 'received' }} services={data.services.filter((s) => s.clientId === pick)}
        onSave={async (d) => { await createRow(T.payments, { ...d, createdBy: user.$id }); toast('Payment recorded'); reload(); }} />
    </>
  );
}
