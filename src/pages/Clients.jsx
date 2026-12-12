import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button, Card, ErrorBox, Input, PageHeader, Select, Spinner, StatusBadge, Table, useLoad, useToast } from '../components/ui';
import ClientForm from '../components/ClientForm';
import { createWithCode, listAll, T } from '../lib/api';
import { serviceFinancials, signed } from '../lib/finance';
import { money } from '../lib/format';
import { CLIENT_STATUS } from '../lib/forms';
import { isManager } from '../lib/roles';

export default function Clients() {
  const { role, user } = useAuth();
  const owner = isManager(role); // owner + admin
  const nav = useNavigate();
  const toast = useToast();
  const { data, loading, error, reload } = useLoad(async () => ({
    clients: await listAll(T.clients),
    services: owner ? await listAll(T.clientServices) : [],
    payments: owner ? await listAll(T.payments) : [],
  }));
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [adding, setAdding] = useState(false);

  const rows = useMemo(() => {
    if (!data) return [];
    const now = new Date();
    return data.clients
      .filter((c) => (!status || c.status === status) && (!q || [c.name, c.company, c.email, c.clientCode].some((x) => (x || '').toLowerCase().includes(q.toLowerCase()))))
      .map((c) => {
        const money_ = {};
        data.services.filter((s) => s.clientId === c.$id).forEach((s) => {
          const f = serviceFinancials(s, data.payments, now);
          (money_[s.currency] ??= { received: 0, outstanding: 0 }).outstanding += f.outstanding;
        });
        data.payments.filter((p) => p.clientId === c.$id).forEach((p) => { (money_[p.currency] ??= { received: 0, outstanding: 0 }).received += signed(p); });
        return { ...c, money_ };
      })
      .sort((a, b) => b.$createdAt.localeCompare(a.$createdAt));
  }, [data, q, status]);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;

  const cols = [
    { key: 'clientCode', label: 'ID' },
    { key: 'name', label: 'Client', render: (r) => <div><p className="font-semibold">{r.name}</p><p className="text-xs text-muted">{r.company || r.email || ''}</p></div> },
    { key: 'country', label: 'Country' },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
  ];
  if (owner) {
    cols.push(
      { key: 'rec', label: 'Received', right: true, render: (r) => Object.entries(r.money_).map(([c, v]) => <div key={c}>{money(v.received, c)}</div>) },
      { key: 'out', label: 'Outstanding', right: true, render: (r) => Object.entries(r.money_).map(([c, v]) => <div key={c} className={v.outstanding > 0 ? 'text-warn font-semibold' : ''}>{money(v.outstanding, c)}</div>) },
    );
  }

  return (
    <>
      <PageHeader
        title="Clients"
        subtitle={owner ? 'All clients with their real payment position.' : 'View and search existing clients. Only an owner or admin can edit them.'}
        actions={owner && <Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add client</Button>}
      />
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="min-w-[220px] flex-1"><Input placeholder="Filter by name, company, email or ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter clients" /></div>
          <div className="w-44"><Select placeholder="All statuses" options={CLIENT_STATUS} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" /></div>
          <p className="ml-auto text-xs tabular-nums text-muted" aria-live="polite">{rows.length === data.clients.length ? `${rows.length} client${rows.length === 1 ? '' : 's'}` : `${rows.length} of ${data.clients.length} clients`}{(q || status) && <button type="button" className="ml-2 font-semibold text-accent hover:underline" onClick={() => { setQ(''); setStatus(''); }}>Clear</button>}</p>
        </div>
        <Table rows={rows} columns={cols} onRowClick={(r) => nav(`/clients/${r.id}`)}
          empty={<p className="px-4 py-8 text-center text-[13px] text-muted">{data.clients.length ? 'No clients match this filter.' : owner ? 'No clients yet. Click "Add client" to create the first one.' : 'No clients have been added yet.'}</p>} />
      </Card>
      {owner && (
        <ClientForm open={adding} onClose={() => setAdding(false)}
          onSave={async (d) => {
            const row = await createWithCode(T.clients, 'clientCode', 'CL', { ...d, createdBy: user.$id });
            toast(`Client ${row.clientCode} created`);
            nav(`/clients/${row.id}`);
          }} />
      )}
    </>
  );
}
