import { useState } from 'react';
import { Database, Moon, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Button, Card, Field, Input, PageHeader, useToast } from '../components/ui';
import { account } from '../lib/appwrite';
import { listAll, T } from '../lib/api';
import { download, toCsv } from '../lib/format';
import { ROLES, isManager } from '../lib/roles';
import ChatNotificationSettings from '../components/chat/ChatNotificationSettings';

export default function Settings() {
  const { user, role, refresh } = useAuth();
  const { dark, toggle } = useTheme();
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [pw, setPw] = useState({ old: '', next: '', again: '' });
  const [busy, setBusy] = useState('');

  const run = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(''); }
  };

  const backup = async () => {
    const out = { exportedAt: new Date().toISOString(), exportedBy: user.email, tables: {} };
    for (const [key, id] of Object.entries(T)) out.tables[key] = (await listAll(id)).map(({ id: _i, ...r }) => r);
    download(`zarrar-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(out, null, 2));
    toast('Backup downloaded. Store it somewhere safe.');
  };
  const csv = async (key) => {
    const rows = await listAll(T[key]);
    download(`${key}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows), 'text/csv');
  };

  return (
    <>
      <PageHeader title="Settings" subtitle={`${user.email} · ${ROLES[role].label}`} />
      <div className="grid max-w-3xl gap-4">
        <Card title="Profile">
          <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); run('name', async () => { await account.updateName({ name: name.trim() }); await refresh(); toast('Name updated'); }); }}>
            <Field label="Display name" className="flex-1"><Input required value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Button type="submit" loading={busy === 'name'}>Save</Button>
          </form>
        </Card>
        <Card title="Change password">
          <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => {
            e.preventDefault();
            if (pw.next !== pw.again) { toast('The new passwords do not match.', 'err'); return; }
            run('pw', async () => { await account.updatePassword({ password: pw.next, oldPassword: pw.old }); setPw({ old: '', next: '', again: '' }); toast('Password changed'); });
          }}>
            <Field label="Current password"><Input required type="password" autoComplete="current-password" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} /></Field>
            <Field label="New password" hint="At least 8 characters"><Input required minLength={8} type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
            <Field label="Repeat new password"><Input required minLength={8} type="password" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} /></Field>
            <div className="sm:col-span-3"><Button type="submit" loading={busy === 'pw'}>Update password</Button></div>
          </form>
        </Card>
        <ChatNotificationSettings />
        <Card title="Appearance">
          <Button variant="ghost" onClick={toggle}>{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />} Switch to {dark ? 'light' : 'dark'} mode</Button>
        </Card>
        {isManager(role) && (
          <Card title="Backup & export">
            <p className="mb-4 text-sm text-muted">Download a full copy of every table (clients, services, payments, expenses, employees, paid closings and their correction history). Nothing in this CRM stores uploaded files.</p>
            <div className="flex flex-wrap gap-2">
              <Button loading={busy === 'backup'} onClick={() => run('backup', backup)}><Database className="h-4 w-4" /> Download full backup (JSON)</Button>
              {['clients', 'clientServices', 'payments', 'closings'].map((k) => <Button key={k} variant="ghost" onClick={() => run(k, () => csv(k))}>{k} CSV</Button>)}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
