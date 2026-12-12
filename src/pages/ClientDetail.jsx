import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  Button, Card, ConfirmButton, Empty, ErrorBox, Field, FormModal, Input, PageHeader, Select, Spinner, StatusBadge, Table, Tabs, Textarea, useLoad, useToast,
} from '../components/ui';
import ClientForm, { empOptions, useEmployees } from '../components/ClientForm';
import { DatePicker } from '../components/DatePicker';
import { createRow, deleteRow, getRow, listAll, Query, T, updateRow } from '../lib/api';
import { CURRENCIES, contractValueOf, periodsOf, serviceFinancials, signed } from '../lib/finance';
import { date, fromInputDate, money, titleCase, toInputDate } from '../lib/format';
import { METHODS, PAYMENT_TYPES, PAY_KINDS, PAY_STATUS, SERVICE_STATUS, nn } from '../lib/forms';
import { isManager } from '../lib/roles';

export default function ClientDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { role, user } = useAuth();
  const owner = isManager(role); // owner + admin: full control of clients and money
  const employees = useEmployees();
  const [tab, setTab] = useState('overview');
  const [editing, setEditing] = useState(false);

  const { data, loading, error, reload } = useLoad(async () => {
    const client = await getRow(T.clients, id);
    if (!owner) return { client, services: [], payments: [], catalog: [] };
    const byClient = [Query.equal('clientId', id)];
    const [services, payments, catalog] = await Promise.all([
      listAll(T.clientServices, byClient), listAll(T.payments, byClient), listAll(T.services),
    ]);
    return { client, services, payments, catalog };
  }, [id, owner]);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const { client, services, payments, catalog } = data;
  const assignee = employees.find((e) => e.userId === client.assignedTo)?.name;

  const removeClient = async () => {
    if (services.length || payments.length) {
      throw new Error('This client has services or payments. To protect financial history it cannot be deleted. Set the status to Inactive instead.');
    }
    await deleteRow(T.clients, id);
    toast('Client deleted');
    nav('/clients');
  };

  const tabs = [['overview', 'Overview']];
  if (owner) tabs.push(['services', `Services (${services.length})`], ['payments', `Payments (${payments.length})`]);

  return (
    <>
      <Link to="/clients" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> All clients</Link>
      <PageHeader
        title={client.name}
        subtitle={`${client.clientCode}${client.company ? ` · ${client.company}` : ''}`}
        actions={<>
          <StatusBadge value={client.status} />
          {owner && <Button variant="ghost" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /> Edit</Button>}
          {owner && <ConfirmButton variant="ghost" message="Delete this client permanently?" onConfirm={async () => { try { await removeClient(); } catch (e) { toast(e.message, 'err'); } }}><Trash2 className="h-4 w-4" /></ConfirmButton>}
        </>}
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      <div className="mt-3">
        {tab === 'overview' && (
          <Card title="Client information">
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ['Email', client.email], ['Phone', client.phone], ['Country', client.country],
                ['Website', client.website && <a className="text-accent underline" href={client.website} target="_blank" rel="noreferrer noopener">{client.website}</a>],
                ['LinkedIn', client.linkedin && <a className="text-accent underline" href={client.linkedin} target="_blank" rel="noreferrer noopener">Open profile</a>],
                ['Acquisition source', client.source], ['Assigned to', assignee], ['Added', date(client.$createdAt)],
              ].map(([k, v]) => <div key={k}><dt className="text-xs font-semibold text-muted">{k}</dt><dd className="mt-0.5 text-sm">{v || '-'}</dd></div>)}
              <div className="sm:col-span-2 lg:col-span-3"><dt className="text-xs font-semibold text-muted">Notes</dt><dd className="mt-0.5 whitespace-pre-wrap text-sm">{client.notes || '-'}</dd></div>
            </dl>
          </Card>
        )}
        {tab === 'services' && <ServicesTab {...{ client, services, payments, catalog, employees, reload, user }} />}
        {tab === 'payments' && <PaymentsTab {...{ client, services, payments, reload, user }} />}
      </div>
      {owner && <ClientForm open={editing} onClose={() => setEditing(false)} initial={client} onSave={async (d) => { await updateRow(T.clients, id, d); toast('Client updated'); reload(); }} />}
    </>
  );
}

/* ---------------- Services ---------------- */
function ServicesTab({ client, services, payments, catalog, employees, reload, user }) {
  const toast = useToast();
  const [form, setForm] = useState(null); // null | {} | service
  const now = new Date();
  const save = async (v) => {
    const cat = catalog.find((c) => c.$id === v.serviceId);
    if (!cat) throw new Error('Choose a service.');
    const price = Number(v.price);
    if (!(price >= 0)) throw new Error('Enter a valid price.');
    const draft = {
      paymentType: v.paymentType, price, billingPeriods: v.billingPeriods ? parseInt(v.billingPeriods, 10) : null,
      startDate: fromInputDate(v.startDate), endDate: fromInputDate(v.endDate),
    };
    const data = nn({
      clientId: client.$id, serviceId: cat.$id, serviceName: cat.name, description: v.description,
      ...draft, currency: v.currency || 'USD', status: v.status || 'active',
      nextPaymentDue: fromInputDate(v.nextPaymentDue), assignedTo: v.assignedTo, notes: v.notes,
    });
    if (v.$id) await updateRow(T.clientServices, v.$id, data); else await createRow(T.clientServices, { ...data, createdBy: user.$id });
    toast('Service saved');
    reload();
  };
  return (
    <>
      <Card pad={false} title="Services purchased" actions={<Button onClick={() => setForm({})}><Plus className="h-4 w-4" /> Add service</Button>}>
        <Table rows={services}
          empty={<Empty title="No services yet" hint="A client can buy several services. Add each one separately with its own price and payment type." />}
          columns={[
            { key: 'serviceName', label: 'Service', render: (r) => <div><p className="font-semibold">{r.serviceName}</p><p className="text-xs text-muted">{titleCase(r.paymentType)} · {money(r.price, r.currency)}{r.paymentType === 'monthly_recurring' ? '/mo' : r.paymentType === 'quarterly' ? '/qtr' : ''}</p></div> },
            { key: 'status', label: 'Contract', render: (r) => <StatusBadge value={r.status} /> },
            { key: 'dates', label: 'Dates', render: (r) => <span className="text-xs">{date(r.startDate)}<br />{r.endDate ? `to ${date(r.endDate)}` : 'open-ended'}</span> },
            { key: 'value', label: 'Contract value', right: true, render: (r) => money(serviceFinancials(r, payments, now).value, r.currency) },
            { key: 'rec', label: 'Received', right: true, render: (r) => money(serviceFinancials(r, payments, now).received, r.currency) },
            { key: 'out', label: 'Outstanding', right: true, render: (r) => money(serviceFinancials(r, payments, now).outstanding, r.currency) },
            { key: 'pay', label: 'Payment', render: (r) => <StatusBadge value={serviceFinancials(r, payments, now).status} /> },
            { key: 'act', label: '', right: true, render: (r) => (
              <div className="flex justify-end gap-1">
                <button className="rounded p-1.5 text-muted hover:bg-sunken" aria-label="Edit service" onClick={() => setForm({ ...r, startDate: toInputDate(r.startDate), endDate: toInputDate(r.endDate), nextPaymentDue: toInputDate(r.nextPaymentDue) })}><Pencil className="h-4 w-4" /></button>
                <ConfirmButton variant="ghost" className="!px-1.5 !py-1.5" message="Delete this service? Its payments stay in the ledger." onConfirm={async () => {
                  if (payments.some((p) => p.clientServiceId === r.$id)) { toast('This service has payments. Set it to Cancelled instead of deleting.', 'err'); return; }
                  await deleteRow(T.clientServices, r.$id); toast('Service deleted'); reload();
                }}><Trash2 className="h-4 w-4" /></ConfirmButton>
              </div>) },
          ]} />
      </Card>
      <p className="mt-3 text-xs text-muted">Monthly and quarterly fees are NOT counted as one total payment: contract value = price × billing periods (set a number of periods or an end date; open-ended contracts accrue one period per month elapsed).</p>
      <FormModal open={!!form} onClose={() => setForm(null)} title={form?.$id ? 'Edit service' : 'Add service'} initial={form || {}} onSave={save} wide>
        {(v, set) => (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Service *"><Select required placeholder="Choose…" options={catalog.map((c) => [c.$id, c.name])} value={v.serviceId} onChange={(e) => set('serviceId', e.target.value)} /></Field>
            <Field label="Payment type *"><Select required options={PAYMENT_TYPES} value={v.paymentType || 'one_time'} onChange={(e) => set('paymentType', e.target.value)} /></Field>
            <Field label={`Price * (${v.paymentType === 'monthly_recurring' ? 'per month' : v.paymentType === 'quarterly' ? 'per quarter' : 'total'})`}><Input required type="number" min="0" step="0.01" value={v.price ?? ''} onChange={(e) => set('price', e.target.value)} /></Field>
            <Field label="Currency *" hint="All payments for this service use this currency."><Select options={CURRENCIES} value={v.currency || 'USD'} onChange={(e) => set('currency', e.target.value)} /></Field>
            <Field label="Contract status"><Select options={SERVICE_STATUS} value={v.status || 'active'} onChange={(e) => set('status', e.target.value)} /></Field>
            <Field label="Billing periods (optional)" hint="e.g. 6 for a 6-month contract. Leave empty for open-ended."><Input type="number" min="1" value={v.billingPeriods ?? ''} onChange={(e) => set('billingPeriods', e.target.value)} /></Field>
            <Field label="Contract start date"><DatePicker value={v.startDate || ''} onChange={(value) => set('startDate', value)} placeholder="Choose start date" /></Field>
            <Field label="Contract end date (optional)"><DatePicker value={v.endDate || ''} onChange={(value) => set('endDate', value)} placeholder="Choose end date" /></Field>
            <Field label="Next payment due"><DatePicker value={v.nextPaymentDue || ''} onChange={(value) => set('nextPaymentDue', value)} placeholder="Choose due date" /></Field>
            <Field label="Assigned team member"><Select placeholder="Unassigned" options={empOptions(employees)} value={v.assignedTo} onChange={(e) => set('assignedTo', e.target.value)} /></Field>
            <Field label="Service details" className="sm:col-span-2"><Textarea value={v.description || ''} onChange={(e) => set('description', e.target.value)} /></Field>
            <Field label="Notes" className="sm:col-span-2"><Textarea value={v.notes || ''} onChange={(e) => set('notes', e.target.value)} /></Field>
            {v.paymentType && v.price && (
              <p className="rounded-md bg-sunken p-3 text-sm sm:col-span-2">
                Contract value right now: <b>{money(contractValueOf({ paymentType: v.paymentType, price: Number(v.price), billingPeriods: v.billingPeriods ? Number(v.billingPeriods) : null, startDate: fromInputDate(v.startDate), endDate: fromInputDate(v.endDate) }, now), v.currency || 'USD')}</b>{' '}
                ({periodsOf({ paymentType: v.paymentType, billingPeriods: v.billingPeriods ? Number(v.billingPeriods) : null, startDate: fromInputDate(v.startDate), endDate: fromInputDate(v.endDate) }, now)} billing period(s))
              </p>
            )}
          </div>
        )}
      </FormModal>
    </>
  );
}

/* ---------------- Payments ---------------- */
export function PaymentForm({ open, onClose, initial, services, onSave }) {
  return (
    <FormModal open={open} onClose={onClose} title={initial?.$id ? 'Edit payment' : 'Record payment'} initial={initial || {}} wide
      onSave={(v) => {
        const svc = services.find((s) => s.$id === v.clientServiceId);
        if (!svc) throw new Error('Choose which service this payment is for.');
        const amount = Number(v.amount);
        if (!(amount > 0)) throw new Error('Amount must be greater than zero (refunds are entered as positive amounts with type Refund).');
        if (!v.paidAt) throw new Error('Choose the payment date.');
        return onSave(nn({
          clientId: svc.clientId, clientServiceId: svc.$id, amount, currency: svc.currency, paidAt: fromInputDate(v.paidAt),
          method: v.method || 'other', paymentType: v.paymentType || 'installment', status: v.status || 'received', reference: v.reference, notes: v.notes,
        }));
      }}>
      {(v, set) => {
        const svc = services.find((s) => s.$id === v.clientServiceId);
        return (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="For which service? *" className="sm:col-span-2"><Select required placeholder="Choose…" options={services.map((s) => [s.$id, `${s.serviceName} (${s.currency})`])} value={v.clientServiceId} onChange={(e) => set('clientServiceId', e.target.value)} /></Field>
            <Field label={`Amount * ${svc ? `(${svc.currency})` : ''}`}><Input required type="number" min="0.01" step="0.01" value={v.amount ?? ''} onChange={(e) => set('amount', e.target.value)} /></Field>
            <Field label="Payment date *"><DatePicker value={v.paidAt || ''} onChange={(value) => set('paidAt', value)} placeholder="Choose payment date" /></Field>
            <Field label="Payment type"><Select options={PAY_KINDS} value={v.paymentType || 'initial'} onChange={(e) => set('paymentType', e.target.value)} /></Field>
            <Field label="Status" hint="Only 'Received' counts as revenue."><Select options={PAY_STATUS} value={v.status || 'received'} onChange={(e) => set('status', e.target.value)} /></Field>
            <Field label="Payment method"><Select options={METHODS} value={v.method || 'paypal'} onChange={(e) => set('method', e.target.value)} /></Field>
            <Field label="Transaction reference"><Input value={v.reference || ''} onChange={(e) => set('reference', e.target.value)} /></Field>
            <Field label="Notes" className="sm:col-span-2"><Textarea value={v.notes || ''} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
        );
      }}
    </FormModal>
  );
}

function PaymentsTab({ client, services, payments, reload, user }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const svcName = (id) => services.find((s) => s.$id === id)?.serviceName || '-';
  const sorted = useMemo(() => [...payments].sort((a, b) => new Date(b.paidAt) - new Date(a.paidAt)), [payments]);
  return (
    <>
      <Card pad={false} title="Payment history" actions={<Button disabled={!services.length} onClick={() => setForm({ paymentType: 'initial', status: 'received' })}><Plus className="h-4 w-4" /> Record payment</Button>}>
        <Table rows={sorted} empty={<Empty title="No payments recorded" hint={services.length ? 'Record each payment separately. Never overwrite earlier ones.' : 'Add a service first, then record payments against it.'} />}
          columns={[
            { key: 'paidAt', label: 'Date', render: (r) => date(r.paidAt) },
            { key: 'svc', label: 'Service', render: (r) => svcName(r.clientServiceId) },
            { key: 'paymentType', label: 'Type', render: (r) => titleCase(r.paymentType) },
            { key: 'method', label: 'Method', render: (r) => titleCase(r.method) },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
            { key: 'amount', label: 'Amount', right: true, render: (r) => <span className={signed(r) < 0 ? 'text-bad' : ''}>{r.paymentType === 'refund' ? '-' : ''}{money(r.amount, r.currency)}</span> },
            { key: 'reference', label: 'Reference' },
            { key: 'act', label: '', right: true, render: (r) => (
              <div className="flex justify-end gap-1">
                <button className="rounded p-1.5 text-muted hover:bg-sunken" aria-label="Edit payment" onClick={() => setForm({ ...r, paidAt: toInputDate(r.paidAt) })}><Pencil className="h-4 w-4" /></button>
                <ConfirmButton variant="ghost" className="!px-1.5 !py-1.5" message="Delete this payment record? This changes revenue totals." onConfirm={async () => { await deleteRow(T.payments, r.$id); toast('Payment deleted'); reload(); }}><Trash2 className="h-4 w-4" /></ConfirmButton>
              </div>) },
          ]} />
      </Card>
      <PaymentForm open={!!form} onClose={() => setForm(null)} initial={form} services={services}
        onSave={async (d) => {
          if (form?.$id) await updateRow(T.payments, form.$id, d); else await createRow(T.payments, { ...d, createdBy: user.$id });
          toast('Payment saved'); reload();
        }} />
    </>
  );
}
