import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Clipboard, Copy, FileText, Library, Mail,
  MessageSquareReply, Search, SearchX, Send, Shuffle, X, CalendarClock, Zap,
} from 'lucide-react';
import { MATERIALS, MATERIAL_SECTIONS } from '../lib/materials';
import { copyEmailBody, copyEmailWithSubject, copyPlainText, formatEmailHtml } from '../lib/emailFormatting';
import { useToast } from '../components/ui';

/* Friendly names for the approved material. Only labels are changed here, never the approved copy itself. */
const TITLE_LABELS = {
  website_ceos_founders: 'CEOs & Founders',
  website_professionals_no_personal_site: 'Professionals Without a Website',
  website_redesign: 'Improve an Existing Website',
  website_and_lead_generation_package: 'Website + Lead Generation',
  website_followup_1: 'Website Follow-up 1',
  website_followup_2: 'Website Follow-up 2',
  wants_to_see_work: 'When They Ask to See Your Work',
  has_company_website: 'When They Have a Company Website',
  already_has_personal_website: 'When They Already Have a Personal Website',
  not_now: 'When They Say “Not Now”',
  not_interested: 'When They Are Not Interested',
  leadgen_keynote_speakers: 'Keynote Speakers',
  leadgen_lawyers: 'Law Firms',
  leadgen_consultants: 'Consultants',
  leadgen_short_version: 'Short Lead-Generation Message',
  leadgen_followup_1: 'Lead-Generation Follow-up 1',
  leadgen_followup_2: 'Lead-Generation Follow-up 2',
  pricing: 'When They Ask About Pricing',
  already_have_agency: 'When They Already Have an Agency',
  leadgen_not_interested: 'When They Are Not Interested',
  not_right_now: 'When They Ask You to Follow Up Later',
  send_more_information: 'When They Ask for More Information',
  guarantee_leads_or_clients: 'When They Ask About Guaranteed Results',
};
const GROUP_LABELS = { Pitches: 'First emails', 'Follow-ups': 'Follow-ups', 'Replies & Objections': 'Replies', 'Short Pitches': 'Short messages' };
const GROUP_ICONS = { Pitches: Mail, 'Follow-ups': CalendarClock, 'Replies & Objections': MessageSquareReply, 'Short Pitches': Zap };
const SECTION_LABELS = { All: 'All services', Website: 'Website', 'Lead Generation': 'Lead generation' };
const TAB_LABELS = { All: 'All', Website: 'Website', 'Lead Generation': 'Lead gen' };

const displayTitle = (entry) => TITLE_LABELS[entry.id] || entry.title;
const displayGroup = (group) => GROUP_LABELS[group] || group;

/** Where did the search term match? Title and subjects outrank body matches. */
function matchEntry(entry, term) {
  if (!term) return { score: 0, where: '' };
  const title = `${displayTitle(entry)} ${entry.title} ${entry.group} ${displayGroup(entry.group)} ${entry.type} ${entry.section} ${entry.day ? `day ${entry.day}` : ''}`.toLowerCase();
  if (title.includes(term)) return { score: 3, where: 'Title' };
  if (entry.subjects.some((s) => s.toLowerCase().includes(term))) return { score: 2, where: 'Subject' };
  if ([entry.audience, entry.description].join(' ').toLowerCase().includes(term)) return { score: 1, where: 'Notes' };
  const idx = entry.body.toLowerCase().indexOf(term);
  if (idx >= 0) {
    const from = Math.max(0, idx - 28);
    const snippet = `${from > 0 ? '…' : ''}${entry.body.slice(from, idx + term.length + 44).replace(/\s+/g, ' ')}…`;
    return { score: 1, where: 'Email body', snippet };
  }
  return null;
}

/** Preview-only: make [placeholders] easy to spot. The copied text is never touched. */
function EmailPreview({ body }) {
  const html = useMemo(() => {
    const base = formatEmailHtml(body, { textColor: 'rgb(var(--ink))', fontSize: '14px' });
    return base.replace(/\[([^\]\n<]{1,80})\]/g, '<mark class="ph">[$1]</mark>');
  }, [body]);
  return <article className="email-preview" dangerouslySetInnerHTML={{ __html: html }} />;
}

function ListItem({ entry, active, onSelect, hit, showBreadcrumb }) {
  const Icon = GROUP_ICONS[entry.group] || FileText;
  return (
    <button
      type="button" data-mat-item onClick={() => onSelect(entry)} aria-current={active ? 'true' : undefined}
      className={`group flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors ${active ? 'bg-accent/12 ring-1 ring-inset ring-accent/30' : 'hover:bg-sunken'}`}
    >
      <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded ${active ? 'bg-accent text-white dark:text-bg' : 'bg-sunken text-muted group-hover:bg-line/60'}`}><Icon size={13} /></span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[13px] font-semibold ${active ? 'text-accent' : 'text-ink'}`}>{displayTitle(entry)}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted">
          {showBreadcrumb && <span>{SECTION_LABELS[entry.section]} · {displayGroup(entry.group)}</span>}
          {entry.day && <span>Day {entry.day}</span>}
          {entry.subjects.length > 1 && <span className="inline-flex items-center gap-0.5 rounded bg-sunken px-1 font-semibold text-ink/75"><Shuffle size={9} />{entry.subjects.length} subjects</span>}
          {entry.subjects.length === 1 && <span>1 subject</span>}
          {hit?.where && <span className="rounded bg-accent/10 px-1 font-semibold text-accent">{hit.where}</span>}
        </span>
        {hit?.snippet && <span className="mt-0.5 line-clamp-2 block text-[11px] leading-4 text-muted">{hit.snippet}</span>}
      </span>
    </button>
  );
}

export default function MaterialLibrary() {
  const toast = useToast();
  const [section, setSection] = useState('All');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(MATERIALS[0]?.id || null);
  const [mobileReader, setMobileReader] = useState(false);
  const [closed, setClosed] = useState({});
  const [copied, setCopied] = useState('');
  const [status, setStatus] = useState(null); // { kind: 'ok' | 'err', text }
  const timer = useRef(0);
  const listRef = useRef(null);
  const searchRef = useRef(null);

  const counts = useMemo(() => ({
    All: MATERIALS.length,
    Website: MATERIALS.filter((m) => m.section === 'Website').length,
    'Lead Generation': MATERIALS.filter((m) => m.section === 'Lead Generation').length,
  }), []);

  const term = query.trim().toLowerCase();
  const results = useMemo(() => {
    const scoped = MATERIALS.filter((m) => section === 'All' || m.section === section);
    if (!term) return scoped.map((entry) => ({ entry, hit: null }));
    return scoped.map((entry) => ({ entry, hit: matchEntry(entry, term) })).filter((r) => r.hit).sort((a, b) => b.hit.score - a.hit.score);
  }, [section, term]);

  // Tree (no search): service -> message type. Search shows a flat, ranked list with the match location.
  const tree = useMemo(() => {
    const out = [];
    for (const { entry } of results) {
      let s = out.find((x) => x.name === entry.section);
      if (!s) { s = { name: entry.section, groups: [] }; out.push(s); }
      let g = s.groups.find((x) => x.name === entry.group);
      if (!g) { g = { name: entry.group, items: [] }; s.groups.push(g); }
      g.items.push(entry);
    }
    return out;
  }, [results]);

  const ordered = useMemo(() => (term ? results.map((r) => r.entry) : tree.flatMap((s) => s.groups.flatMap((g) => g.items))), [term, results, tree]);
  const active = ordered.find((m) => m.id === selectedId) || ordered[0] || null;
  const index = active ? ordered.findIndex((m) => m.id === active.id) : -1;

  const select = useCallback((entry) => { setSelectedId(entry.id); setMobileReader(true); setCopied(''); setStatus(null); }, []);
  const go = (delta) => { const next = ordered[index + delta]; if (next) select(next); };

  const flash = (key, text, kind = 'ok') => {
    setStatus({ kind, text });
    if (kind === 'ok') {
      setCopied(key);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(''), 2200);
    }
  };

  const onCopyEmail = async () => {
    if (!active?.body) return;
    try {
      await copyEmailBody(active.body);
      flash('email', 'Email copied');
      toast('Email copied');
    } catch (e) {
      flash('email', e.message || 'Could not copy the email.', 'err');
      toast(e.message || 'Could not copy the email.', 'err');
    }
  };

  // Random subject is chosen here, at click time, from THIS pitch's own subjects only.
  const onCopyAll = async () => {
    if (!active?.body) return;
    try {
      const { subject } = await copyEmailWithSubject(active.subjects, active.body);
      const text = subject ? 'Subject and email copied' : 'Email copied (this pitch has no subject line)';
      flash('all', subject ? `${text}: “${subject}”` : text);
      toast(text);
    } catch (e) {
      flash('all', e.message || 'Could not copy the email.', 'err');
      toast(e.message || 'Could not copy the email.', 'err');
    }
  };

  const onCopySubject = async (subject, i) => {
    try { await copyPlainText(subject); flash(`s${i}`, 'Subject line copied'); toast('Subject line copied'); }
    catch (e) { flash(`s${i}`, e.message || 'Could not copy the subject.', 'err'); toast(e.message || 'Could not copy the subject.', 'err'); }
  };

  const onListKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const nodes = [...listRef.current.querySelectorAll('[data-mat-item]')];
    const at = nodes.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    nodes[Math.min(nodes.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };

  const subjectCount = active?.subjects.length || 0;
  const copyAllHint = !active ? '' : subjectCount > 1 ? `Copies the full email with ONE randomly chosen subject (of ${subjectCount})` : subjectCount === 1 ? 'Copies the subject line + the full email' : 'No subject for this pitch: copies the full email';

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden rounded-lg border border-line bg-surface">
      {/* ---------- Navigation ---------- */}
      <aside className={`${mobileReader ? 'hidden' : 'flex'} min-h-0 w-full shrink-0 flex-col border-r border-line md:flex md:w-[320px]`} aria-label="Material navigation">
        <div className="space-y-2 border-b border-line p-3">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-accent/12 text-accent"><Library size={15} /></span>
            <div className="min-w-0 flex-1"><h1 className="text-[15px] font-extrabold leading-tight">Material Library</h1><p className="text-[11px] text-muted">{MATERIALS.length} approved messages</p></div>
          </div>
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-[11px] text-muted" />
            <input ref={searchRef} className="input pl-8 pr-8" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search titles, subjects, email text…" aria-label="Search materials"
              onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } if (e.key === 'ArrowDown') { e.preventDefault(); listRef.current?.querySelector('[data-mat-item]')?.focus(); } }} />
            {query && <button type="button" className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded text-muted hover:bg-sunken hover:text-ink" onClick={() => { setQuery(''); searchRef.current?.focus(); }} aria-label="Clear search"><X size={13} /></button>}
          </div>
          <div className="flex gap-1 rounded-md bg-sunken p-0.5" role="tablist" aria-label="Service">
            {MATERIAL_SECTIONS.map((value) => (
              <button key={value} type="button" role="tab" aria-selected={section === value} onClick={() => setSection(value)}
                className={`flex-1 rounded px-1.5 py-1 text-xs font-semibold transition-colors ${section === value ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink'}`}>
                {TAB_LABELS[value]} <span className="text-[10px] font-bold opacity-60">{counts[value]}</span>
              </button>
            ))}
          </div>
        </div>

        <div ref={listRef} onKeyDown={onListKey} className="min-h-0 flex-1 overflow-y-auto p-2">
          {ordered.length === 0 && (
            <div className="px-4 py-10 text-center">
              <SearchX size={22} className="mx-auto text-muted" />
              <p className="mt-2 text-sm font-semibold">No messages match “{query}”</p>
              <p className="mt-1 text-xs text-muted">Try a shorter word, or switch the service above.</p>
              <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => { setQuery(''); setSection('All'); }}>Clear filters</button>
            </div>
          )}
          {term
            ? results.length > 0 && (
              <div className="space-y-0.5">
                <p className="px-2 pb-1 pt-0.5 text-[11px] font-bold uppercase tracking-wide text-muted">{results.length} result{results.length === 1 ? '' : 's'}</p>
                {results.map(({ entry, hit }) => <ListItem key={entry.id} entry={entry} hit={hit} showBreadcrumb active={active?.id === entry.id} onSelect={select} />)}
              </div>
            )
            : tree.map((s) => (
              <div key={s.name} className="mb-2">
                {section === 'All' && <p className="px-2 pb-1 pt-1 text-[11px] font-extrabold uppercase tracking-wider text-muted">{SECTION_LABELS[s.name]}</p>}
                {s.groups.map((g) => {
                  const key = `${s.name}|${g.name}`;
                  const isClosed = closed[key];
                  const GroupIcon = GROUP_ICONS[g.name] || FileText;
                  return (
                    <div key={key} className="mb-0.5">
                      <button type="button" onClick={() => setClosed((c) => ({ ...c, [key]: !c[key] }))} aria-expanded={!isClosed}
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-xs font-bold text-ink/80 hover:bg-sunken">
                        <ChevronDown size={13} className={`transition-transform ${isClosed ? '-rotate-90' : ''}`} />
                        <GroupIcon size={13} className="text-muted" /> {displayGroup(g.name)}
                        <span className="ml-auto text-[10px] font-semibold text-muted">{g.items.length}</span>
                      </button>
                      {!isClosed && <div className="ml-2 border-l border-line pl-1">{g.items.map((entry) => <ListItem key={entry.id} entry={entry} active={active?.id === entry.id} onSelect={select} />)}</div>}
                    </div>
                  );
                })}
              </div>
            ))}
        </div>
        <p className="border-t border-line px-3 py-2 text-[11px] text-muted">Replace every <mark className="ph">[placeholder]</mark> before sending.</p>
      </aside>

      {/* ---------- Reader ---------- */}
      <section className={`${mobileReader ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-1 flex-col md:flex`} aria-label="Selected message">
        {!active ? (
          <div className="grid flex-1 place-items-center p-8 text-center">
            <div><div className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-sunken text-muted"><Mail size={20} /></div>
              <h2 className="mt-3 text-base font-bold">Select a message</h2><p className="mt-1 max-w-xs text-sm text-muted">Choose a pitch, follow-up or reply on the left to preview it and copy it.</p></div>
          </div>
        ) : (
          <>
            <header className="shrink-0 border-b border-line px-4 py-3">
              <div className="flex items-start gap-2">
                <button type="button" className="btn btn-ghost btn-sm -ml-1 md:hidden" onClick={() => setMobileReader(false)} aria-label="Back to list"><ArrowLeft size={15} /></button>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1 text-[11px] font-semibold text-muted">
                    <span>{SECTION_LABELS[active.section]}</span><ChevronRight size={11} /><span>{displayGroup(active.group)}</span>
                    {active.day && <><ChevronRight size={11} /><span className="rounded bg-sunken px-1.5 text-ink/80">Day {active.day}</span></>}
                  </p>
                  <h2 className="mt-0.5 break-words text-xl font-extrabold tracking-tight">{displayTitle(active)}</h2>
                  {active.audience && <p className="mt-0.5 text-[13px] text-muted"><span className="font-semibold text-ink/80">Best for:</span> {active.audience}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1" aria-label="Message navigation">
                  <span className="hidden text-[11px] font-semibold text-muted sm:inline">{index + 1} / {ordered.length}</span>
                  <button type="button" className="btn btn-ghost btn-sm px-1.5" onClick={() => go(-1)} disabled={index <= 0} aria-label="Previous message"><ChevronLeft size={15} /></button>
                  <button type="button" className="btn btn-ghost btn-sm px-1.5" onClick={() => go(1)} disabled={index >= ordered.length - 1} aria-label="Next message"><ChevronRight size={15} /></button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-ghost" onClick={onCopyEmail} disabled={!active.body}>
                  {copied === 'email' ? <Check size={15} className="text-good" /> : <Copy size={15} />}{copied === 'email' ? 'Copied' : 'Copy Email'}
                </button>
                <button type="button" className="btn btn-primary" onClick={onCopyAll} disabled={!active.body} title={copyAllHint}>
                  {copied === 'all' ? <Check size={15} /> : subjectCount > 1 ? <Shuffle size={15} /> : <Send size={15} />}{copied === 'all' ? 'Copied' : 'Copy All'}
                </button>
                <span className="hidden text-xs text-muted lg:inline">{copyAllHint}</span>
              </div>
              <div role="status" aria-live="polite" className="min-h-0">
                {status && <p className={`mt-2 flex items-start gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${status.kind === 'err' ? 'bg-bad/10 text-bad' : 'bg-good/10 text-good'}`}>{status.kind === 'err' ? <X size={13} className="mt-px shrink-0" /> : <Check size={13} className="mt-px shrink-0" />}<span>{status.text}</span></p>}
              </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              <div className="mx-auto max-w-3xl space-y-4">
                {subjectCount > 0 && (
                  <section aria-label="Subject lines">
                    <div className="mb-1.5 flex flex-wrap items-center gap-x-2">
                      <h3 className="text-xs font-extrabold uppercase tracking-wide text-muted">{subjectCount > 1 ? `Subject options · ${subjectCount} alternatives` : 'Subject line'}</h3>
                      {subjectCount > 1 && <span className="text-[11px] text-muted">Use one of these. They are alternatives for the same email.</span>}
                    </div>
                    <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                      {active.subjects.map((subject, i) => (
                        <li key={`${subject}-${i}`} className="flex items-center gap-3 bg-sunken/40 px-3 py-2">
                          {subjectCount > 1 && <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-surface text-[10px] font-extrabold text-muted ring-1 ring-line">{String.fromCharCode(65 + i)}</span>}
                          <p className="min-w-0 flex-1 text-[13px] font-medium leading-5">{subject}</p>
                          <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => onCopySubject(subject, i)} aria-label={`Copy subject ${subjectCount > 1 ? String.fromCharCode(65 + i) : ''}`}>
                            {copied === `s${i}` ? <Check size={13} className="text-good" /> : <Clipboard size={13} />}<span className="hidden sm:inline">{copied === `s${i}` ? 'Copied' : 'Copy'}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <section aria-label="Email body">
                  <h3 className="mb-1.5 text-xs font-extrabold uppercase tracking-wide text-muted">Email body</h3>
                  <div className="rounded-lg border border-line bg-bg/60 px-5 py-4 dark:bg-sunken/40">
                    {active.body ? <EmailPreview body={active.body} /> : <p className="text-sm text-muted">This entry has no email body.</p>}
                  </div>
                </section>

                {active.description && (
                  <section aria-label="Usage notes" className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wide text-warn">Before sending</h3>
                    <p className="mt-0.5 text-[13px] leading-5 text-ink/90">{active.description}</p>
                  </section>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
