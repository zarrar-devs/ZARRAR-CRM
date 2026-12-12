import { useMemo, useState } from 'react';
import { Check, MessageCircle, Search, Users, X } from 'lucide-react';
import Avatar from '../Avatar';
import { Button, Field, Input, Modal } from '../ui';

export default function NewConversationModal({ open, onClose, employees = [], currentProfileId, onDirect, onGroup }) {
  const [mode, setMode] = useState('direct');
  const [term, setTerm] = useState('');
  const [groupName, setGroupName] = useState('');
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const results = useMemo(() => employees.filter((person) => person.id !== currentProfileId)
    .filter((person) => `${person.display_name} ${person.role || ''} ${person.email || ''}`.toLowerCase().includes(term.trim().toLowerCase())), [employees, currentProfileId, term]);

  const close = () => {
    if (busy) return;
    setTerm(''); setSelected([]); setGroupName(''); setError(''); setMode('direct'); onClose();
  };
  const finish = () => {
    setTerm(''); setSelected([]); setGroupName(''); setError(''); setMode('direct'); onClose();
  };
  const togglePerson = (id) => setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  const startDirect = async (person) => {
    setBusy(true); setError('');
    try { await onDirect(person); finish(); }
    catch (e) { setError(e.message || 'Could not open this conversation.'); }
    finally { setBusy(false); }
  };
  const createGroup = async () => {
    if (!groupName.trim()) { setError('Enter a group name.'); return; }
    if (!selected.length) { setError('Choose at least one employee.'); return; }
    setBusy(true); setError('');
    try { await onGroup(groupName.trim(), selected); finish(); }
    catch (e) { setError(e.message || 'Could not create the group.'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="New conversation" onClose={close} wide>
      <div className="space-y-4">
        <div className="flex gap-2 rounded-xl bg-sunken p-1">
          <button type="button" className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${mode === 'direct' ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`} onClick={() => { setMode('direct'); setError(''); }}><MessageCircle className="h-4 w-4"/> Direct message</button>
          <button type="button" className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${mode === 'group' ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`} onClick={() => { setMode('group'); setError(''); }}><Users className="h-4 w-4"/> Group chat</button>
        </div>
        {mode === 'group' && <Field label="Group name"><Input autoFocus maxLength={80} placeholder="e.g. Sales Team" value={groupName} onChange={(e) => setGroupName(e.target.value)}/></Field>}
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted"/><Input className="pl-9" placeholder="Search active employees…" value={term} onChange={(e) => setTerm(e.target.value)}/></div>
        {mode === 'group' && selected.length > 0 && <p className="text-xs text-muted">{selected.length} employee{selected.length === 1 ? '' : 's'} selected</p>}
        <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-line divide-y divide-line">
          {results.map((person) => {
            const checked = selected.includes(person.id);
            return <button key={person.id} type="button" disabled={busy} onClick={() => mode === 'direct' ? startDirect(person) : togglePerson(person.id)} className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-sunken disabled:opacity-50">
              <Avatar id={person.appwrite_user_id || person.id} size="md"/>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{person.display_name}</span><span className="block truncate text-xs text-muted">{person.role || 'Employee'}</span></span>
              {mode === 'group' && <span className={`grid h-5 w-5 place-items-center rounded-md border ${checked ? 'border-accent bg-accent text-white' : 'border-line text-transparent'}`}><Check className="h-3.5 w-3.5"/></span>}
              {mode === 'direct' && <MessageCircle className="h-4 w-4 text-muted"/>}
            </button>;
          })}
          {results.length === 0 && <p className="p-6 text-center text-sm text-muted">No active employees found.</p>}
        </div>
        {error && <p className="rounded-lg border border-bad/30 bg-bad/10 p-2.5 text-xs text-bad" role="alert">{error}</p>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={close} disabled={busy}><X className="h-4 w-4"/> Cancel</Button>{mode === 'group' && <Button onClick={createGroup} loading={busy}><Users className="h-4 w-4"/> Create group</Button>}</div>
      </div>
    </Modal>
  );
}
