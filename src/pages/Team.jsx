import { useMemo, useState } from 'react';
import { KeyRound, Plus, Wand2 } from 'lucide-react';
import { Button, Card, ErrorBox, Field, FormModal, Input, PageHeader, Select, Spinner, StatusBadge, Table, useLoad, useToast } from '../components/ui';
import { callAdmin } from '../lib/api';
import { closingsRepo } from '../lib/closingsRepo';
import { byEmployee, currentMonthKey, summarize } from '../lib/closings';
import { rankEntries } from '../lib/ranks';
import RankTag from '../components/RankBadge';
import { Person } from '../components/Avatar';
import { loadEmployees, useAuth } from '../context/AuthContext';
import { Amounts } from './Performance';
import { date } from '../lib/format';

const ASSIGNABLE = [['admin', 'Admin (full control)'], ['sales', 'Sales Executive'], ['outreach', 'Outreach Executive'], ['developer', 'Web Developer']];
const OWNER_OPTION = ['owner', 'Owner (full control)'];

function generatePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%*-_';
  const bytes = crypto.getRandomValues(new Uint32Array(16));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export default function Team() {
  const { user, role } = useAuth();
  const iAmOwner = role === 'owner';
  const toast = useToast();
  const { data, loading, error, reload } = useLoad(async () => ({ employees: await loadEmployees(), closings: await closingsRepo.all() }));
  const [form, setForm] = useState(null);
  const [reset, setReset] = useState(null);
  const month = currentMonthKey();
  // Ranks come from this month's paid closings (same source as Performance). Rows are shown best rank first.
  const { rows, ranks } = useMemo(() => {
    if (!data) return { rows: [], ranks: new Map() };
    const entries = rankEntries(data.closings, month, data.employees);
    const ranks = new Map(entries.map((e) => [e.employeeId, e]));
    const rows = [...data.employees].sort((a, b) => {
      const ra = ranks.get(a.userId)?.rank ?? Infinity; const rb = ranks.get(b.userId)?.rank ?? Infinity;
      return ra - rb || (a.name || '').localeCompare(b.name || '');
    });
    return { rows, ranks };
  }, [data, month]);
  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;

  return (
    <>
      <PageHeader title="Team" subtitle="Ranked by paid closings this month: Spartan King, Warlord and Hoplite. Roles and permissions are managed with Edit and enforced by the server, not just by hiding buttons."
        actions={<Button onClick={() => setForm({ role: 'sales', password: generatePassword() })}><Plus className="h-4 w-4" /> Add employee</Button>} />
      <Card pad={false}>
        <Table rows={rows}
          columns={[
            { key: 'name', label: 'Name', render: (r) => <Person id={r.userId} name={r.name} sub={r.email} size="md" /> },
            { key: 'rank', label: 'Rank this month', render: (r) => {
              const e = ranks.get(r.userId);
              if (!e) return <span className="text-faint">Unranked</span>;
              return e.rank <= 3 ? <RankTag rank={e.rank} count={e.count} variant="full" /> : <span className="font-bold tabular-nums text-muted">#{e.rank}</span>;
            } },
            { key: 'month', label: 'This month', right: true, render: (r) => ranks.get(r.userId)?.count || 0 },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
            { key: 'closings', label: 'All-time closings', right: true, render: (r) => summarize(byEmployee(data.closings, r.userId)).count },
            { key: 'received', label: 'Total received', right: true, render: (r) => <span className="font-semibold text-good"><Amounts amounts={summarize(byEmployee(data.closings, r.userId)).amounts} /></span> },
            { key: 'joined', label: 'Joined', render: (r) => date(r.joinedAt || r.$createdAt) },
            { key: 'act', label: '', right: true, render: (r) => r.userId === user.$id || (r.role === 'owner' && !iAmOwner) ? null : (
              <div className="flex justify-end gap-1">
                <Button variant="ghost" onClick={() => setForm({ ...r, edit: true })}>Edit</Button>
                <Button variant="ghost" onClick={() => setReset({ userId: r.userId, name: r.name, password: generatePassword() })}><KeyRound className="h-4 w-4" /></Button>
              </div>) },
          ]} />
      </Card>

      <FormModal open={!!form} onClose={() => setForm(null)} title={form?.edit ? `Edit ${form.name}` : 'Add employee'} initial={form || {}} wide
        onSave={async (v) => {
          if (form.edit) await callAdmin('updateEmployee', { userId: v.userId, name: v.name, role: v.role, status: v.status, phone: v.phone });
          else await callAdmin('createEmployee', { name: v.name, email: v.email, password: v.password, role: v.role, phone: v.phone });
          toast(form.edit ? 'Employee updated' : 'Employee account created. Share the password with them securely.');
          reload();
        }}>
        {(v, set) => (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name *"><Input required value={v.name || ''} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label="Email *"><Input required type="email" disabled={form?.edit} value={v.email || ''} onChange={(e) => set('email', e.target.value)} /></Field>
            <Field label="Role *"><Select options={iAmOwner ? [OWNER_OPTION, ...ASSIGNABLE] : ASSIGNABLE} value={v.role} onChange={(e) => set('role', e.target.value)} /></Field>
            <Field label="Phone"><Input value={v.phone || ''} onChange={(e) => set('phone', e.target.value)} /></Field>
            {form?.edit && <Field label="Account status"><Select options={[['active', 'Active'], ['inactive', 'Inactive (cannot sign in)']]} value={v.status || 'active'} onChange={(e) => set('status', e.target.value)} /></Field>}
            {!form?.edit && (
              <Field label="Temporary password *" hint="At least 10 characters. Tell them to change it after the first sign-in." className="sm:col-span-2">
                <div className="flex gap-2">
                  <Input required minLength={10} value={v.password || ''} onChange={(e) => set('password', e.target.value)} />
                  <Button type="button" variant="ghost" onClick={() => set('password', generatePassword())}><Wand2 className="h-4 w-4" /> Generate</Button>
                </div>
              </Field>
            )}
          </div>
        )}
      </FormModal>

      <FormModal open={!!reset} onClose={() => setReset(null)} title={`Reset password for ${reset?.name}`} initial={reset || {}} saveLabel="Reset password"
        onSave={async (v) => { await callAdmin('resetPassword', { userId: v.userId, password: v.password }); toast('Password reset. Share it with them securely.'); }}>
        {(v, set) => (
          <Field label="New temporary password" hint="At least 10 characters.">
            <div className="flex gap-2"><Input required minLength={10} value={v.password || ''} onChange={(e) => set('password', e.target.value)} />
              <Button type="button" variant="ghost" onClick={() => set('password', generatePassword())}><Wand2 className="h-4 w-4" /></Button></div>
          </Field>
        )}
      </FormModal>
    </>
  );
}
