import { useEffect, useMemo, useRef, useState } from 'react';
import { File, FileSpreadsheet, Paperclip, Send, Smile, Table2, UploadCloud, X } from 'lucide-react';
import { validateChatFile } from '../../lib/chat';
import { formatFileSizeShort as formatChatFileSize } from '../../lib/chatFileValidation';
import { MAX_CHAT_MESSAGE_HTML, MAX_CHAT_MESSAGE_TEXT, escapeHtml, isRichTextEmpty, plainTextFromRichHtml, sanitizeRichTextHtml } from '../../lib/chatRichText';
import { spreadsheetPlainText, spreadsheetRowsToHtml } from '../../lib/chatSpreadsheet';
import SpreadsheetPasteModal from './SpreadsheetPasteModal';

const EMOJIS = ['😀', '😂', '😊', '😉', '😍', '🤔', '😅', '🙌', '👍', '👏', '🙏', '🔥', '🎉', '✅', '❤️', '👀', '💡', '🤝', '📎', '🚀'];
const COUNTER_AT = 0.8;

function composeMessageHtml(text, tables) {
  const body = String(text || '').trim()
    ? `<p>${escapeHtml(String(text).trim()).replace(/\r\n?/g, '\n').replace(/\n/g, '<br>')}</p>`
    : '';
  const tableHtml = tables.map((table) => spreadsheetRowsToHtml(table.rows, table.firstRowIsHeader)).join('');
  return sanitizeRichTextHtml(body + tableHtml);
}

function Chip({ icon: Icon, tone = 'text-accent', title, meta, onRemove, removeLabel }) {
  return (
    <span className="flex max-w-full items-center gap-2 rounded-md border border-line bg-sunken/70 py-1 pl-1.5 pr-1 text-xs">
      <span className={`grid h-6 w-6 shrink-0 place-items-center rounded bg-surface ${tone}`}><Icon className="h-3.5 w-3.5"/></span>
      <span className="min-w-0"><span className="block max-w-[200px] truncate text-xs font-bold leading-4" title={title}>{title}</span><span className="block text-[10px] leading-3 text-muted">{meta}</span></span>
      <button type="button" className="grid h-6 w-6 place-items-center rounded text-muted hover:bg-surface hover:text-bad" onClick={onRemove} aria-label={removeLabel}><X className="h-3.5 w-3.5"/></button>
    </span>
  );
}

export default function MessageComposer({ disabled, onSend, replyTo, onCancelReply, uploading = false }) {
  const [content, setContent] = useState('');
  const [tables, setTables] = useState([]);
  const [spreadsheetOpen, setSpreadsheetOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [files, setFiles] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef(null);
  const messageInput = useRef(null);
  const emojiRef = useRef(null);
  const plainText = useMemo(() => [content, ...tables.map((table) => spreadsheetPlainText(table.rows))].filter(Boolean).join('\n'), [content, tables]);
  const busy = disabled || uploading || sending;
  const canSend = !busy && (Boolean(content.trim()) || tables.length > 0 || files.length > 0);
  const totalBytes = files.reduce((total, file) => total + Number(file.size || 0), 0);
  const nearLimit = plainText.length >= MAX_CHAT_MESSAGE_TEXT * COUNTER_AT;

  useEffect(() => {
    if (!emojiOpen) return undefined;
    const close = (event) => { if (!emojiRef.current?.contains(event.target)) setEmojiOpen(false); };
    const esc = (event) => { if (event.key === 'Escape') { setEmojiOpen(false); messageInput.current?.focus(); } };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [emojiOpen]);

  const resize = (element) => {
    element.style.height = 'auto';
    const nextHeight = Math.min(Math.max(element.scrollHeight, 40), 160);
    element.style.height = `${nextHeight}px`;
    element.style.overflowY = element.scrollHeight > 160 ? 'auto' : 'hidden';
  };

  const addFiles = (incoming) => {
    setError('');
    const next = [...files];
    const seen = new Set(next.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
    for (const file of Array.from(incoming || [])) {
      const validation = validateChatFile(file);
      if (!validation.ok) { setError(validation.error); continue; }
      if (next.length >= 5) { setError('You can attach up to five files per message.'); break; }
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (!seen.has(key)) { next.push(file); seen.add(key); }
    }
    setFiles(next);
  };

  const insertTable = (table) => {
    if (tables.length >= 3) { setError('You can add up to three spreadsheet tables in one message.'); return; }
    setTables((current) => [...current, { ...table, id: `${Date.now()}-${current.length}` }]);
    setError('');
  };

  const insertEmoji = (emoji) => {
    const element = messageInput.current;
    if (!element) { setContent((value) => value + emoji); return; }
    const start = element.selectionStart ?? content.length;
    const end = element.selectionEnd ?? content.length;
    const next = `${content.slice(0, start)}${emoji}${content.slice(end)}`;
    if (next.length > MAX_CHAT_MESSAGE_TEXT) { setError(`Messages are limited to ${MAX_CHAT_MESSAGE_TEXT.toLocaleString()} text characters.`); return; }
    setContent(next);
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      element.focus();
      const caret = start + emoji.length;
      element.setSelectionRange(caret, caret);
      resize(element);
    });
  };

  const send = async () => {
    if (!canSend) return;
    setError('');
    const safeHtml = composeMessageHtml(content, tables);
    const safeText = plainTextFromRichHtml(safeHtml);
    if (safeText.length > MAX_CHAT_MESSAGE_TEXT) {
      setError(`Messages are limited to ${MAX_CHAT_MESSAGE_TEXT.toLocaleString()} text characters.`);
      return;
    }
    if (safeHtml.length > MAX_CHAT_MESSAGE_HTML) {
      setError('This message is too large. Remove some text or spreadsheet rows and try again.');
      return;
    }
    if (isRichTextEmpty(safeHtml) && !files.length) {
      setError('The message looks empty. Type a message or insert a data table before sending.');
      return;
    }
    setSending(true);
    try {
      await onSend({ content: safeHtml, files });
      setContent('');
      if (messageInput.current) { messageInput.current.style.height = '40px'; messageInput.current.style.overflowY = 'hidden'; }
      setTables([]);
      setFiles([]);
      onCancelReply?.();
    } catch (issue) {
      setError(issue.message || 'Message could not be sent.');
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
    if (event.key === 'Escape' && replyTo) onCancelReply?.();
  };

  const toolBtn = 'grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-sunken hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent';

  return (
    <div
      className={`team-chat-composer relative shrink-0 px-3 pb-2 pt-1 ${dragging ? 'is-dragging' : ''}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
      onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files); }}
    >
      {dragging && <div className="pointer-events-none absolute inset-1 z-20 grid place-items-center rounded-lg border-2 border-dashed border-accent bg-accent/10 text-accent"><div className="text-center"><UploadCloud className="mx-auto h-6 w-6"/><p className="mt-1 text-xs font-bold">Drop files to attach</p></div></div>}

      <div className={`rounded-lg border bg-surface transition-colors focus-within:border-accent/70 focus-within:ring-2 focus-within:ring-accent/20 ${error ? 'border-bad/60' : 'border-line'}`}>
        {replyTo && (
          <div className="flex items-center justify-between gap-2 rounded-t-lg border-b border-line bg-accent/5 px-3 py-1.5 text-xs">
            <span className="min-w-0 truncate"><strong>Replying to {replyTo.sender?.display_name || 'message'}</strong> <span className="text-muted">· {plainTextFromRichHtml(replyTo.content) || 'Attachment'}</span></span>
            <button type="button" className="grid h-5 w-5 place-items-center rounded text-muted hover:bg-sunken hover:text-ink" onClick={onCancelReply} aria-label="Cancel reply"><X className="h-3.5 w-3.5"/></button>
          </div>
        )}

        {(files.length > 0 || tables.length > 0) && (
          <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto border-b border-line px-2 py-1.5">
            {files.map((file, index) => <Chip key={`${file.name}-${index}`} icon={File} title={file.name} meta={`${formatChatFileSize(file.size)} · original file`} removeLabel={`Remove ${file.name}`} onRemove={() => setFiles((list) => list.filter((_, i) => i !== index))}/>)}
            {tables.map((table) => <Chip key={table.id} icon={FileSpreadsheet} tone="text-good" title="Spreadsheet table" meta={`${table.rows.length} rows · ${table.rows[0]?.length || 0} cols`} removeLabel="Remove spreadsheet table" onRemove={() => setTables((current) => current.filter((item) => item.id !== table.id))}/>)}
          </div>
        )}

        <input ref={fileInput} type="file" multiple className="hidden" onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }}/>

        <div className="flex items-end gap-0.5 px-1 py-1">
          <button type="button" className={toolBtn} onClick={() => fileInput.current?.click()} disabled={busy} aria-label="Attach files" title="Attach files"><Paperclip className="h-4 w-4"/></button>
          <button type="button" className={toolBtn} onClick={() => setSpreadsheetOpen(true)} disabled={busy || tables.length >= 3} aria-label="Insert spreadsheet table" title="Paste a table copied from Google Sheets or Excel"><Table2 className="h-4 w-4"/></button>
          <label className="sr-only" htmlFor="team-chat-message-input">Write a message</label>
          <textarea
            ref={messageInput}
            id="team-chat-message-input"
            className="chat-message-textarea"
            rows={1}
            value={content}
            onChange={(event) => { setContent(event.currentTarget.value); setError(''); resize(event.currentTarget); }}
            onKeyDown={onKeyDown}
            disabled={busy}
            placeholder={dragging ? 'Drop files to attach…' : 'Write a message…'}
            aria-label="Message text"
            maxLength={MAX_CHAT_MESSAGE_TEXT}
            spellCheck="true"
          />
          <div className="relative" ref={emojiRef}>
            <button type="button" className={toolBtn} onClick={() => setEmojiOpen((open) => !open)} disabled={busy} aria-label="Insert emoji" aria-expanded={emojiOpen} title="Emoji"><Smile className="h-4 w-4"/></button>
            {emojiOpen && (
              <div className="absolute bottom-full right-0 z-30 mb-2 grid w-[220px] grid-cols-5 gap-0.5 rounded-lg border border-line bg-surface p-1.5 shadow-pop" role="dialog" aria-label="Emoji picker">
                {EMOJIS.map((emoji) => <button key={emoji} type="button" className="grid h-9 place-items-center rounded text-lg hover:bg-sunken" onClick={() => insertEmoji(emoji)} aria-label={`Insert ${emoji}`}>{emoji}</button>)}
              </div>
            )}
          </div>
          <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-accent text-white transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted dark:text-bg" onClick={send} disabled={!canSend} aria-label="Send message" title="Send (Enter)">
            {sending || uploading ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"/> : <Send className="h-4 w-4"/>}
          </button>
        </div>
      </div>

      <div className="mt-1 flex min-h-4 items-center justify-between gap-2 px-1 text-[10px] text-muted">
        {error
          ? <p className="min-w-0 truncate font-semibold text-bad" role="alert" title={error}>{error}</p>
          : <span className="min-w-0 truncate"><kbd className="kbd">Enter</kbd> send · <kbd className="kbd">Shift</kbd>+<kbd className="kbd">Enter</kbd> new line · drop files to attach</span>}
        <span className="shrink-0 tabular-nums">
          {files.length > 0 && <>{files.length}/5 files · {formatChatFileSize(totalBytes)}{nearLimit ? ' · ' : ''}</>}
          {nearLimit && <span className={plainText.length >= MAX_CHAT_MESSAGE_TEXT ? 'font-bold text-bad' : ''}>{plainText.length.toLocaleString()} / {MAX_CHAT_MESSAGE_TEXT.toLocaleString()}</span>}
        </span>
      </div>

      <SpreadsheetPasteModal open={spreadsheetOpen} onClose={() => setSpreadsheetOpen(false)} onInsert={insertTable}/>
    </div>
  );
}
