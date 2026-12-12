import { useMemo, useState } from 'react';
import { BellOff, Inbox, Plus, Search, Users, X } from 'lucide-react';
import Avatar from '../Avatar';
import { plainTextFromRichHtml } from '../../lib/chatRichText';

function preview(conversation) {
  const message = conversation.last_message;
  if (!message) return 'No messages yet';
  if (message.deleted_at) return 'Message deleted';
  return plainTextFromRichHtml(message.content || '').replace(/\s+/g, ' ').trim() || '📎 Attachment';
}
function stamp(value) {
  if (!value) return '';
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (Date.now() - date.getTime() < 6 * 86400000) return date.toLocaleDateString([], { weekday: 'short' });
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
const isMuted = (item) => Boolean(item.muted_until && Date.parse(item.muted_until) > Date.now());

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'direct', label: 'Direct' },
  { id: 'group', label: 'Groups' },
];

export default function ConversationList({ conversations, selectedId, onSelect, onNew, loading, headerActions }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const counts = useMemo(() => ({
    all: conversations.length,
    unread: conversations.filter((item) => Number(item.unread_count) > 0).length,
    direct: conversations.filter((item) => item.type === 'direct').length,
    group: conversations.filter((item) => item.type === 'group').length,
  }), [conversations]);
  const filtered = useMemo(() => conversations.filter((item) => {
    const matchesSearch = `${item.title || ''} ${preview(item)}`.toLowerCase().includes(search.trim().toLowerCase());
    const matchesFilter = filter === 'all'
      || (filter === 'unread' && Number(item.unread_count) > 0)
      || (filter === 'direct' && item.type === 'direct')
      || (filter === 'group' && item.type === 'group');
    return matchesSearch && matchesFilter;
  }), [conversations, filter, search]);
  const directs = filtered.filter((item) => item.type === 'direct');
  const groups = filtered.filter((item) => item.type === 'group');
  const unreadTotal = conversations.reduce((sum, item) => sum + Math.max(0, Number(item.unread_count) || 0), 0);

  return (
    <aside className="team-chat-list flex min-h-0 min-w-0 flex-1 flex-col bg-surface" aria-label="Conversations">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
        <h2 className="text-sm font-extrabold">Messages</h2>
        {unreadTotal > 0 && <span className="rounded-full bg-accent/15 px-1.5 text-[11px] font-bold text-accent">{unreadTotal > 99 ? '99+' : unreadTotal}</span>}
        <div className="ml-auto flex items-center gap-0.5">
          {headerActions}
          <button type="button" className="grid h-8 w-8 place-items-center rounded-md bg-accent text-white transition-colors hover:bg-accent/90 dark:text-bg" onClick={onNew} title="New message" aria-label="New message"><Plus className="h-4 w-4"/></button>
        </div>
      </div>
      <div className="space-y-2 border-b border-line px-3 py-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-[9px] h-3.5 w-3.5 text-muted"/>
          <input type="search" className="input h-8 pl-8 pr-7 text-[13px]" placeholder="Find a conversation" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search conversations"/>
          {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded text-muted hover:bg-sunken"><X className="h-3 w-3"/></button>}
        </div>
        <div className="flex items-center gap-1 overflow-x-auto" role="group" aria-label="Filter conversations">
          {FILTERS.map((item) => (
            <button key={item.id} type="button" onClick={() => setFilter(item.id)} aria-pressed={filter === item.id}
              className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors ${filter === item.id ? 'bg-accent/12 text-accent' : 'text-muted hover:bg-sunken hover:text-ink'}`}>
              {item.label}<span className="text-[10px] tabular-nums opacity-70">{counts[item.id]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
        {loading && <div className="space-y-1.5 p-1.5">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-11"/>)}</div>}
        {!loading && filtered.length === 0 && (
          <div className="flex flex-col items-center px-5 py-10 text-center">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-sunken text-muted"><Inbox className="h-5 w-5"/></span>
            <p className="mt-3 text-sm font-bold">{search ? 'No matching conversations' : filter === 'unread' ? 'You’re all caught up' : 'No conversations yet'}</p>
            <p className="mt-1 max-w-[220px] text-xs leading-5 text-muted">{search ? 'Try another name or keyword.' : filter === 'unread' ? 'New messages will show up here.' : 'Start a direct message or a group with your team.'}</p>
            {!search && filter === 'all' && <button className="btn btn-primary btn-sm mt-3" type="button" onClick={onNew}><Plus className="h-3.5 w-3.5"/> New message</button>}
          </div>
        )}
        {!loading && directs.length > 0 && (
          <section aria-label="Direct messages" className="mb-2">
            <p className="px-2 pb-1 pt-0.5 text-[11px] font-bold uppercase tracking-wider text-muted">Direct messages <span className="font-semibold opacity-70">· {directs.length}</span></p>
            <div className="space-y-px">{directs.map((item) => <ConversationRow key={item.id} item={item} selected={selectedId === item.id} onSelect={onSelect}/>)}</div>
          </section>
        )}
        {!loading && groups.length > 0 && (
          <section aria-label="Group messages">
            <p className="px-2 pb-1 pt-0.5 text-[11px] font-bold uppercase tracking-wider text-muted">Group messages <span className="font-semibold opacity-70">· {groups.length}</span></p>
            <div className="space-y-px">{groups.map((item) => <ConversationRow key={item.id} item={item} selected={selectedId === item.id} onSelect={onSelect}/>)}</div>
          </section>
        )}
      </div>
    </aside>
  );
}

function ConversationRow({ item, selected, onSelect }) {
  const last = item.last_message;
  const isGroup = item.type === 'group';
  const unread = Math.max(0, Number(item.unread_count) || 0);
  const muted = isMuted(item);
  return (
    <button
      type="button" onClick={() => onSelect(item.id)} aria-current={selected ? 'page' : undefined}
      className={`group flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors ${selected ? 'bg-accent/12' : 'hover:bg-sunken'}`}
    >
      {isGroup
        ? <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent/12 text-accent"><Users className="h-4 w-4"/></span>
        : <Avatar id={item.other?.appwrite_user_id || item.other?.id || item.id} size="md" className="!h-8 !w-8 !text-base"/>}
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className={`truncate text-[13px] ${unread > 0 ? 'font-extrabold text-ink' : selected ? 'font-bold text-accent' : 'font-semibold text-ink'}`}>{item.title}</span>
          <span className={`flex shrink-0 items-center gap-1 text-[10px] tabular-nums ${unread > 0 ? 'font-bold text-accent' : 'text-muted'}`}>{muted && <BellOff className="h-3 w-3" aria-label="Muted"/>}{stamp(last?.created_at || item.last_message_at)}</span>
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className={`min-w-0 truncate text-xs ${unread > 0 ? 'font-semibold text-ink/80' : 'text-muted'}`}>{preview(item)}</span>
          {unread > 0 && <span className={`inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-extrabold text-white ${muted ? 'bg-muted' : 'bg-accent'} dark:text-bg`}>{unread > 99 ? '99+' : unread}</span>}
        </span>
      </span>
    </button>
  );
}
