import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, MessageSquare, Pencil, Reply, SmilePlus, Trash2 } from 'lucide-react';
import Avatar from '../Avatar';
import RankTag from '../RankBadge';
import AttachmentPreview from './AttachmentPreview';
import RichTextEditor from './RichTextEditor';
import RichTextContent from './RichTextContent';
import { plainTextFromRichHtml, sanitizeRichTextHtml } from '../../lib/chatRichText';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '🙏', '👀'];
const GROUP_WINDOW_MS = 5 * 60 * 1000;
function sameDay(a, b) { return new Date(a).toDateString() === new Date(b).toDateString(); }
function dayLabel(value) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}
function clock(value) { return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
const toolBtn = 'grid h-7 w-7 place-items-center rounded text-muted transition-colors hover:bg-sunken hover:text-ink focus-visible:bg-sunken';

export default function MessageList({ messages, profileId, scrollRef, loading, hasMore, onLoadOlder, onReply, onEdit, onDelete, onReact, onImageClick, isGroupAdmin = false, onBottomChange }) {
  const [editingId, setEditingId] = useState('');
  const [editValue, setEditValue] = useState('');
  const [reactionFor, setReactionFor] = useState('');
  const [activeRow, setActiveRow] = useState('');
  const popRef = useRef(null);
  const byId = useMemo(() => new Map(messages.map((message) => [message.id, message])), [messages]);

  useEffect(() => {
    if (!reactionFor) return undefined;
    const close = (event) => { if (!popRef.current?.contains(event.target)) setReactionFor(''); };
    const esc = (event) => { if (event.key === 'Escape') setReactionFor(''); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [reactionFor]);

  const onScroll = (event) => {
    const element = event.currentTarget;
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 90;
    onBottomChange?.(atBottom);
    if (element.scrollTop < 50 && hasMore && !loading) onLoadOlder();
  };
  const startEdit = (message) => { setEditingId(message.id); setEditValue(message.content || ''); setReactionFor(''); };
  const saveEdit = async (message) => { await onEdit(message.id, editValue); setEditingId(''); };
  const copy = async (message) => {
    let plain = '';
    try {
      const html = sanitizeRichTextHtml(message.content || '');
      plain = plainTextFromRichHtml(html);
      if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' }),
        })]);
      } else await navigator.clipboard.writeText(plain);
    } catch { try { await navigator.clipboard?.writeText(plain); } catch { /* clipboard may be unavailable */ } }
    setReactionFor('');
  };
  const remove = async (message) => {
    if (!window.confirm('Delete this message and its attachments?')) return;
    await onDelete(message); setReactionFor('');
  };

  return (
    <div ref={scrollRef} onScroll={onScroll} className="team-chat-message-list min-h-0 flex-1 overflow-y-auto py-3" aria-label="Message history">
      {loading && messages.length === 0 && (
        <div className="space-y-4 px-4 py-4">{[0, 1, 2, 3].map((i) => <div key={i} className="flex gap-3"><div className="skeleton h-9 w-9 rounded-full"/><div className="flex-1 space-y-2"><div className="skeleton h-3 w-32"/><div className="skeleton h-4 w-2/3"/></div></div>)}</div>
      )}
      {hasMore && messages.length > 0 && <div className="pb-2 text-center"><button type="button" className="btn btn-ghost btn-sm" onClick={onLoadOlder} disabled={loading}>{loading ? 'Loading earlier messages…' : 'Load earlier messages'}</button></div>}
      {!loading && messages.length === 0 && (
        <div className="grid h-full min-h-60 place-items-center px-6 text-center">
          <div className="max-w-xs">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-accent/10 text-accent"><MessageSquare className="h-6 w-6"/></span>
            <h3 className="mt-3 text-sm font-extrabold">No messages yet</h3>
            <p className="mt-1 text-xs leading-5 text-muted">Say hello, share a file or paste a table to get the conversation going.</p>
          </div>
        </div>
      )}
      {messages.map((message, index) => {
        const own = message.sender_id === profileId;
        const previous = messages[index - 1];
        const next = messages[index + 1];
        const newDay = !previous || !sameDay(previous.created_at, message.created_at);
        const grouped = Boolean(previous) && previous.sender_id === message.sender_id && !newDay && !previous.deleted_at === !message.deleted_at
          && (new Date(message.created_at) - new Date(previous.created_at) < GROUP_WINDOW_MS) && !message.reply_to_message_id;
        const nextGrouped = next && next.sender_id === message.sender_id && sameDay(next.created_at, message.created_at) && (new Date(next.created_at) - new Date(message.created_at) < GROUP_WINDOW_MS);
        const canEdit = own && !message.deleted_at && Date.now() - new Date(message.created_at).getTime() <= 15 * 60 * 1000;
        const reply = message.reply_to_message_id ? byId.get(message.reply_to_message_id) : null;
        const reactions = new Map();
        (message.reactions || []).forEach((reaction) => {
          const item = reactions.get(reaction.emoji) || { count: 0, mine: false };
          item.count += 1; item.mine = item.mine || reaction.profile_id === profileId; reactions.set(reaction.emoji, item);
        });
        const name = message.sender?.display_name || 'Employee';
        const editing = editingId === message.id;
        return (
          <div key={message.id} id={`chat-message-${message.id}`} className="w-full">
            {newDay && (
              <div className="my-3 flex items-center gap-3 px-4" role="separator" aria-label={dayLabel(message.created_at)}>
                <span className="h-px flex-1 bg-line"/><span className="text-[11px] font-bold text-muted">{dayLabel(message.created_at)}</span><span className="h-px flex-1 bg-line"/>
              </div>
            )}
            <div onClick={(event) => {
              if (event.target.closest('a,button,input,textarea,[contenteditable],[role=toolbar]')) return;
              if (typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches) setActiveRow((current) => (current === message.id ? '' : message.id));
            }} className={`group relative flex gap-3 px-4 py-0.5 hover:bg-sunken/60 focus-within:bg-sunken/60 ${grouped ? '' : 'mt-2.5 pt-1'} ${editing ? 'bg-accent/5' : ''}`}>
              <div className="w-9 shrink-0 pt-0.5">
                {grouped
                  ? <time dateTime={message.created_at} className="invisible block pt-0.5 text-center text-[10px] tabular-nums text-muted group-hover:visible group-focus-within:visible">{clock(message.created_at).replace(/\s?(AM|PM)/i, '')}</time>
                  : <Avatar id={message.sender?.appwrite_user_id || message.sender?.id || message.sender_id} size="md" className="!h-9 !w-9 !text-lg"/>}
              </div>
              <div className="min-w-0 flex-1">
                {!grouped && (
                  <p className="flex items-baseline gap-2 leading-5">
                    <span className={`truncate text-[13px] font-extrabold ${own ? 'text-accent' : 'text-ink'}`}>{own ? `${name} (you)` : name}</span>
                    <RankTag id={message.sender?.appwrite_user_id || message.sender?.id || message.sender_id} className="self-center"/>
                    <time dateTime={message.created_at} className="shrink-0 text-[11px] text-muted" title={new Date(message.created_at).toLocaleString()}>{clock(message.created_at)}</time>
                    {message.edited_at && !message.deleted_at && <span className="text-[10px] text-muted">(edited)</span>}
                  </p>
                )}
                {reply && (
                  <div className="mb-1 flex min-w-0 items-center gap-1.5 border-l-2 border-accent/60 pl-2 text-xs text-muted">
                    <Reply className="h-3 w-3 shrink-0 scale-x-[-1]"/>
                    <span className="shrink-0 font-bold text-ink/80">{reply.sender?.display_name || 'Reply'}</span>
                    <span className="truncate">{reply.deleted_at ? 'Deleted message' : (plainTextFromRichHtml(reply.content) || 'Attachment')}</span>
                  </div>
                )}
                {editing ? (
                  <div className="max-w-3xl">
                    <RichTextEditor compact minHeight="72px" value={editValue} onChange={setEditValue} ariaLabel="Edit message"/>
                    <div className="mt-1.5 flex items-center justify-end gap-1.5">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingId('')}>Cancel</button>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => saveEdit(message)}><Check className="h-3.5 w-3.5"/>Save</button>
                    </div>
                  </div>
                ) : message.deleted_at ? (
                  <p className="text-[13px] italic text-muted">This message was deleted</p>
                ) : (
                  <>
                    {message.content?.trim()
                      ? <RichTextContent content={message.content} className="text-[14px] leading-[22px]"/>
                      : (!message.attachments?.length && <p className="text-[14px] leading-[22px]">Attachment</p>)}
                    {grouped && message.edited_at && <span className="ml-1 text-[10px] text-muted">(edited)</span>}
                  </>
                )}
                {!message.deleted_at && message.attachments?.map((attachment) => <AttachmentPreview key={attachment.id} attachment={attachment} onImageClick={onImageClick}/>)}
                {!message.deleted_at && reactions.size > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {[...reactions.entries()].map(([emoji, count]) => (
                      <button key={emoji} type="button" onClick={() => onReact(message.id, emoji, !count.mine)} aria-pressed={count.mine} aria-label={`${emoji} ${count.count} reaction${count.count > 1 ? 's' : ''}`}
                        className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs transition-colors ${count.mine ? 'border-accent/60 bg-accent/12 text-accent' : 'border-line bg-surface hover:border-muted'}`}>
                        <span>{emoji}</span><span className="font-bold tabular-nums">{count.count}</span>
                      </button>
                    ))}
                  </div>
                )}
                {nextGrouped && <span className="sr-only">More messages from {name} follow.</span>}
              </div>

              {!message.deleted_at && !editing && (
                <div className={`absolute -top-3.5 right-4 z-10 items-center gap-px rounded-md border border-line bg-surface p-0.5 shadow-pop focus-within:flex group-hover:flex ${reactionFor === message.id || activeRow === message.id ? 'flex' : 'hidden'}`} role="toolbar" aria-label="Message actions">
                  <button type="button" className={toolBtn} title="Reply" aria-label="Reply" onClick={() => onReply(message)}><Reply className="h-3.5 w-3.5"/></button>
                  <button type="button" className={toolBtn} title="Add reaction" aria-label="Add reaction" aria-expanded={reactionFor === message.id} onClick={() => setReactionFor(reactionFor === message.id ? '' : message.id)}><SmilePlus className="h-3.5 w-3.5"/></button>
                  <button type="button" className={toolBtn} title="Copy" aria-label="Copy message" onClick={() => copy(message)}><Copy className="h-3.5 w-3.5"/></button>
                  {canEdit && <button type="button" className={toolBtn} title="Edit" aria-label="Edit message" onClick={() => startEdit(message)}><Pencil className="h-3.5 w-3.5"/></button>}
                  {(own || isGroupAdmin) && <button type="button" className={`${toolBtn} hover:!text-bad`} title="Delete" aria-label="Delete message" onClick={() => remove(message)}><Trash2 className="h-3.5 w-3.5"/></button>}
                  {reactionFor === message.id && (
                    <div ref={popRef} className="absolute right-0 top-full z-20 mt-1 flex gap-0.5 rounded-md border border-line bg-surface p-1 shadow-pop">
                      {QUICK_REACTIONS.map((emoji) => <button key={emoji} type="button" className="grid h-8 w-8 place-items-center rounded text-base hover:bg-sunken" aria-label={`React ${emoji}`} onClick={() => { const current = reactions.get(emoji); onReact(message.id, emoji, !current?.mine); setReactionFor(''); }}>{emoji}</button>)}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
