import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, History, Pencil, Plus, RotateCcw, Ban } from 'lucide-react';
import { useAuth, loadEmployees } from '../context/AuthContext';
import { Badge, Button, Card, Empty, ErrorBox, Field, FormModal, Input, Modal, PageHeader, Select, Spinner, Table, Textarea, useLoad, useToast } from '../components/ui';
import { Person } from '../components/Avatar';
import { DatePicker } from '../components/DatePicker';
import { useAnnouncements } from '../components/Announcements';
import { listAll, T } from '../lib/api';
import { closingsRepo } from '../lib/closingsRepo';
import {
  CLOSING_CURRENCIES, availableMonths, closedDate, closedDay, counted, currenciesOf, currentMonthKey, dealValueOf, monthLong,
  monthOf, outstandingOf, sumByCurrency, todayYmd,
} from '../lib/closings';
import { date, money } from '../lib/format';
import { CLOSER_ROLES, canClose, isManager } from '../lib/roles';

const FIELD_LABELS = {
  employeeId: 'Closed by', clientName: 'Client', company: 'Company', serviceId: 'Service', amountReceived: 'Amount received', currency: 'Currency',
  closedAt: 'Payment date', dealValue: 'Total deal value', note: 'Note', onBehalfOf: 'Recorded on behalf of',
};

const newKey = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');

export default function Closings() {
  const { user, role } = useAuth();
  const manager = isManager(role);
  const toast = useToast();
  const { reload: reloadFeed } = useAnnouncements();
  const { data, loading, error, reload } = useLoad(async () => {
    const [closings, priv, catalog, employees] = await Promise.all([closingsRepo.all(), closingsRepo.privateMap(), listAll(T.services), loadEmployees()]);
    return { closings, priv, catalog, employees };
  });
  const [month, setMonth] = useState(currentMonthKey());
  const [who, setWho] = useState('');
  const [q, setQ] = useState('');
  const [show, setShow] = useState('counted');
  const [limit, setLimit] = useState(100);
  const [form, setForm] = useState(null);     // new submission
  const [edit, setEdit] = useState(null);     // correction (manager)
  const [flag, setFlag] = useState(null);     // { closing, voiding } (manager)
  const [history, setHistory] = useState(null);

  const nameOf = useMemo(() => Object.fromEntries((data?.employees || []).map((e) => [e.userId, e.name])), [data]);
  const serviceName = useMemo(() => Object.fromEntries((data?.catalog || []).map((s) => [s.$id, s.name])), [data]);

  const rows = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.closings.filter((c) =>
      (month === 'all' || monthOf(c.closedAt) === month) && (!who || c.employeeId === who)
      && (show === 'all' || (show === 'voided' ? !!c.voidedAt : !c.voidedAt))
      && (!needle || [c.clientName, c.company, nameOf[c.employeeId]].some((x) => (x || '').toLowerCase().includes(needle))));
  }, [data, month, who, q, show, nameOf]);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;

  const months = availableMonths(data.closings);
  const totals = sumByCurrency(rows);
  const countedRows = counted(rows);
  const afterChange = () => { reload(); reloadFeed(); };
  const canSee = (c) => manager || c.employeeId === user.$id; // private deal value / note visibility mirrors the database rules
  const myCurrency = currenciesOf(data.closings.filter((c) => c.employeeId === user.$id))[0] || currenciesOf(data.closings)[0] || 'USD';

  /* ---------- submit a new paid closing ---------- */
  const submit = async (v) => {
    if (!v.closedAt) throw new Error('Choose the payment date.');
    const payload = {
      key: v.key, clientName: v.clientName, company: v.company, serviceId: v.serviceId || null, amountReceived: v.amountReceived,
      currency: v.currency, closedAt: v.closedAt, dealValue: v.dealValue === '' ? null : v.dealValue, note: v.note,
      ...(manager && v.employeeId && v.employeeId !== user.$id ? { employeeId: v.employeeId } : {}),
    };
    if (!v.confirmed) throw new Error('Please confirm that the payment has been received.');
    let res;
    try {
      res = await closingsRepo.submit(payload);
    } catch (e) {
      if (e.code !== 'possible_duplicate') throw e;
      if (!window.confirm(`${e.message}\n\nThis is only right if it is a SEPARATE payment. Record it anyway?`)) throw new Error('Not recorded: it looks like a duplicate.');
      res = await closingsRepo.submit({ ...payload, force: true });
    }
    toast(res.duplicate ? 'This closing was already recorded: nothing was added twice.' : 'Paid closing recorded. Your team can see it now. 🎉');
    afterChange();
  };

  /* ---------- manager corrections ---------- */
  const correct = async (v) => {
    if (!v.closedAt) throw new Error('Choose the payment date.');
    const c = edit.closing;
    const changes = {
      employeeId: v.employeeId, clientName: v.clientName, company: v.company, serviceId: v.serviceId || null, amountReceived: v.amountReceived,
      currency: v.currency, closedAt: v.closedAt, dealValue: v.dealValue === '' || v.dealValue == null ? null : v.dealValue, note: v.note,
    };
    const res = await closingsRepo.correct(c.id, v.reason, changes);
    toast(`Correction saved (${res.changed.map((k) => FIELD_LABELS[k] || k).join(', ')}). The audit trail has the previous values.`);
    afterChange();
  };

  const flagSave = async (v) => {
    const { closing, voiding } = flag;
    await (voiding ? closingsRepo.void : closingsRepo.restore)(closing.id, v.reason);
    toast(voiding ? 'Closing voided. It no longer counts, but it stays in the history.' : 'Closing restored and counted again.');
    afterChange();
  };

  const openHistory = async (c) => {
    setHistory({ closing: c, rows: null });
    try { setHistory({ closing: c, rows: await closingsRepo.audit(c.id) }); } catch (e) { setHistory({ closing: c, rows: [], error: e.message }); }
  };

  const columns = [
    { key: 'closedAt', label: 'Paid on', render: (r) => closedDate(r.closedAt) },
    { key: 'employee', label: 'Closed by', render: (r) => <Person id={r.employeeId} name={nameOf[r.employeeId]} /> },
    { key: 'client', label: 'Client', render: (r) => <div><p className="font-semibold">{r.clientName}</p><p className="text-xs text-muted">{r.company || ''}</p></div> },
    { key: 'service', label: 'Service', render: (r) => serviceName[r.serviceId] || <span className="text-muted">-</span> },
    { key: 'amount', label: 'Received', right: true, render: (r) => <span className={`font-bold ${r.voidedAt ? 'text-muted line-through' : 'text-good'}`}>{money(r.amountReceived, r.currency)}</span> },
    { key: 'deal', label: 'Deal value', right: true, render: (r) => {
      const p = canSee(r) ? data.priv[r.id] : null;
      if (!p?.dealValue) return <span className="text-muted">-</span>;
      return <div><p>{money(dealValueOf(r, p), r.currency)}</p><p className="text-xs text-warn">{money(outstandingOf(r, p), r.currency)} still due</p></div>;
    } },
    { key: 'note', label: 'Note', render: (r) => <span className="line-clamp-2 max-w-[14rem] text-xs text-muted">{canSee(r) ? data.priv[r.id]?.note || '' : ''}</span> },
    { key: 'status', label: '', render: (r) => (r.voidedAt ? <Badge tone="bad">Voided</Badge> : null) },
  ];
  if (manager) {
    columns.push({ key: 'act', label: '', right: true, render: (r) => (
      <div className="flex justify-end gap-1">
        {!r.voidedAt && <button className="rounded p-1.5 text-muted hover:bg-sunken" aria-label="Correct this closing" title="Correct" onClick={() => setEdit({ closing: r, initial: { employeeId: r.employeeId, clientName: r.clientName, company: r.company || '', serviceId: r.serviceId || '', amountReceived: r.amountReceived, currency: r.currency, closedAt: closedDay(r.closedAt), dealValue: data.priv[r.id]?.dealValue ?? '', note: data.priv[r.id]?.note || '' } })}><Pencil className="h-4 w-4" /></button>}
        <button className="rounded p-1.5 text-muted hover:bg-sunken" aria-label="Correction history" title="History" onClick={() => openHistory(r)}><History className="h-4 w-4" /></button>
        <button className={`rounded p-1.5 hover:bg-sunken ${r.voidedAt ? 'text-good' : 'text-bad'}`} aria-label={r.voidedAt ? 'Restore this closing' : 'Void this closing'} title={r.voidedAt ? 'Restore' : 'Void'} onClick={() => setFlag({ closing: r, voiding: !r.voidedAt })}>{r.voidedAt ? <RotateCcw className="h-4 w-4" /> : <Ban className="h-4 w-4" />}</button>
      </div>) });
  }

  const closerOptions = (data.employees || []).filter((e) => e.status === 'active' && CLOSER_ROLES.includes(e.role)).map((e) => [e.userId, e.name]);

  /** Shared fields for both the "new" and "correct" forms. */
  const fields = (v, set, { correcting = false } = {}) => (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Client name *"><Input required maxLength={120} value={v.clientName || ''} onChange={(e) => set('clientName', e.target.value)} /></Field>
      <Field label="Company (optional)"><Input maxLength={120} value={v.company || ''} onChange={(e) => set('company', e.target.value)} /></Field>
      <Field label="Service sold (optional)"><Select placeholder="Not specified" options={data.catalog.filter((s) => s.active !== false || s.$id === v.serviceId).map((s) => [s.$id, s.name])} value={v.serviceId} onChange={(e) => set('serviceId', e.target.value)} /></Field>
      <Field label="Payment date *" hint="The day the money was received. This decides the month it counts in."><DatePicker value={v.closedAt || ''} onChange={(value) => set('closedAt', value)} max={todayYmd()} placeholder="Choose payment date" clearable={false} /></Field>
      <Field label="Amount received *" hint="Only money that has actually arrived."><Input required type="number" min="0.01" step="0.01" value={v.amountReceived ?? ''} onChange={(e) => set('amountReceived', e.target.value)} /></Field>
      <Field label="Currency *"><Select options={CLOSING_CURRENCIES} value={v.currency || 'USD'} onChange={(e) => set('currency', e.target.value)} /></Field>
      <Field label="Total deal value (only if bigger)" hint="Fill in only for a partial payment. Leave empty when the client paid in full."><Input type="number" min="0.01" step="0.01" value={v.dealValue ?? ''} onChange={(e) => set('dealValue', e.target.value)} /></Field>
      {manager && <Field label="Closed by"><Select options={closerOptions} value={v.employeeId || user.$id} onChange={(e) => set('employeeId', e.target.value)} /></Field>}
      <Field label="Short note (optional)" className="sm:col-span-2"><Textarea maxLength={300} value={v.note || ''} onChange={(e) => set('note', e.target.value)} /></Field>
      {!correcting && (
        <label className="flex items-start gap-2.5 rounded-md bg-sunken p-3 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[rgb(var(--accent))]" checked={!!v.confirmed} onChange={(e) => set('confirmed', e.target.checked)} required />
          <span><b>I confirm the payment has been received.</b> <span className="text-muted">An invoice sent or a client who is interested does not count as a closing.</span></span>
        </label>
      )}
      {correcting && <Field label="Reason for this correction *" hint="Saved in the audit trail with the previous values." className="sm:col-span-2"><Input required minLength={3} maxLength={200} value={v.reason || ''} onChange={(e) => set('reason', e.target.value)} /></Field>}
    </div>
  );

  return (
    <>
      <PageHeader
        title="Paid Closings"
        subtitle="Record a client only after you have received their payment. Everyone on the team sees new closings."
        actions={canClose(role) && <Button onClick={() => setForm({ key: newKey(), closedAt: todayYmd(), currency: myCurrency, employeeId: user.$id })}><Plus className="h-4 w-4" /> Record paid closing</Button>}
      />

      <Card pad={false}>
        <div className="flex flex-wrap gap-3 border-b border-line p-4">
          <div className="min-w-[200px] flex-1"><Input placeholder="Search client, company or employee" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search closings" /></div>
          <div className="w-44"><Select options={[['all', 'All time'], ...months.map((k) => [k, monthLong(k)])]} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" /></div>
          <div className="w-48"><Select placeholder="All employees" options={closerOptions.length ? closerOptions : []} value={who} onChange={(e) => setWho(e.target.value)} aria-label="Employee" /></div>
          {manager && <div className="w-40"><Select options={[['counted', 'Counted'], ['voided', 'Voided'], ['all', 'Everything']]} value={show} onChange={(e) => setShow(e.target.value)} aria-label="Status" /></div>}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line bg-sunken/40 px-4 py-2.5 text-sm">
          <span><b className="tabular-nums">{countedRows.length}</b> <span className="text-muted">closing{countedRows.length === 1 ? '' : 's'}</span></span>
          {Object.entries(totals).map(([c, n]) => <span key={c} className="font-bold tabular-nums text-good">{money(n, c)} <span className="font-normal text-muted">received</span></span>)}
        </div>
        <Table rows={rows.slice(0, limit)} columns={columns}
          empty={<Empty title={data.closings.length ? 'No closings match these filters' : 'No paid closings yet'} hint={data.closings.length ? undefined : 'When you close a client and the payment arrives, record it here.'} />} />
        {rows.length > limit && <div className="border-t border-line p-3 text-center"><Button variant="ghost" onClick={() => setLimit((n) => n + 100)}>Show more ({rows.length - limit} left)</Button></div>}
      </Card>
      {!manager && <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><BadgeCheck className="h-3.5 w-3.5" /> Made a mistake? Ask an owner or admin to correct it. Corrections are kept in an audit trail. See your numbers on the <Link className="font-semibold text-accent" to="/performance">leaderboard</Link>.</p>}

      <FormModal open={!!form} onClose={() => setForm(null)} title="Record paid closing" saveLabel="Record closing" initial={form || {}} onSave={submit} wide>
        {(v, set) => fields(v, set)}
      </FormModal>

      <FormModal open={!!edit} onClose={() => setEdit(null)} title={`Correct closing: ${edit?.closing.clientName || ''}`} saveLabel="Save correction" initial={edit?.initial || {}} onSave={correct} wide>
        {(v, set) => fields(v, set, { correcting: true })}
      </FormModal>

      <FormModal open={!!flag} onClose={() => setFlag(null)} title={flag?.voiding ? `Void closing: ${flag?.closing.clientName}` : `Restore closing: ${flag?.closing.clientName}`}
        saveLabel={flag?.voiding ? 'Void closing' : 'Restore closing'} initial={{}} onSave={flagSave}>
        {(v, set) => (
          <div className="space-y-3">
            <p className="text-sm text-muted">{flag?.voiding ? 'A voided closing stops counting in leaderboards and totals, but the record and its history are kept. Use this for refunds, wrong entries or duplicates.' : 'This closing will count again in leaderboards and totals.'}</p>
            <Field label="Reason *"><Input required minLength={3} maxLength={200} value={v.reason || ''} onChange={(e) => set('reason', e.target.value)} /></Field>
          </div>
        )}
      </FormModal>

      <Modal open={!!history} onClose={() => setHistory(null)} title={`History: ${history?.closing.clientName || ''}`} wide>
        {!history?.rows ? <Spinner /> : history.error ? <ErrorBox error={{ message: history.error }} /> : (
          <ol className="space-y-3 text-sm">
            <li className="rounded-md bg-sunken p-3">
              <p className="font-semibold">Recorded {date(history.closing.createdAt)} by {nameOf[history.closing.employeeId] || 'the closer'}</p>
              <p className="text-xs text-muted">{money(history.closing.amountReceived, history.closing.currency)} paid on {closedDate(history.closing.closedAt)} (current values shown in the table).</p>
            </li>
            {history.rows.length === 0 && <li className="text-muted">No corrections, voids or restores yet.</li>}
            {history.rows.map((a) => {
              let ch = null; try { ch = a.changes ? JSON.parse(a.changes) : null; } catch { /* keep raw */ }
              return (
                <li key={a.$id} className="rounded-md border border-line p-3">
                  <p className="font-semibold capitalize">{a.action === 'edit' ? 'Corrected' : a.action === 'void' ? 'Voided' : a.action === 'restore' ? 'Restored' : 'Recorded on behalf'} <span className="font-normal text-muted">· {date(a.$createdAt)} · by {nameOf[a.actorId] || 'a manager'}</span></p>
                  {a.reason && <p className="mt-0.5 text-muted">“{a.reason}”</p>}
                  {ch && <ul className="mt-2 space-y-0.5 text-xs">{Object.entries(ch).map(([k, [from, to]]) => (
                    <li key={k}><b>{FIELD_LABELS[k] || k}:</b> <span className="text-muted line-through">{String(k === 'employeeId' || k === 'onBehalfOf' ? nameOf[from] || from : from ?? '-')}</span> → {String(k === 'employeeId' || k === 'onBehalfOf' ? nameOf[to] || to : to ?? '-')}</li>
                  ))}</ul>}
                </li>
              );
            })}
          </ol>
        )}
      </Modal>
    </>
  );
}
