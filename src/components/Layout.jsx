import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import * as Icons from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { NAV, ROLES, isManager } from '../lib/roles';
import { searchClients } from '../lib/api';
import { PageErrorBoundary, StatusBadge } from './ui';
import Avatar from './Avatar';
import { AnnouncementsProvider, DashboardClosingToasts } from './Announcements';
import NotificationCenter from './NotificationCenter';
import { FinancialDataProvider } from '../context/FinancialDataContext';
import { useChatNotifications } from '../context/ChatNotificationsContext';
import { ShellContext } from '../context/ShellContext';
import { buildTabTitle } from '../lib/chatNotifications';

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const nav = useNavigate();
  const box = useRef(null);
  const input = useRef(null);

  // Ctrl/Cmd+K or "/" jumps to search from anywhere (unless you are typing in a field).
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const go = (c) => { setOpen(false); setQ(''); nav(`/clients/${c.id}`); };
  const onInputKey = (e) => {
    if (e.key === 'Escape') { setOpen(false); e.currentTarget.blur(); return; }
    if (!results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % results.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + results.length) % results.length); }
    if (e.key === 'Enter') { e.preventDefault(); go(results[Math.min(active, results.length - 1)]); }
  };

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return undefined; }
    const t = setTimeout(async () => {
      try {
        const rows = await searchClients(term);
        setResults(rows.slice(0, 8));
        setActive(0);
      } catch { setResults([]); }
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return (
    <div ref={box} className="relative min-w-0 flex-1 sm:max-w-md">
      <Icons.Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted" />
      <input
        ref={input}
        className="input pl-8 pr-14"
        placeholder="Search clients…"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onInputKey}
        aria-label="Search clients"
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls="client-search-results"
      />
      {!q && <kbd className="kbd pointer-events-none absolute right-2 top-[9px] hidden sm:inline-flex">Ctrl K</kbd>}
      {open && q.trim().length >= 2 && (
        <div id="client-search-results" role="listbox" className="card absolute z-40 mt-1 max-h-96 w-full overflow-y-auto p-1">
          {results.length === 0 && <p className="p-3 text-sm text-muted">No matching clients</p>}
          {results.map((c, i) => (
            <button key={c.id} role="option" aria-selected={i === active} className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left hover:bg-sunken ${i === active ? 'bg-sunken' : ''}`}
              onMouseEnter={() => setActive(i)} onClick={() => go(c)}>
              <span>
                <span className="block text-sm font-semibold">{c.name}</span>
                <span className="block text-xs text-muted">{c.clientCode} · {c.company || c.email || '-'}</span>
              </span>
              <StatusBadge value={c.status} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const QUICK_TOOLS = [
  { id: 'notes', label: 'Quick Notes', description: 'Notes and reminders', icon: 'StickyNote' },
  { id: 'snippets', label: 'Snippet Vault', description: 'Saved replies and templates', icon: 'Copy' },
  { id: 'timezone', label: 'Global Time', description: 'Compare city time zones', icon: 'Globe' },
  { id: 'calculator', label: 'Outreach Calculator', description: 'Campaign conversion rates', icon: 'Calculator' },
];

function QuickToolsMenu() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const menuRef = useRef(null);

  useEffect(() => {
    const closeOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setOpen(false);
    };
    const closeEscape = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
    };
  }, []);

  return (
    <div ref={menuRef} className="relative">
      <button type="button" className="btn btn-ghost px-2.5" onClick={() => setOpen((value) => !value)} aria-label="Open quick tools" aria-expanded={open} aria-haspopup="menu" title="Quick tools">
        <Icons.Wrench className="h-4 w-4" />
      </button>
      {open && (
        <div className="card absolute right-0 z-[65] mt-2 w-[min(18rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl p-2 shadow-2xl" role="menu" aria-label="Quick tools">
          <div className="px-3 pb-2 pt-1"><p className="text-sm font-extrabold">Quick tools</p><p className="mt-0.5 text-[11px] text-muted">Jump straight into a tool.</p></div>
          <div className="space-y-1">
            {QUICK_TOOLS.map((tool) => {
              const Icon = Icons[tool.icon] || Icons.Wrench;
              return (
                <button key={tool.id} type="button" role="menuitem" onClick={() => { setOpen(false); navigate('/tools', { state: { openToolId: tool.id } }); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-sunken">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Icon className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-xs font-extrabold">{tool.label}</span><span className="mt-0.5 block truncate text-[10px] text-muted">{tool.description}</span></span>
                  <Icons.ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted" />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const COLLAPSE_KEY = 'zarrar.sidebar.collapsed';
const readCollapsed = () => { try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; } };
const isTyping = (target) => /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '') || Boolean(target?.isContentEditable);
const FILL_ROUTES = ['/team-chat', '/materials'];
const prettyKey = (k) => k.toUpperCase();

/** One floating tooltip for the whole rail (a per-item tooltip would be clipped by the scrolling nav). */
function useRailTip() {
  const [tip, setTip] = useState(null);
  const show = useCallback((event, content) => {
    const r = event.currentTarget.getBoundingClientRect();
    setTip({ top: r.top + r.height / 2, left: r.right + 10, ...content });
  }, []);
  const hide = useCallback(() => setTip(null), []);
  return { tip, show, hide };
}

function ShortcutGuide({ items, style }) {
  const rows = [...items.map((n) => [n.label, ['G', prettyKey(n.key)]]), ['Global search', ['Ctrl', 'K']], ['Toggle sidebar', ['[']], ['Focus Mode', ['F']]];
  return (
    <div role="tooltip" id="shortcut-guide" style={style} className="fixed z-[90] w-60 rounded-lg border border-line bg-surface p-3 shadow-pop">
      <p className="text-xs font-extrabold">Keyboard shortcuts</p>
      <p className="mb-2 mt-0.5 text-[11px] text-muted">Press G, then the letter. Ignored while typing.</p>
      <ul className="space-y-1">
        {rows.map(([label, keys]) => (
          <li key={label} className="flex items-center justify-between gap-3 text-xs"><span className="truncate text-ink/85">{label}</span><span className="flex shrink-0 gap-1">{keys.map((k, i) => <kbd key={i} className="kbd">{k}</kbd>)}</span></li>
        ))}
      </ul>
    </div>
  );
}

function LayoutShell() {
  const { user, role, logout } = useAuth();
  const { dark, toggle } = useTheme();
  const { unreadCount } = useChatNotifications();
  const location = useLocation();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const [collapsedPref, setCollapsedPref] = useState(readCollapsed);
  const [focus, setFocus] = useState(false);
  const [pending, setPending] = useState(false);
  const [guide, setGuide] = useState(null);
  const { tip, show, hide } = useRailTip();
  const items = useMemo(() => NAV.filter((n) => n.roles.includes(role)), [role]);
  const isFill = FILL_ROUTES.some((r) => location.pathname === r || location.pathname.startsWith(`${r}/`));
  const collapsed = collapsedPref || focus; // Focus Mode always keeps the narrow icon rail
  const gRef = useRef(0);

  const toggleCollapsed = useCallback(() => {
    setCollapsedPref((v) => { const next = !v; try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch { /* preference is optional */ } return next; });
  }, []);
  const toggleFocus = useCallback(() => setFocus((v) => !v), []);

  // Browser tab title follows the page, so several open CRM tabs are easy to tell apart.
  useEffect(() => {
    const here = [...NAV].sort((a, b) => b.to.length - a.to.length).find((n) => (n.to === '/' ? location.pathname === '/' : location.pathname.startsWith(n.to)));
    const baseTitle = `${here ? here.label : 'ZARRAR CRM'} · ZARRAR CRM`;
    document.title = buildTabTitle(baseTitle, unreadCount);
  }, [location.pathname, unreadCount]);
  useEffect(() => { setMenu(false); hide(); }, [location.pathname, hide]);

  // Two-step navigation (G then a letter), F = Focus Mode, [ = sidebar, Esc = leave Focus Mode.
  useEffect(() => {
    let timer;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.key === 'Escape') {
        if (focus && !e.defaultPrevented && !document.querySelector('[role="dialog"]') && !isTyping(e.target)) { setFocus(false); }
        return;
      }
      if (isTyping(e.target) || document.querySelector('[role="dialog"]')) return;
      const k = e.key.toLowerCase();
      if (gRef.current && Date.now() - gRef.current < 1600) {
        gRef.current = 0; setPending(false); clearTimeout(timer);
        const target = items.find((n) => n.key === k);
        if (target) { e.preventDefault(); navigate(target.to); }
        return;
      }
      if (k === 'g') { gRef.current = Date.now(); setPending(true); clearTimeout(timer); timer = setTimeout(() => { gRef.current = 0; setPending(false); }, 1600); return; }
      if (k === 'f' && !e.shiftKey) { e.preventDefault(); setFocus((v) => !v); }
      if (k === '[') { e.preventDefault(); toggleCollapsed(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); clearTimeout(timer); };
  }, [items, navigate, focus, toggleCollapsed]);

  const shell = useMemo(() => ({ focus, collapsed, toggleFocus, setFocus }), [focus, collapsed, toggleFocus]);

  const brand = (compact) => (
    <div className={`flex h-12 shrink-0 items-center gap-2.5 ${compact ? 'justify-center' : 'px-4'}`}>
      <div className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-[#F4B942] text-[13px] font-black text-[#0E1A2B]">Z</div>
      {!compact && <div className="min-w-0"><p className="text-[13px] font-extrabold leading-none tracking-wide text-white">ZARRAR</p><p className="mt-0.5 text-[10px] text-white/50">Business CRM</p></div>}
    </div>
  );

  const renderLinks = (compact, closeMenu) => (
    <nav className={`flex min-h-0 flex-1 flex-col gap-px overflow-y-auto ${compact ? 'items-center px-2' : 'px-2.5'} pb-2`} aria-label="Main">
      {items.map((n, i) => {
        const Icon = Icons[n.icon] || Icons.Circle;
        const label = n.to === '/' && !isManager(role) ? 'My Dashboard' : n.label;
        const firstOfGroup = i > 0 && items[i - 1].group !== n.group;
        const badge = n.to === '/team-chat' && unreadCount > 0 ? (unreadCount > 99 ? '99+' : unreadCount) : null;
        return (
          <div key={n.to} className={`contents`}>
            {firstOfGroup && (compact ? <span className="my-1.5 h-px w-6 bg-white/10" aria-hidden="true" /> : <p className="mb-0.5 mt-3 px-2.5 text-[10px] font-extrabold uppercase tracking-[0.12em] text-white/35">{n.group}</p>)}
            {i === 0 && !compact && null}
            <NavLink
              to={n.to} end={n.to === '/'} onClick={closeMenu}
              aria-label={compact ? `${label}${badge ? `, ${badge} unread` : ''}` : undefined}
              onMouseEnter={compact ? (e) => show(e, { label, keys: ['G', prettyKey(n.key)] }) : undefined}
              onFocus={compact ? (e) => show(e, { label, keys: ['G', prettyKey(n.key)] }) : undefined}
              onMouseLeave={compact ? hide : undefined} onBlur={compact ? hide : undefined}
              className={({ isActive }) => `group relative flex items-center rounded-md text-[13px] font-semibold transition-colors ${compact ? 'h-9 w-9 justify-center' : 'h-8 gap-2.5 px-2.5'} ${isActive ? 'bg-white/[0.14] text-white' : 'text-white/65 hover:bg-white/[0.08] hover:text-white'}`}
            >
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute -left-2.5 top-1.5 h-5 w-[3px] rounded-r bg-[#F4B942]" aria-hidden="true" />}
                  <Icon className="h-[17px] w-[17px] shrink-0" />
                  {!compact && <span className="min-w-0 flex-1 truncate">{label}</span>}
                  {!compact && <kbd className="hidden rounded border border-white/15 px-1 text-[9px] font-bold text-white/45 group-hover:inline-block">G {prettyKey(n.key)}</kbd>}
                  {badge && (compact
                    ? <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-[#F16B57] px-1 text-[9px] font-extrabold leading-4 text-white">{badge}</span>
                    : <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#F16B57] px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-white group-hover:hidden">{badge}</span>)}
                </>
              )}
            </NavLink>
          </div>
        );
      })}
    </nav>
  );

  const guideProps = {
    onMouseEnter: (e) => { const r = e.currentTarget.getBoundingClientRect(); setGuide({ left: Math.min(r.right + 10, window.innerWidth - 250), bottom: Math.max(8, window.innerHeight - r.bottom - 4) }); },
    onFocus: (e) => { const r = e.currentTarget.getBoundingClientRect(); setGuide({ left: Math.min(r.right + 10, window.innerWidth - 250), bottom: Math.max(8, window.innerHeight - r.bottom - 4) }); },
    onMouseLeave: () => setGuide(null), onBlur: () => setGuide(null),
  };

  const footer = (compact) => (
    <div className={`flex shrink-0 flex-col gap-1 border-t border-white/10 pt-2 ${compact ? 'items-center px-2' : 'px-2.5'}`}>
      {focus && (
        <button type="button" onClick={() => setFocus(false)} aria-label="Exit Focus Mode (Esc)"
          onMouseEnter={(e) => show(e, { label: 'Exit Focus Mode', keys: ['Esc'] })} onMouseLeave={hide} onFocus={(e) => show(e, { label: 'Exit Focus Mode', keys: ['Esc'] })} onBlur={hide}
          className="grid h-9 w-9 place-items-center rounded-md bg-[#F4B942] text-[#0E1A2B] transition hover:brightness-95"><Icons.Minimize2 className="h-4 w-4" /></button>
      )}
      <button type="button" onClick={toggleCollapsed} disabled={focus} aria-expanded={!collapsed} aria-describedby="shortcut-guide" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        {...guideProps}
        className={`flex items-center rounded-md text-[13px] font-semibold text-white/55 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-40 ${compact ? 'h-9 w-9 justify-center' : 'h-8 gap-2.5 px-2.5'}`}>
        {collapsed ? <Icons.PanelLeftOpen className="h-[17px] w-[17px]" /> : <Icons.PanelLeftClose className="h-[17px] w-[17px]" />}
        {!compact && <><span className="flex-1 text-left">Collapse</span><kbd className="rounded border border-white/15 px-1 text-[9px] font-bold text-white/45">[</kbd></>}
      </button>
      <NavLink to="/settings" aria-label="Open settings" onMouseEnter={compact ? (e) => show(e, { label: `${user.name} · ${ROLES[role].label}` }) : undefined} onMouseLeave={compact ? hide : undefined}
        className={`flex items-center rounded-md transition-colors hover:bg-white/[0.08] ${compact ? 'h-9 w-9 justify-center' : 'gap-2.5 px-2 py-1.5'}`}>
        <Avatar id={user.$id} size="sm" />
        {!compact && <span className="min-w-0 text-xs"><span className="block truncate font-semibold text-white/85">{user.name}</span><span className="block text-[11px] text-white/50">{ROLES[role].label}</span></span>}
      </NavLink>
    </div>
  );

  return (
    <ShellContext.Provider value={shell}>
      <div className="flex h-full" style={{ height: '100dvh' }}>
        <a href="#main" className="skip-link">Skip to content</a>
        <aside className={`hidden shrink-0 flex-col bg-side pb-2 transition-[width] duration-150 lg:flex ${collapsed ? 'w-14' : 'w-56'}`} aria-label="Sidebar">
          {brand(collapsed)}
          {renderLinks(collapsed, undefined)}
          {footer(collapsed)}
        </aside>

        {menu && (
          <div className="fixed inset-0 z-50 lg:hidden" onClick={() => setMenu(false)}>
            <div className="absolute inset-0 bg-black/50" />
            <aside className="page-enter relative flex h-full w-64 max-w-[85vw] flex-col bg-side pb-2" onClick={(e) => e.stopPropagation()}>
              {brand(false)}
              {renderLinks(false, () => setMenu(false))}
              <div className="px-2.5 pt-2">
                <NavLink to="/settings" className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-white/[0.08]"><Avatar id={user.$id} size="sm" /><span className="min-w-0 text-xs"><span className="block truncate font-semibold text-white/85">{user.name}</span><span className="block text-[11px] text-white/50">{ROLES[role].label}</span></span></NavLink>
              </div>
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className={`h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 lg:px-5 ${focus ? 'flex lg:hidden' : 'flex'}`}>
            <button className="btn btn-ghost px-2 lg:hidden" onClick={() => setMenu(true)} aria-label="Open menu"><Icons.Menu className="h-4 w-4" /></button>
            {role !== 'developer' && !focus && <GlobalSearch />}
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <NotificationCenter userId={user.$id} />
              <div className="hidden sm:block"><QuickToolsMenu /></div>
              <button className="btn btn-ghost hidden px-2.5 lg:inline-flex" onClick={toggleFocus} aria-label="Enter Focus Mode (F)" title="Focus Mode (F)"><Icons.Maximize2 className="h-4 w-4" /></button>
              <button className="btn btn-ghost px-2.5" onClick={toggle} aria-label="Toggle dark mode" title="Toggle theme">
                {dark ? <Icons.Sun className="h-4 w-4" /> : <Icons.Moon className="h-4 w-4" />}
              </button>
              <button className="btn btn-ghost px-2.5 sm:px-3" onClick={logout} title="Sign out"><Icons.LogOut className="h-4 w-4" /> <span className="hidden xl:inline">Sign out</span></button>
            </div>
          </header>
          <main
            id="main"
            tabIndex={-1}
            className={isFill
              ? `flex min-h-0 flex-1 overflow-hidden outline-none ${focus ? 'p-0' : 'p-2 lg:p-3'}`
              : `flex-1 overflow-y-auto outline-none ${focus ? 'px-4 py-3 lg:px-6' : 'px-3 py-4 lg:px-5'}`}
          >
            <div key={location.pathname} className={isFill ? 'page-enter h-full min-h-0 w-full max-w-none' : `page-enter mx-auto ${focus ? 'max-w-none' : 'max-w-[1440px]'}`}>
              <PageErrorBoundary key={location.pathname}><Outlet /></PageErrorBoundary>
            </div>
          </main>
        </div>

        {tip && (
          <div role="tooltip" style={{ top: tip.top, left: tip.left, transform: 'translateY(-50%)' }} className="pointer-events-none fixed z-[90] flex items-center gap-2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-xs font-semibold text-bg shadow-pop">
            {tip.label}{tip.keys && <span className="flex gap-1">{tip.keys.map((k, i) => <kbd key={i} className="rounded border border-bg/30 px-1 text-[10px] font-bold opacity-80">{k}</kbd>)}</span>}
          </div>
        )}
        {guide && <ShortcutGuide items={items} style={{ left: guide.left, bottom: guide.bottom }} />}
        {pending && <div role="status" className="fixed bottom-4 left-1/2 z-[90] -translate-x-1/2 rounded-lg bg-ink px-3 py-2 text-xs font-semibold text-bg shadow-pop">Go to… <span className="opacity-70">{items.map((n) => prettyKey(n.key)).join(' · ')}</span></div>}
      </div>
    </ShellContext.Provider>
  );
}

export default function Layout() {
  return (
    <AnnouncementsProvider>
      <FinancialDataProvider>
        <LayoutShell />
        <DashboardClosingToasts />
      </FinancialDataProvider>
    </AnnouncementsProvider>
  );
}
