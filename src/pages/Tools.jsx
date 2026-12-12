import { useEffect, useMemo, useRef, useState } from 'react';
import * as Icons from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast, PageHeader, Button, Field, Empty, Badge, Spinner } from '../components/ui';
import { usePersonalStore } from '../hooks/usePersonalStore';
import { DateTimePicker } from '../components/DatePicker';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  validatePersonalBackup, formatClock, formatZonedDate, timeZoneOffsetMinutes, offsetLabel,
  getBusinessHoursStatus, getBrowserTimeZone, getDayNightLabel, getSolarDayNightLabel, calculateOutreach,
  buildLocationSearchUrl, normalizeLocationSearchResults, readToolState, writeToolState,
} from '../lib/productivity';

const TOOL_GROUPS = [
  {
    id: 'personal',
    title: 'Personal workspace',
    description: 'Keep your everyday notes and reusable replies close at hand.',
    tools: [
      { id: 'notes', title: 'Quick Notes', description: 'Write notes, track small checklists and set reminders for yourself.', icon: 'StickyNote', keywords: 'notes reminder checklist personal' },
      { id: 'snippets', title: 'Personal Snippet Vault', description: 'Save and quickly copy your own replies, introductions and templates.', icon: 'Copy', keywords: 'snippets templates replies copy saved text' },
    ],
  },
  {
    id: 'outreach',
    title: 'Outreach tools',
    description: 'Coordinate international conversations and understand campaign performance.',
    tools: [
      { id: 'timezone', title: 'Global Time Zone Planner', description: 'Search any city and instantly see its local time, date and day or night.', icon: 'Globe', keywords: 'world clock timezone international city location day night' },
      { id: 'calculator', title: 'Outreach Calculator', description: 'Calculate reply, interested, not-interested and client conversion rates.', icon: 'Calculator', keywords: 'campaign reply rate interested not interested client conversion performance calculator' },
    ],
  },
];

const ALL_TOOLS = TOOL_GROUPS.flatMap((group) => group.tools.map((tool) => ({ ...tool, group: group.title })));
const EMPTY_SAVED_LOCATIONS = [];
const EMPTY_CALCULATOR_VALUES = {
  emailsSent: '', repliesReceived: '', interestedReplies: '', notInterestedReplies: '', clientsWon: '',
};
const EMPTY_CALCULATOR_STATE = { draft: EMPTY_CALCULATOR_VALUES, history: [] };

function makeId() {
  return globalThis.crypto?.randomUUID?.() || `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatDate(value, options = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, options).format(date);
}


function reminderStatus(value, now = new Date()) {
  if (!value) return 'none';
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return 'none';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  if (due.getTime() < now.getTime()) return 'overdue';
  if (dueDay === today) return 'today';
  return 'upcoming';
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(String(text ?? ''));
    return;
  }
  const area = document.createElement('textarea');
  area.value = String(text ?? '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) throw new Error('Clipboard access is not available in this browser.');
}

/** Employee-scoped local state for tools that need to survive navigation and refreshes. */
function useEmployeeToolState(userId, kind, fallback) {
  const [snapshot, setSnapshot] = useState({ owner: null, value: fallback, loading: true, error: '', readError: false });

  useEffect(() => {
    if (!userId) {
      setSnapshot({ owner: null, value: fallback, loading: false, error: '', readError: false });
      return;
    }
    const result = readToolState(userId, kind, fallback);
    setSnapshot({ owner: userId, value: result.data, loading: false, error: result.error || '', readError: Boolean(result.error) });
  }, [userId, kind, fallback]);

  const value = snapshot.owner === userId ? snapshot.value : fallback;
  const loading = Boolean(userId) && (snapshot.owner !== userId || snapshot.loading);
  const update = (nextValue, { keepOnError = true } = {}) => {
    if (!userId || snapshot.owner !== userId || snapshot.readError) return false;
    const next = typeof nextValue === 'function' ? nextValue(snapshot.value) : nextValue;
    const result = writeToolState(userId, kind, next);
    if (result.ok) {
      setSnapshot({ owner: userId, value: next, loading: false, error: '', readError: false });
      return true;
    }
    setSnapshot((current) => ({ ...current, value: keepOnError ? next : current.value, loading: false, error: result.error || 'Could not save this tool data.' }));
    return false;
  };

  return { value, update, loading, error: snapshot.owner === userId ? snapshot.error : '', readError: snapshot.owner === userId && snapshot.readError };
}

function exportJson(kind, items) {
  const blob = new Blob([JSON.stringify({ version: 1, kind, exportedAt: new Date().toISOString(), items }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `zarrar-${kind}-backup.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function PersonalDataBar({ kind, items, onImport, error, readError, savedAt }) {
  const fileRef = useRef(null);
  const [importing, setImporting] = useState(false);
  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      onImport(null, 'This backup is larger than 2 MB.');
      return;
    }
    try {
      const parsed = JSON.parse(await file.text());
      const checked = validatePersonalBackup(parsed, kind);
      if (!checked.ok) {
        onImport(null, checked.error);
        return;
      }
      if (!window.confirm(`Import ${checked.items.length} ${kind}? This replaces your saved ${kind} on this browser.`)) return;
      setImporting(true);
      onImport(checked.items, '');
    } catch {
      onImport(null, 'This JSON backup could not be read.');
    } finally {
      setImporting(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-sunken/50 px-3 py-2.5">
      <div className="mr-auto min-w-0 text-xs text-muted">
        <span className="font-semibold text-ink">Private to your account on this browser.</span>
        {savedAt && <span className="ml-2">Saved {new Date(savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}
        {error && <span className="ml-2 text-bad" role="alert">{error}</span>}
        {readError && <span className="ml-2 text-warn">Saved data needs attention before it can be edited.</span>}
      </div>
      <Button variant="ghost" disabled={Boolean(readError)} onClick={() => exportJson(kind, items)}><Icons.Download className="h-4 w-4" /> Export</Button>
      <Button variant="ghost" loading={importing} onClick={() => fileRef.current?.click()}><Icons.Upload className="h-4 w-4" /> Import</Button>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={handleFile} />
    </div>
  );
}

function ToolFrame({ tool, onBack, children }) {
  const Icon = Icons[tool?.icon] || Icons.Wrench;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" onClick={onBack}><Icons.ArrowLeft className="h-4 w-4" /> All tools</Button>
        <div className="h-7 w-px bg-line" />
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Icon className="h-5 w-5" /></div>
          <div className="min-w-0"><h1 className="text-xl font-extrabold tracking-tight">{tool.title}</h1><p className="text-sm text-muted">{tool.description}</p></div>
        </div>
      </div>
      {children}
    </div>
  );
}

function QuickNotes({ items, save, replace, status, notify, initialNoteId }) {
  const [selectedId, setSelectedId] = useState(initialNoteId || null);
  const [checkText, setCheckText] = useState('');
  const [search, setSearch] = useState('');
  const selected = items.find((note) => note.id === selectedId) || null;

  useEffect(() => {
    if (initialNoteId && items.some((note) => note.id === initialNoteId)) setSelectedId(initialNoteId);
  }, [initialNoteId, items]);

  useEffect(() => {
    if (selectedId && !items.some((note) => note.id === selectedId)) setSelectedId(items[0]?.id || null);
    else if (!selectedId && items.length) {
      const preferred = [...items].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))[0];
      setSelectedId(preferred.id);
    }
  }, [items, selectedId]);

  if (status.loading) return <Spinner label="Opening your notes" />;

  const sorted = [...items].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  const filtered = sorted.filter((note) => `${note.title} ${note.content}`.toLowerCase().includes(search.toLowerCase()));
  const update = (patch) => {
    if (!selected) return;
    const nextPatch = { ...patch };
    if (Object.prototype.hasOwnProperty.call(patch, 'reminderAt') && patch.reminderAt !== selected.reminderAt) {
      nextPatch.reminderSetAt = patch.reminderAt ? new Date().toISOString() : null;
    }
    save(items.map((note) => note.id === selected.id ? { ...note, ...nextPatch, updatedAt: new Date().toISOString() } : note));
  };
  const create = () => {
    const now = new Date().toISOString();
    const note = { id: makeId(), title: 'New note', content: '', checklist: [], pinned: false, reminderAt: null, reminderSetAt: null, createdAt: now, updatedAt: now };
    save([note, ...items]);
    setSelectedId(note.id);
  };
  const remove = () => {
    if (!selected || !window.confirm(`Delete “${selected.title || 'Untitled note'}”?`)) return;
    const next = items.filter((note) => note.id !== selected.id);
    save(next);
    setSelectedId(next[0]?.id || null);
    notify('Note deleted.');
  };
  const addChecklist = () => {
    if (!checkText.trim() || !selected) return;
    update({ checklist: [...(selected.checklist || []), { id: makeId(), text: checkText.trim(), done: false }] });
    setCheckText('');
  };
  const importNotes = (next, error) => {
    if (error) { notify(error, 'error'); return; }
    if (next) {
      const ok = replace(next);
      if (ok) { setSelectedId(next[0]?.id || null); notify('Notes restored from backup.'); }
      else notify('Could not save the imported notes. Your existing saved notes were kept.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <PersonalDataBar kind="notes" items={items} onImport={importNotes} error={status.error} readError={status.readError} savedAt={status.savedAt} />
      <div className="grid gap-4 xl:grid-cols-[minmax(280px,.82fr)_minmax(0,1.6fr)]">
        <section className="card overflow-hidden">
          <div className="border-b border-line p-4">
            <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="font-bold">Your notes</h2><p className="text-xs text-muted">{items.length} saved {items.length === 1 ? 'note' : 'notes'}</p></div><Button onClick={create} disabled={status.readError}><Icons.Plus className="h-4 w-4" /> New note</Button></div>
            <div className="relative"><Icons.Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" /><input className="input pl-9 pr-9" placeholder="Search your notes…" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search your notes" />{search && <button type="button" className="absolute right-2 top-2 rounded-md p-1 text-muted hover:bg-sunken hover:text-ink" onClick={() => setSearch('')} aria-label="Clear note search"><Icons.X className="h-3.5 w-3.5" /></button>}</div>
          </div>
          <div className="max-h-[620px] space-y-1 overflow-y-auto p-2">
            {filtered.length ? filtered.map((note) => {
              const reminder = reminderStatus(note.reminderAt);
              return (
                <button key={note.id} onClick={() => setSelectedId(note.id)} className={`w-full rounded-xl border p-3 text-left transition-colors ${selectedId === note.id ? 'border-accent/40 bg-accent/5' : 'border-transparent hover:border-line hover:bg-sunken/60'}`}>
                  <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-sm font-bold">{note.title || 'Untitled note'}</span>{note.pinned && <Icons.Pin className="h-3.5 w-3.5 shrink-0 text-accent" />}</div>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">{note.content || ((note.checklist || []).length ? `${note.checklist.length} checklist item(s)` : 'No text yet')}</p>
                  {note.reminderAt && <p className={`mt-2 flex items-center gap-1.5 text-[11px] font-semibold ${reminder === 'overdue' ? 'text-bad' : reminder === 'today' ? 'text-warn' : 'text-accent'}`}><Icons.Bell className="h-3 w-3" /> {reminder === 'overdue' ? 'Reminder overdue' : reminder === 'today' ? 'Reminder today' : formatDate(note.reminderAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>}
                </button>
              );
            }) : <Empty title={items.length ? 'No notes found' : 'Start with a note'} hint="Capture a task, idea or follow-up you do not want to forget." action={<Button onClick={create} disabled={status.readError}><Icons.Plus className="h-4 w-4" /> Create first note</Button>} />}
          </div>
        </section>

        <section className="card min-w-0 p-4 sm:p-4">
          {!selected ? <Empty title="Select a note" hint="Choose a note from the list or create a new one." action={<Button onClick={create} disabled={status.readError}><Icons.Plus className="h-4 w-4" /> New note</Button>} /> : <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2 text-xs text-muted"><Icons.Save className="h-3.5 w-3.5 text-good" /> Auto-saves as you type · Edited {formatDate(selected.updatedAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div><div className="flex items-center gap-1"><Button variant="ghost" onClick={() => update({ pinned: !selected.pinned })}>{selected.pinned ? <Icons.PinOff className="h-4 w-4" /> : <Icons.Pin className="h-4 w-4" />}{selected.pinned ? 'Unpin' : 'Pin'}</Button><Button variant="ghost" className="text-bad" onClick={remove}><Icons.Trash2 className="h-4 w-4" /> Delete</Button></div></div>
            <input className="w-full border-0 bg-transparent p-0 text-2xl font-extrabold tracking-tight text-ink outline-none placeholder:text-muted/60 focus:ring-0" value={selected.title} onChange={(event) => update({ title: event.target.value })} placeholder="Give this note a title" aria-label="Note title" />
            <textarea className="input min-h-[220px] resize-y border-0 bg-sunken/50 px-4 py-4 text-sm leading-7 focus:ring-0" value={selected.content} onChange={(event) => update({ content: event.target.value })} placeholder="Write anything you need to remember…" aria-label="Note content" />

            <div className="rounded-xl border border-accent/20 bg-accent/5 p-4">
              <div className="mb-3 flex items-center gap-2"><Icons.Bell className="h-4 w-4 text-accent" /><div><h3 className="text-sm font-bold">Remind me</h3><p className="text-xs text-muted">Popup appears at the exact time. If it is not marked done, it repeats every 15 minutes. The bell gets one notification.</p></div></div>
              <div className="flex flex-wrap items-end gap-2"><Field label="Reminder date & time" className="min-w-[220px] flex-1"><DateTimePicker value={selected.reminderAt || ''} onChange={(value) => update({ reminderAt: value })} /></Field>{selected.reminderAt && <Button variant="ghost" onClick={() => update({ reminderAt: null })}><Icons.BellOff className="h-4 w-4" /> Clear reminder</Button>}</div>
              {selected.reminderAt && <p className="mt-2 text-xs font-semibold text-accent">Reminder set for {formatDate(selected.reminderAt, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>}
            </div>

            <div className="border-t border-line pt-4">
              <div className="mb-3 flex items-center gap-2"><Icons.ListChecks className="h-4 w-4 text-accent" /><h3 className="text-sm font-bold">Checklist</h3><Badge>{(selected.checklist || []).filter((item) => item.done).length}/{(selected.checklist || []).length} done</Badge></div>
              <div className="flex flex-col gap-2 sm:flex-row"><input className="input" placeholder="Add a small task…" value={checkText} onChange={(event) => setCheckText(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && addChecklist()} /><Button onClick={addChecklist} disabled={!checkText.trim()}><Icons.Plus className="h-4 w-4" /> Add task</Button></div>
              <div className="mt-3 space-y-2">{(selected.checklist || []).map((item) => <div key={item.id} className="flex items-center gap-2 rounded-lg bg-sunken/60 px-3 py-2.5 text-sm"><input type="checkbox" checked={Boolean(item.done)} onChange={(event) => update({ checklist: selected.checklist.map((row) => row.id === item.id ? { ...row, done: event.target.checked } : row) })} /><span className={`flex-1 ${item.done ? 'text-muted line-through' : ''}`}>{item.text}</span><button type="button" className="rounded p-1 text-muted hover:text-bad" aria-label="Remove checklist item" onClick={() => update({ checklist: selected.checklist.filter((row) => row.id !== item.id) })}><Icons.X className="h-4 w-4" /></button></div>)}</div>
            </div>
          </div>}
        </section>
      </div>
    </div>
  );
}

function SnippetVault({ userId, notify }) {
  const { items, save, replace, status } = usePersonalStore(userId, 'snippets');
  const [selectedId, setSelectedId] = useState(null);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [search, setSearch] = useState('');
  const selected = items.find((snippet) => snippet.id === selectedId) || null;

  useEffect(() => {
    if (selectedId && !items.some((snippet) => snippet.id === selectedId)) setSelectedId(items[0]?.id || null);
    else if (!selectedId && items.length) setSelectedId([...items].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))[0].id);
  }, [items, selectedId]);

  if (status.loading) return <Spinner label="Opening your snippets" />;

  const categories = ['All', ...new Set(items.map((snippet) => snippet.category?.trim() || 'General').filter(Boolean))];
  const sorted = [...items].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  const filtered = sorted.filter((snippet) => {
    const matchesCategory = categoryFilter === 'All' || (snippet.category?.trim() || 'General') === categoryFilter;
    const haystack = `${snippet.title} ${snippet.category} ${snippet.content}`.toLowerCase();
    return matchesCategory && haystack.includes(search.toLowerCase());
  });
  const update = (patch) => selected && save(items.map((snippet) => snippet.id === selected.id ? { ...snippet, ...patch, updatedAt: new Date().toISOString() } : snippet));
  const create = () => {
    const now = new Date().toISOString();
    const snippet = { id: makeId(), title: 'New snippet', category: 'General', content: '', pinned: false, createdAt: now, updatedAt: now };
    save([snippet, ...items]);
    setSelectedId(snippet.id);
  };
  const remove = () => {
    if (!selected || !window.confirm(`Delete “${selected.title}”?`)) return;
    const next = items.filter((snippet) => snippet.id !== selected.id);
    save(next);
    setSelectedId(next[0]?.id || null);
    notify('Snippet deleted.');
  };
  const copy = async (content) => {
    try { await copyText(content); notify('Copied. Ready to paste.'); }
    catch (error) { notify(error.message, 'error'); }
  };
  const importSnippets = (next, error) => {
    if (error) { notify(error, 'error'); return; }
    if (next) {
      const ok = replace(next);
      if (ok) { setSelectedId(next[0]?.id || null); notify('Snippets restored from backup.'); }
      else notify('Could not save the import. Your existing snippets were kept.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-gradient-to-br from-accent/10 via-surface to-surface p-4 sm:p-4">
        <div className="flex flex-wrap items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-accent/15 text-accent"><Icons.Copy className="h-5 w-5" /></div><div className="mr-auto"><h2 className="font-extrabold">Your frequently used words, ready in one click.</h2><p className="mt-1 text-xs text-muted">Personal replies and templates. Official ZARRAR pitches stay in Material Library.</p></div><Button onClick={create} disabled={status.readError}><Icons.Plus className="h-4 w-4" /> New snippet</Button></div>
        <div className="mt-4 flex flex-wrap gap-3 text-xs"><span className="rounded-full bg-surface px-3 py-1.5 font-semibold">{items.length} saved snippets</span><span className="rounded-full bg-surface px-3 py-1.5 font-semibold">{items.filter((snippet) => snippet.pinned).length} pinned</span><span className="rounded-full bg-surface px-3 py-1.5 font-semibold">{categories.length - 1} categories</span></div>
      </div>

      <PersonalDataBar kind="snippets" items={items} onImport={importSnippets} error={status.error} readError={status.readError} savedAt={status.savedAt} />

      <div className="grid gap-4 xl:grid-cols-[minmax(300px,.9fr)_minmax(0,1.45fr)]">
        <section className="card overflow-hidden">
          <div className="border-b border-line p-4">
            <div className="relative"><Icons.Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" /><input className="input pl-9 pr-9" placeholder="Search your snippets…" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search your snippets" />{search && <button type="button" className="absolute right-2 top-2 rounded-md p-1 text-muted hover:bg-sunken hover:text-ink" onClick={() => setSearch('')} aria-label="Clear snippet search"><Icons.X className="h-3.5 w-3.5" /></button>}</div>
            <div className="mt-3 flex flex-wrap gap-1.5">{categories.map((category) => <button key={category} onClick={() => setCategoryFilter(category)} className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${categoryFilter === category ? 'bg-accent text-white dark:text-bg' : 'bg-sunken text-muted hover:text-ink'}`}>{category}</button>)}</div>
          </div>
          <div className="max-h-[620px] space-y-2 overflow-y-auto p-3">
            {filtered.length ? filtered.map((snippet) => <article key={snippet.id} className={`rounded-xl border p-3 transition-colors ${selectedId === snippet.id ? 'border-accent/40 bg-accent/5' : 'border-line hover:bg-sunken/50'}`}>
              <div className="flex items-start gap-2"><button className="min-w-0 flex-1 text-left" onClick={() => setSelectedId(snippet.id)}><div className="flex items-center gap-2"><span className="truncate text-sm font-bold">{snippet.title || 'Untitled snippet'}</span>{snippet.pinned && <Icons.Pin className="h-3.5 w-3.5 shrink-0 text-accent" />}</div><span className="mt-1 inline-flex rounded-full bg-sunken px-2 py-0.5 text-[10px] font-semibold text-muted">{snippet.category || 'General'}</span><p className="mt-2 line-clamp-2 whitespace-pre-wrap text-xs leading-5 text-muted">{snippet.content || 'No text added yet.'}</p></button><button className="rounded-lg border border-line p-2 text-muted hover:bg-sunken hover:text-accent" onClick={() => copy(snippet.content)} disabled={!snippet.content} aria-label={`Copy ${snippet.title}`} title="Copy snippet"><Icons.Copy className="h-4 w-4" /></button></div>
            </article>) : <Empty title={items.length ? 'No matching snippets' : 'Your vault is empty'} hint="Add a reply or short message that you copy regularly." action={<Button onClick={create} disabled={status.readError}><Icons.Plus className="h-4 w-4" /> Create snippet</Button>} />}
          </div>
        </section>

        <section className="card min-w-0 p-4 sm:p-4">
          {!selected ? <Empty title="Choose a snippet" hint="Your selected text will appear here. You can edit it and copy it without opening another app." action={<Button onClick={create} disabled={status.readError}><Icons.Plus className="h-4 w-4" /> Create your first snippet</Button>} /> : <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2"><div className="mr-auto"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Snippet editor</p><p className="mt-1 text-xs text-muted">Changes save automatically on this browser.</p></div><Button onClick={() => copy(selected.content)} disabled={!selected.content}><Icons.Copy className="h-4 w-4" /> Copy text</Button><Button variant="ghost" onClick={() => update({ pinned: !selected.pinned })}>{selected.pinned ? <Icons.PinOff className="h-4 w-4" /> : <Icons.Pin className="h-4 w-4" />}{selected.pinned ? 'Unpin' : 'Pin'}</Button><Button variant="ghost" className="text-bad" onClick={remove} aria-label="Delete snippet"><Icons.Trash2 className="h-4 w-4" /></Button></div>
            <Field label="Snippet name"><input className="input" value={selected.title} onChange={(event) => update({ title: event.target.value })} placeholder="e.g. First-touch introduction" /></Field>
            <Field label="Category" hint="Use a category such as Introductions, Replies, Follow-ups or Links."><input className="input" list="personal-snippet-categories" value={selected.category} onChange={(event) => update({ category: event.target.value })} placeholder="General" /><datalist id="personal-snippet-categories">{categories.filter((category) => category !== 'All').map((category) => <option key={category} value={category} />)}</datalist></Field>
            <Field label="Your text"><textarea className="input min-h-[280px] resize-y leading-7" value={selected.content} onChange={(event) => update({ content: event.target.value })} placeholder="Write or paste your reusable text here…" /></Field>
            <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-xs text-muted"><span>{selected.content.length.toLocaleString()} characters</span><span>Last edited {formatDate(selected.updatedAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div>
          </div>}
        </section>
      </div>
    </div>
  );
}

function TimeZonePlanner({ userId, notify }) {
  const browserTimezone = getBrowserTimeZone();
  const geoapifyApiKey = '69ac56ad97024bd79215cf08e7d58a91';
  const [now, setNow] = useState(() => new Date());
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const {
    value: savedLocations,
    update: updateSavedLocations,
    loading: locationsLoading,
    error: storageError,
    readError: storageReadError,
  } = useEmployeeToolState(userId, 'timezones', EMPTY_SAVED_LOCATIONS);

  const safeSavedLocations = (Array.isArray(savedLocations) ? savedLocations : []).filter((place) => {
    if (!place || typeof place.id !== 'string' || typeof place.city !== 'string' || typeof place.timezone !== 'string' || !place.timezone || place.local) return false;
    try { new Intl.DateTimeFormat('en', { timeZone: place.timezone }); return true; }
    catch { return false; }
  });
  const localLocation = useMemo(() => ({
    id: 'your-local-time', city: 'Your local time', area: 'This device', country: '', timezone: browserTimezone, local: true,
  }), [browserTimezone]);
  const locations = [localLocation, ...safeSavedLocations];

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const dayNightFor = (location) => Number.isFinite(location.latitude) && Number.isFinite(location.longitude)
    ? getSolarDayNightLabel(now, location.latitude, location.longitude)
    : getDayNightLabel(now, location.timezone);

  const formatDifference = (timezone) => {
    const difference = timeZoneOffsetMinutes(now, timezone) - timeZoneOffsetMinutes(now, browserTimezone);
    if (difference === 0) return 'Same as your local time';
    const absolute = Math.abs(difference);
    const amount = `${Math.floor(absolute / 60)}h${absolute % 60 ? ` ${absolute % 60}m` : ''}`;
    return `${amount} ${difference > 0 ? 'ahead of' : 'behind'} your local time`;
  };

  const searchLocation = async (event) => {
    event?.preventDefault?.();
    const term = query.trim();
    if (term.length < 2) {
      setSearchError('Enter at least 2 characters. Try a city, town or a city with its state/country.');
      setResults([]);
      return;
    }
    setSearching(true);
    setSearchError('');
    setResults([]);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(buildLocationSearchUrl(term, geoapifyApiKey), { signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Location search is temporarily unavailable (HTTP ${response.status}).`);
      const data = await response.json();
      const matches = normalizeLocationSearchResults(data);
      setResults(matches);
      if (!matches.length) setSearchError(`No location with a usable time zone was found for “${term}”. Try adding a state or country.`);
    } catch (error) {
      setSearchError(error.name === 'AbortError' ? 'Location search timed out. Please try again.' : (error.message || 'Could not search for that location. Check your internet connection.'));
    } finally {
      window.clearTimeout(timeout);
      setSearching(false);
    }
  };

  const addLocation = (place) => {
    if (safeSavedLocations.some((item) => item.id === place.id || (item.city.toLowerCase() === place.city.toLowerCase() && item.timezone === place.timezone))) return;
    const saved = updateSavedLocations((current) => [...(Array.isArray(current) ? current : []), { ...place, local: false }], { keepOnError: false });
    if (saved) {
      setResults((current) => current.filter((item) => item.id !== place.id));
      notify(`${place.city} saved to your comparison.`);
    } else {
      notify('Could not save this location. Check your browser storage and try again.', 'error');
    }
  };

  const removeLocation = (location) => {
    const saved = updateSavedLocations((current) => current.filter((item) => item.id !== location.id), { keepOnError: false });
    if (saved) notify(`${location.city} removed from your comparison.`);
    else notify('Could not remove this location. Your saved comparison has not been changed.', 'error');
  };

  const locationCard = (location) => {
    const dayNight = dayNightFor(location);
    const isDay = dayNight === 'Daytime';
    const business = getBusinessHoursStatus(now, location.timezone);
    return (
      <article key={location.id} className={`relative overflow-hidden rounded-xl border p-4 sm:p-4 ${location.local ? 'border-accent/30 bg-accent/5' : 'border-line bg-surface'}`}>
        {!location.local && <button type="button" onClick={() => removeLocation(location)} disabled={storageReadError} className="absolute right-3 top-3 rounded-lg p-2 text-muted transition hover:bg-sunken hover:text-ink disabled:opacity-40" aria-label={`Remove ${location.city} from comparison`} title="Remove from comparison"><Icons.X className="h-4 w-4" /></button>}
        <div className="flex items-start gap-3">
          <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${isDay ? 'bg-amber-500/15 text-amber-500' : 'bg-indigo-500/15 text-indigo-500'}`}>{isDay ? <Icons.Sun className="h-5 w-5" /> : <Icons.Moon className="h-5 w-5" />}</div>
          <div className="min-w-0 flex-1 pr-7"><p className="truncate font-bold">{location.city}</p><p className="mt-0.5 truncate text-xs text-muted">{[location.area, location.country].filter(Boolean).join(', ') || location.timezone}</p>{location.local && <span className="mt-1 inline-flex rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-bold text-accent">This device</span>}</div>
        </div>
        <p className="mt-4 text-2xl font-extrabold tracking-tight tabular-nums" aria-label={`Local time ${formatClock(now, location.timezone)}`}>{formatClock(now, location.timezone)}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Badge tone={isDay ? 'warn' : 'accent'}>{isDay ? <Icons.Sun className="mr-1 inline h-3 w-3" /> : <Icons.Moon className="mr-1 inline h-3 w-3" />}{dayNight}</Badge>
          <span className={`text-[11px] font-semibold ${business.inHours ? 'text-good' : 'text-muted'}`}>{business.inHours ? 'Business hours' : 'Outside business hours'}</span>
        </div>
        <p className="mt-3 text-xs text-muted">{formatZonedDate(now, location.timezone, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[11px]"><span className="text-muted">{formatDifference(location.timezone)}</span><span className="font-semibold text-ink">{offsetLabel(timeZoneOffsetMinutes(now, location.timezone))}</span></div>
      </article>
    );
  };

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        <div className="border-b border-line bg-gradient-to-r from-accent/10 via-surface to-surface p-4 sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-2xl"><p className="text-xs font-extrabold uppercase tracking-[.16em] text-accent">Live world clock</p><h2 className="mt-1 text-xl font-extrabold sm:text-2xl">What time is it there?</h2><p className="mt-1 text-sm text-muted">Search a city or a city with its country. Large countries can have several time zones, so choose the city you need.</p></div>
            <Badge tone="accent">Your device: {browserTimezone}</Badge>
          </div>
          <form onSubmit={searchLocation} className="mt-5 flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1"><Icons.Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted" /><input className="input h-11 pl-10" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try New York, United States" aria-label="Search a city or town" /></div>
            <Button type="submit" loading={searching} className="h-9 px-4"><Icons.Search className="h-4 w-4" /> Search location</Button>
          </form>
          {searchError && <p className="mt-2 rounded-lg border border-warn/30 bg-warn/10 p-3 text-xs text-warn" role="status">{searchError}</p>}
          {searching && <p className="mt-2 text-xs text-muted">Finding locations and their time zones…</p>}
          {!geoapifyApiKey && <div className="mt-3 rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-warn" role="status"><p className="font-bold">Location search needs a Geoapify API key</p><p className="mt-1">Ask the CRM administrator to add <code>VITE_GEOAPIFY_API_KEY</code> to the app environment. The key should be restricted to the CRM website address in Geoapify.</p></div>}
          {results.length > 0 && <div className="mt-3 overflow-hidden rounded-xl border border-line bg-surface" aria-label="Location search results">
            {results.map((place) => {
              const resultDayNight = Number.isFinite(place.latitude) && Number.isFinite(place.longitude)
                ? getSolarDayNightLabel(now, place.latitude, place.longitude)
                : getDayNightLabel(now, place.timezone);
              const isDay = resultDayNight === 'Daytime';
              const alreadySaved = safeSavedLocations.some((item) => item.id === place.id || (item.city.toLowerCase() === place.city.toLowerCase() && item.timezone === place.timezone));
              return <div key={place.id} className="flex flex-wrap items-center gap-3 border-b border-line p-3 last:border-b-0 sm:p-4">
                <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${isDay ? 'bg-amber-500/15 text-amber-500' : 'bg-indigo-500/15 text-indigo-500'}`}>{isDay ? <Icons.Sun className="h-4 w-4" /> : <Icons.Moon className="h-4 w-4" />}</div>
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{place.city}{place.area ? `, ${place.area}` : ''}</p><p className="truncate text-xs text-muted">{place.country} · {place.timezone}</p><p className="mt-0.5 text-xs text-muted">{formatZonedDate(now, place.timezone, { weekday: 'short', month: 'short', day: 'numeric' })} · {resultDayNight}</p></div>
                <div className="text-right"><p className="text-lg font-extrabold tabular-nums">{formatClock(now, place.timezone)}</p><p className="text-[10px] text-muted">{offsetLabel(timeZoneOffsetMinutes(now, place.timezone))}</p></div>
                <Button variant={alreadySaved ? 'ghost' : 'primary'} disabled={alreadySaved || locationsLoading || storageReadError} onClick={() => addLocation(place)}>{alreadySaved ? <><Icons.Check className="h-4 w-4" /> Saved</> : <><Icons.Plus className="h-4 w-4" /> Save to comparison</>}</Button>
              </div>;
            })}
          </div>}
          <div className="mt-4 grid gap-2 rounded-xl border border-line bg-sunken/50 p-3 text-xs text-muted sm:grid-cols-3">
            <p><strong className="text-ink">AM</strong> means midnight to before noon. <strong className="text-ink">12:00 AM</strong> is midnight.</p>
            <p><strong className="text-ink">PM</strong> means noon to before midnight. <strong className="text-ink">12:00 PM</strong> is midday/noon.</p>
            <p><strong className="text-ink">Daytime</strong> means the sun is above the horizon; <strong className="text-ink">Nighttime</strong> means it is below.</p>
          </div>
          <p className="mt-3 text-[11px] text-muted">Location search powered by <a className="font-semibold underline underline-offset-2" href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a> with © <a className="font-semibold underline underline-offset-2" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>. Searched cities use solar position for day/night; your device uses a local-time estimate.</p>
        </div>
        <div className="p-4 sm:p-4">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2"><div><h3 className="font-bold">Your saved comparison</h3><p className="mt-0.5 text-xs text-muted">Save a searched city to keep it here after refresh. Remove places whenever you like.</p></div><Badge>{safeSavedLocations.length} saved {safeSavedLocations.length === 1 ? 'place' : 'places'}</Badge></div>
          {storageReadError && <p className="mb-3 rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-warn" role="alert">{storageError} Saved comparisons are not being overwritten.</p>}
          {!storageReadError && storageError && <p className="mb-3 rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-warn" role="status">{storageError}</p>}
          {locationsLoading ? <div className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">Loading saved comparisons…</div> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{locations.map((location) => locationCard(location))}</div>}
          {!locationsLoading && safeSavedLocations.length === 0 && <p className="mt-3 rounded-xl border border-dashed border-line px-4 py-3 text-xs text-muted">No saved cities yet. Search a location above and select <strong className="text-ink">Save to comparison</strong>. It will stay here on this browser for your employee account.</p>}
        </div>
      </section>
    </div>
  );
}

function normalizeCalculatorState(value) {
  const normalizeValues = (candidate) => Object.fromEntries(Object.keys(EMPTY_CALCULATOR_VALUES).map((key) => {
    const item = candidate?.[key];
    return [key, (typeof item === 'string' || typeof item === 'number') && String(item).length <= 16 ? String(item) : ''];
  }));
  const history = Array.isArray(value?.history) ? value.history.filter((entry) => entry && typeof entry.id === 'string' && typeof entry.savedAt === 'string' && !Number.isNaN(Date.parse(entry.savedAt))).slice(0, 30).map((entry) => ({
    id: entry.id,
    savedAt: entry.savedAt,
    values: normalizeValues(entry.values),
  })) : [];
  return { draft: normalizeValues(value?.draft), history };
}

function OutreachCalculator({ userId, notify }) {
  const {
    value: storedState,
    update: updateStoredState,
    loading,
    error: storageError,
    readError,
  } = useEmployeeToolState(userId, 'calculator', EMPTY_CALCULATOR_STATE);
  const state = normalizeCalculatorState(storedState);
  const values = state.draft;
  const result = useMemo(() => calculateOutreach(values), [values]);
  const set = (key) => (event) => updateStoredState({ ...state, draft: { ...values, [key]: event.target.value } });
  const reset = () => {
    if (updateStoredState({ ...state, draft: { ...EMPTY_CALCULATOR_VALUES } }, { keepOnError: false })) notify('Calculator inputs have been reset. Your history is still saved.');
    else notify('Could not reset the calculator because saved data is unavailable.', 'error');
  };
  const fields = [
    ['emailsSent', 'Emails sent', 'Total emails sent for this campaign.'],
    ['repliesReceived', 'Total replies', 'Every reply received, positive or negative.'],
    ['interestedReplies', 'Interested replies', 'People who showed interest in your offer.'],
    ['notInterestedReplies', 'Not interested replies', 'People who clearly said they are not interested.'],
    ['clientsWon', 'Clients won', 'People who became paying clients.'],
  ];
  const rateText = (value) => value == null ? '—' : `${value.toFixed(1)}%`;
  const mismatch = result.repliesReceived > result.emailsSent
    || result.interestedReplies + result.notInterestedReplies > result.repliesReceived
    || result.clientsWon > result.interestedReplies;
  const hasValues = Object.values(values).some((value) => value !== '' && Number(value) > 0);
  const stats = [
    ['Reply rate', result.replyRate, 'Total replies ÷ emails sent', true],
    ['Interested rate', result.interestedReplyRate, 'Interested replies ÷ emails sent', true],
    ['Not interested rate', result.notInterestedReplyRate, 'Not interested replies ÷ emails sent'],
    ['Positive share of replies', result.interestedShareOfReplies, 'Interested replies ÷ total replies'],
    ['Negative share of replies', result.notInterestedShareOfReplies, 'Not interested replies ÷ total replies'],
    ['Client conversion rate', result.clientConversionRate, 'Clients won ÷ emails sent', true],
    ['Close rate from interest', result.closeRateFromInterest, 'Clients won ÷ interested replies'],
  ];

  const saveSnapshot = () => {
    if (!hasValues) {
      notify('Enter at least one campaign number before saving a history snapshot.', 'error');
      return;
    }
    const latest = state.history[0];
    if (latest && JSON.stringify(latest.values) === JSON.stringify(values)) {
      notify('These exact numbers are already the latest history snapshot.');
      return;
    }
    const entry = { id: makeId(), savedAt: new Date().toISOString(), values: { ...values } };
    if (updateStoredState({ ...state, history: [entry, ...state.history].slice(0, 30) }, { keepOnError: false })) notify('Campaign snapshot saved to history.');
    else notify('Could not save this snapshot. Check your browser storage.', 'error');
  };
  const restoreSnapshot = (entry) => {
    if (updateStoredState({ ...state, draft: { ...entry.values } }, { keepOnError: false })) notify('Saved campaign numbers restored to the calculator.');
    else notify('Could not restore this snapshot.', 'error');
  };
  const deleteSnapshot = (entryId) => {
    if (updateStoredState({ ...state, history: state.history.filter((entry) => entry.id !== entryId) }, { keepOnError: false })) notify('History snapshot deleted.');
    else notify('Could not delete this snapshot.', 'error');
  };
  const clearHistory = () => {
    if (!state.history.length || !window.confirm('Clear all saved calculator history? Your current inputs will be kept.')) return;
    if (updateStoredState({ ...state, history: [] }, { keepOnError: false })) notify('Calculator history cleared. Current inputs were kept.');
    else notify('Could not clear calculator history.', 'error');
  };

  if (loading) return <Spinner label="Restoring your calculator" />;

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-line bg-gradient-to-r from-accent/10 via-surface to-surface p-4 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl"><p className="text-xs font-extrabold uppercase tracking-[.16em] text-accent">Campaign performance</p><h2 className="mt-1 text-xl font-extrabold sm:text-2xl">Calculate your outreach results</h2><p className="mt-1 text-sm text-muted">Enter your real campaign numbers. Every rate updates instantly — and your draft is saved automatically on this browser.</p></div>
          <div className="flex flex-wrap gap-2"><Button variant="ghost" onClick={reset} disabled={readError}><Icons.RotateCcw className="h-4 w-4" /> Reset inputs</Button><Button onClick={saveSnapshot} disabled={readError || !hasValues}><Icons.Save className="h-4 w-4" /> Save to history</Button></div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[11px] text-muted"><span className={`inline-flex items-center gap-1.5 font-semibold ${storageError ? 'text-warn' : 'text-good'}`}><Icons.Save className="h-3.5 w-3.5" /> {storageError ? 'Local save needs attention' : 'Auto-saved locally'}</span><span>{storageError ? 'Your latest changes may not survive a refresh until browser storage is available.' : 'Inputs remain when you leave this tool or refresh the page.'}</span></div>
      </section>

      {readError && <div className="rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-warn" role="alert">{storageError} Your existing saved calculator data has been left untouched. Editing is paused to avoid overwriting it.</div>}
      {!readError && storageError && <div className="rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-warn" role="status">{storageError}</div>}

      <section className="card p-4 sm:p-4">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h3 className="font-bold">Enter your campaign numbers</h3><p className="mt-1 text-xs text-muted">Use whole numbers. Leave a field empty or enter zero if you have no results yet.</p></div><Badge>{Object.values(values).filter((value) => value !== '').length}/5 filled</Badge></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {fields.map(([key, label, hint]) => <Field key={key} label={label} hint={hint}><input type="number" inputMode="numeric" min="0" step="1" className="input h-11 text-base font-semibold tabular-nums" value={values[key]} onChange={set(key)} placeholder="0" disabled={readError} /></Field>)}
        </div>
        {mismatch && <div className="mt-4 flex items-start gap-2 rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-warn"><Icons.AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><div><p className="font-bold">Please check your numbers</p><p className="mt-0.5">Total replies cannot exceed emails sent. Interested and not-interested replies together cannot exceed total replies. Clients won should not exceed interested replies.</p></div></div>}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2"><div><h3 className="font-bold">Your results</h3><p className="mt-0.5 text-xs text-muted">Percentages are based only on the counts you entered.</p></div><Badge tone="accent"><Icons.Activity className="mr-1 inline h-3 w-3" /> Live calculation</Badge></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {stats.map(([label, value, hint, emphasis]) => <div key={label} className={`rounded-xl border p-4 sm:p-4 ${emphasis ? 'border-accent/30 bg-accent/5' : 'border-line bg-surface'}`}><p className="text-xs font-semibold text-muted">{label}</p><p className={`mt-2 text-3xl font-extrabold tabular-nums ${emphasis ? 'text-accent' : 'text-ink'}`}>{rateText(value)}</p><p className="mt-2 text-[11px] leading-4 text-muted">{hint}</p></div>)}
        </div>
      </section>

      <section className="card p-4 sm:p-4"><h3 className="font-bold">Reply breakdown</h3><p className="mt-1 text-xs text-muted">A simple view of how the replies are split.</p><div className="mt-4 grid gap-3 sm:grid-cols-3">
        {[['Interested', result.interestedReplies, 'bg-good'], ['Not interested', result.notInterestedReplies, 'bg-bad'], ['Other replies', result.otherReplies, 'bg-accent']].map(([label, count, color]) => <div key={label} className="rounded-xl bg-sunken/60 p-3"><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-muted">{label}</span><span className="text-lg font-extrabold tabular-nums">{count.toLocaleString()}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-line"><div className={`h-full rounded-full ${color}`} style={{ width: `${result.repliesReceived ? Math.min(100, (count / result.repliesReceived) * 100) : 0}%` }} /></div><p className="mt-1 text-[10px] text-muted">{result.repliesReceived ? `${((count / result.repliesReceived) * 100).toFixed(1)}% of replies` : 'No replies entered yet'}</p></div>)}
      </div></section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4 sm:p-4"><div><h3 className="font-bold">Calculation history</h3><p className="mt-1 text-xs text-muted">Saved snapshots of previous campaigns. Restore one to load its numbers back into the calculator.</p></div><div className="flex items-center gap-2"><Badge>{state.history.length} / 30 saved</Badge><Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={clearHistory} disabled={!state.history.length || readError}><Icons.Trash2 className="h-4 w-4" /> Clear history</Button></div></div>
        {state.history.length ? <div className="divide-y divide-line">{state.history.map((entry) => {
          const historic = calculateOutreach(entry.values);
          return <article key={entry.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-4">
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-bold">{formatDate(entry.savedAt, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</p><Badge tone="muted">Saved snapshot</Badge></div><p className="mt-1 text-xs text-muted">{Number(entry.values.emailsSent || 0).toLocaleString()} sent · {Number(entry.values.repliesReceived || 0).toLocaleString()} replies · {Number(entry.values.interestedReplies || 0).toLocaleString()} interested · {Number(entry.values.clientsWon || 0).toLocaleString()} clients won</p><p className="mt-1 text-xs font-semibold text-accent">Reply rate: {rateText(historic.replyRate)} <span className="px-1 text-muted">·</span> Client conversion: {rateText(historic.clientConversionRate)}</p></div>
            <div className="flex shrink-0 items-center gap-2"><Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => restoreSnapshot(entry)} disabled={readError}><Icons.RotateCcw className="h-4 w-4" /> Restore</Button><Button variant="ghost" className="px-2 py-1.5 text-xs text-bad" onClick={() => deleteSnapshot(entry.id)} disabled={readError} aria-label="Delete history snapshot"><Icons.Trash2 className="h-4 w-4" /></Button></div>
          </article>;
        })}</div> : <div className="px-4 py-10 text-center"><span className="mx-auto grid h-9 w-9 place-items-center rounded-xl bg-accent/10 text-accent"><Icons.Activity className="h-5 w-5" /></span><p className="mt-3 text-sm font-bold">No saved calculations yet</p><p className="mt-1 text-xs text-muted">Enter your campaign numbers and select “Save to history” to keep a snapshot here.</p></div>}
      </section>
      <p className="text-center text-[11px] text-muted">Your draft and history are stored in this browser for your employee account. These are descriptive calculations, not campaign guarantees; this tool does not send emails or connect to mailboxes.</p>
    </div>
  );
}

export default function Tools() {
  const { user } = useAuth();
  const notify = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [activeId, setActiveId] = useState(null);
  const [focusedNoteId, setFocusedNoteId] = useState(location.state?.openNoteId || null);
  const { items: notes, save: saveNotes, replace: replaceNotes, status: noteStatus } = usePersonalStore(user?.$id, 'notes');
  const activeTool = ALL_TOOLS.find((tool) => tool.id === activeId);
  useEffect(() => {
    if (location.state?.openNoteId) {
      setFocusedNoteId(location.state.openNoteId);
      setActiveId('notes');
      navigate(location.pathname, { replace: true, state: null });
    } else if (location.state?.openToolId && ALL_TOOLS.some((tool) => tool.id === location.state.openToolId)) {
      setFocusedNoteId(null);
      setActiveId(location.state.openToolId);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.state, navigate]);
  const back = () => { setActiveId(null); setFocusedNoteId(null); };

  const openNote = (noteId) => { setFocusedNoteId(noteId); setActiveId('notes'); };
  const newNote = () => {
    if (noteStatus.loading || noteStatus.readError) { notify('Your notes are not ready to edit yet. Check the storage message first.', 'error'); return; }
    const now = new Date().toISOString();
    const note = { id: makeId(), title: 'New note', content: '', checklist: [], pinned: false, reminderAt: null, reminderSetAt: null, createdAt: now, updatedAt: now };
    const ok = saveNotes([note, ...notes]);
    if (!ok) { notify('The note could not be saved. Check your browser storage.', 'error'); return; }
    setFocusedNoteId(note.id);
    setActiveId('notes');
  };

  let content = null;
  if (activeId === 'notes') content = <QuickNotes items={notes} save={saveNotes} replace={replaceNotes} status={noteStatus} notify={notify} initialNoteId={focusedNoteId} />;
  if (activeId === 'snippets') content = <SnippetVault userId={user?.$id} notify={notify} />;
  if (activeId === 'timezone') content = <TimeZonePlanner userId={user?.$id} notify={notify} />;
  if (activeId === 'calculator') content = <OutreachCalculator userId={user?.$id} notify={notify} />;

  const reminders = notes.filter((note) => note.reminderAt && !Number.isNaN(new Date(note.reminderAt).getTime())).sort((a, b) => new Date(a.reminderAt) - new Date(b.reminderAt));
  const now = new Date();
  const dueReminders = reminders.filter((note) => new Date(note.reminderAt).getTime() <= now.getTime());
  const upcomingReminders = reminders.filter((note) => new Date(note.reminderAt).getTime() > now.getTime());

  const homeNotes = [...notes].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)).slice(0, 3);
  const compactTools = ALL_TOOLS.filter((tool) => tool.id !== 'notes');
  return (
    <div className="pb-10">
      {activeTool ? <ToolFrame tool={activeTool} onBack={back}>{content}</ToolFrame> : <>
        <PageHeader title="Your Tools" subtitle={`A more organised workday starts here, ${user?.name?.split(' ')[0] || 'team member'}.`} actions={<Badge tone="accent">4 everyday tools</Badge>} />

        <section className="relative mb-4 overflow-hidden rounded-lg bg-side px-4 py-3 text-white shadow-card">
          <div className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-accent/20 blur-3xl" />
          <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl"><p className="text-xs font-extrabold uppercase tracking-[.18em] text-blue-300">ZARRAR workspace</p><h2 className="mt-1 text-lg font-extrabold tracking-tight">Less searching. More getting things done.</h2><p className="mt-0.5 max-w-xl text-[13px] leading-5 text-white/65">Your notes, saved replies, client time zones and outreach rates, ready when you need them.</p></div>
            <button type="button" onClick={newNote} disabled={noteStatus.loading || noteStatus.readError} className="inline-flex h-9 shrink-0 items-center justify-center gap-2 self-start rounded-md bg-white px-3 text-[13px] font-extrabold text-slate-900 transition hover:bg-blue-50 disabled:opacity-50 lg:self-center"><Icons.Plus className="h-4 w-4" /> Write a note</button>
          </div>
          <div className="relative mt-3 grid grid-cols-2 gap-1 border-t border-white/10 pt-2 sm:grid-cols-4">
            {[['StickyNote', 'Quick notes', 'notes'], ['Copy', 'Saved replies', 'snippets'], ['Globe', 'World clock', 'timezone'], ['Calculator', 'Campaign rates', 'calculator']].map(([icon, label, id]) => { const Icon = Icons[icon] || Icons.Wrench; return <button key={id} type="button" onClick={() => setActiveId(id)} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-semibold text-white/75 transition hover:bg-white/10 hover:text-white"><Icon className="h-4 w-4 text-blue-300" />{label}<Icons.ArrowUpRight className="ml-auto h-3.5 w-3.5 opacity-60" /></button>; })}
          </div>
        </section>

        <section className="mb-7 grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(290px,.8fr)]">
          <div className="overflow-hidden rounded-xl border border-amber-200 bg-[#fff9e8] p-4 text-slate-800 shadow-sm dark:border-amber-900/70 dark:bg-[#302a1d] dark:text-amber-50 sm:p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-300/30 text-amber-700 dark:text-amber-200"><Icons.StickyNote className="h-4 w-4" /></span><div><h2 className="font-extrabold">Your notes</h2><p className="text-xs text-slate-500 dark:text-amber-100/60">A little space for the things you don’t want to forget.</p></div></div><button type="button" onClick={() => setActiveId('notes')} className="text-xs font-extrabold text-amber-800 underline decoration-amber-500/40 underline-offset-4 hover:text-amber-950 dark:text-amber-200 dark:hover:text-white">Open notebook</button></div>
            {noteStatus.loading ? <div className="py-8 text-center text-sm text-slate-500 dark:text-amber-100/60">Loading your notes…</div> : noteStatus.readError ? <p className="rounded-xl bg-amber-100/70 p-4 text-xs text-amber-900 dark:bg-black/20 dark:text-amber-100">Your saved notes need attention. Open Quick Notes to review the storage message. Nothing has been overwritten.</p> : homeNotes.length ? <div className="grid gap-3 sm:grid-cols-3">{homeNotes.map((note, index) => <button key={note.id} type="button" onClick={() => openNote(note.id)} className={`group relative min-h-[150px] rounded-xl border border-amber-200/90 bg-white/75 p-4 text-left shadow-sm transition hover:-translate-y-1 hover:shadow-md dark:border-amber-800/70 dark:bg-[#211d15]/70 ${index === 1 ? 'sm:translate-y-2' : ''}`} style={{ backgroundImage: 'repeating-linear-gradient(transparent, transparent 27px, rgba(180,145,75,.12) 28px)' }}><div className="flex items-start justify-between gap-2"><span className="line-clamp-1 text-sm font-extrabold">{note.title || 'Untitled note'}</span>{note.pinned && <Icons.Pin className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />}</div><p className="mt-3 line-clamp-4 whitespace-pre-wrap text-xs leading-6 text-slate-600 dark:text-amber-50/65">{note.content || (note.checklist?.length ? `${note.checklist.filter((item) => item.done).length}/${note.checklist.length} checklist items complete` : 'This note is empty. Add a thought or reminder.')}</p><span className="absolute bottom-3 right-3 text-[10px] font-bold text-amber-700/70 opacity-0 transition group-hover:opacity-100 dark:text-amber-200/70">Open note ↗</span></button>)}</div> : <button type="button" onClick={newNote} disabled={noteStatus.readError} className="flex min-h-[145px] w-full flex-col items-center justify-center rounded-xl border border-dashed border-amber-300 bg-white/40 p-5 text-center transition hover:bg-white/70 dark:border-amber-800 dark:bg-black/10 dark:hover:bg-black/20"><Icons.FilePlus className="h-7 w-7 text-amber-700/70 dark:text-amber-200/70" /><span className="mt-2 text-sm font-extrabold">Your notebook is ready</span><span className="mt-1 text-xs text-slate-500 dark:text-amber-100/60">Create your first note to keep useful details close.</span></button>}
            <div className="mt-4 flex items-center justify-between border-t border-amber-200/70 pt-3 text-[11px] text-slate-500 dark:border-amber-800/70 dark:text-amber-100/55"><span>{notes.length} saved {notes.length === 1 ? 'note' : 'notes'}</span><button type="button" onClick={() => setActiveId('notes')} className="font-bold text-amber-800 hover:underline dark:text-amber-200">View all notes</button></div>
          </div>

          <div className="card p-4 sm:p-4"><div className="mb-3 flex items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-accent/10 text-accent"><Icons.BellRing className="h-4 w-4" /></span><div><h2 className="font-extrabold">Reminders</h2><p className="text-xs text-muted">What needs your attention?</p></div></div><Badge>{dueReminders.length + upcomingReminders.length}</Badge></div>
            {dueReminders.length || upcomingReminders.length ? <div className="space-y-2">{[...dueReminders, ...upcomingReminders].slice(0, 4).map((note) => { const state = reminderStatus(note.reminderAt, now); return <button key={note.id} type="button" onClick={() => openNote(note.id)} className="flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left transition hover:border-accent/40 hover:bg-sunken"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${state === 'overdue' ? 'bg-bad/10 text-bad' : state === 'today' ? 'bg-warn/10 text-warn' : 'bg-accent/10 text-accent'}`}><Icons.CalendarDays className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{note.title || 'Untitled note'}</span><span className="mt-0.5 block text-[11px] text-muted">{formatDate(note.reminderAt, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></span><Badge tone={state === 'overdue' ? 'bad' : state === 'today' ? 'warn' : 'accent'}>{state === 'overdue' ? 'Overdue' : state === 'today' ? 'Today' : 'Upcoming'}</Badge></button>; })}</div> : <div className="rounded-xl border border-dashed border-line px-3 py-7 text-center"><Icons.Calendar className="mx-auto h-6 w-6 text-muted" /><p className="mt-2 text-sm font-bold">All clear for now</p><p className="mt-1 text-xs text-muted">Add a reminder to any note and it will appear here.</p></div>}
            <Button variant="ghost" className="mt-3 w-full" onClick={() => setActiveId('notes')}><Icons.StickyNote className="h-4 w-4" /> Open Quick Notes</Button>
          </div>
        </section>

        <section className="space-y-3"><div><h2 className="text-sm font-extrabold uppercase tracking-[.14em] text-muted">Work tools</h2><p className="mt-1 text-xs text-muted">Choose a tool for what you need to do right now.</p></div>
          <div className="grid gap-3 lg:grid-cols-3">
            {compactTools.map((tool) => { const Icon = Icons[tool.icon] || Icons.Wrench; const tone = tool.id === 'snippets' ? 'bg-violet-500/10 text-violet-600 dark:text-violet-300' : tool.id === 'timezone' ? 'bg-sky-500/10 text-sky-600 dark:text-sky-300' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'; return <button key={tool.id} type="button" onClick={() => setActiveId(tool.id)} className="group flex min-h-[132px] items-center gap-4 rounded-xl border border-line bg-surface p-4 text-left shadow-card transition hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-md sm:p-4"><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tone}`}><Icon className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-extrabold">{tool.title}</span><span className="mt-1 block text-xs leading-5 text-muted">{tool.description}</span><span className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-accent">Open tool <Icons.ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></span></span></button>; })}
          </div>
        </section>
        <p className="mt-7 text-center text-[11px] text-muted">Your notes, snippets, saved time-zone comparisons and calculator data are private to your employee account on this browser. They are saved locally and are not stored in ZARRAR’s Appwrite database.</p>
      </>}
    </div>
  );
}
