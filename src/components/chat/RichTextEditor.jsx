import { useEffect, useRef, useState } from 'react';
import {
  Bold, Italic, Underline, Strikethrough, List, ListOrdered, Link2,
  Quote, Heading2, RemoveFormatting, Type, Smile,
} from 'lucide-react';
import { MAX_CHAT_MESSAGE_HTML, MAX_CHAT_MESSAGE_TEXT, isMarkdownTableText, markdownToRichHtml, plainTextFromRichHtml, sanitizeRichTextHtml } from '../../lib/chatRichText';

const EMOJIS = ['😀', '👍', '❤️', '😂', '🙏', '🔥', '🎉', '👀', '✅', '📎', '💡', '🤝'];

const TOOLS = [
  { command: 'bold', label: 'Bold', icon: Bold, shortcut: 'Ctrl+B' },
  { command: 'italic', label: 'Italic', icon: Italic, shortcut: 'Ctrl+I' },
  { command: 'underline', label: 'Underline', icon: Underline, shortcut: 'Ctrl+U' },
  { command: 'strikeThrough', label: 'Strikethrough', icon: Strikethrough },
  { separator: true },
  { command: 'insertUnorderedList', label: 'Bulleted list', icon: List },
  { command: 'insertOrderedList', label: 'Numbered list', icon: ListOrdered },
  { command: 'formatBlock', value: 'blockquote', label: 'Quote', icon: Quote },
  { command: 'formatBlock', value: 'h2', label: 'Heading', icon: Heading2 },
  { separator: true },
  { command: 'createLink', label: 'Insert link', icon: Link2 },
  { command: 'removeFormat', label: 'Clear formatting', icon: RemoveFormatting },
];

export default function RichTextEditor({
  value = '', onChange, onKeyDown, disabled = false, placeholder = 'Write a message…',
  compact = false, minHeight = '150px', maxHeight = '340px', ariaLabel = 'Message text',
}) {
  const editorRef = useRef(null);
  const lastValueRef = useRef(String(value || ''));
  const mountedRef = useRef(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const count = plainTextFromRichHtml(value).length;

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const next = sanitizeRichTextHtml(value || '');
    if (!mountedRef.current || (lastValueRef.current !== String(value || '') && (document.activeElement !== editor || !value))) {
      editor.innerHTML = next;
    }
    mountedRef.current = true;
    lastValueRef.current = String(value || '');
  }, [value]);

  const emitChange = () => {
    const editor = editorRef.current;
    if (!editor) return;
    let html = sanitizeRichTextHtml(editor.innerHTML);
    if (!plainTextFromRichHtml(html)) {
      html = '';
      if (editor.innerHTML) editor.innerHTML = '';
    }
    lastValueRef.current = html;
    onChange?.(html);
  };

  const runCommand = (tool) => {
    const editor = editorRef.current;
    if (!editor || disabled) return;
    editor.focus();
    if (tool.command === 'createLink') {
      const href = window.prompt('Paste a link (https://… or mailto:…)');
      if (!href) return;
      let safe;
      try {
        const parsed = new URL(href.trim(), window.location.origin);
        if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) return;
        safe = href.trim();
      } catch { return; }
      document.execCommand('createLink', false, safe);
    } else {
      document.execCommand(tool.command, false, tool.value || null);
    }
    emitChange();
  };

  const handlePaste = (event) => {
    event.preventDefault();
    const clipboard = event.clipboardData;
    const html = clipboard?.getData('text/html') || '';
    const text = clipboard?.getData('text/plain') || '';
    if (html.length > MAX_CHAT_MESSAGE_HTML * 2 || text.length > MAX_CHAT_MESSAGE_TEXT * 2) {
      window.alert('This pasted content is too large for one message. Please paste a smaller section.');
      return;
    }
    const markdownTable = isMarkdownTableText(text);
    // Prefer a real HTML clipboard table when available, but turn raw Markdown
    // pipe tables into semantic table markup instead of sending visible pipes.
    const safeHtml = markdownTable
      ? markdownToRichHtml(text)
      : (html ? sanitizeRichTextHtml(html) : markdownToRichHtml(text));
    if (!safeHtml || safeHtml.length > MAX_CHAT_MESSAGE_HTML) {
      window.alert('This formatted content is too large to paste. Please paste a smaller section.');
      return;
    }
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const selection = window.getSelection();
    let range = selection && selection.rangeCount ? selection.getRangeAt(0) : document.createRange();
    if (!selection || !selection.rangeCount || !editor.contains(range.commonAncestorContainer)) {
      range.selectNodeContents(editor);
      range.collapse(false);
    }
    range.deleteContents();
    const fragment = range.createContextualFragment(safeHtml);
    const lastInsertedNode = fragment.lastChild;
    range.insertNode(fragment);
    if (lastInsertedNode) {
      range.setStartAfter(lastInsertedNode);
      range.collapse(true);
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    emitChange();
  };

  return (
    <div className={`rich-editor w-full min-w-0 overflow-hidden rounded-2xl border border-line bg-surface shadow-sm transition focus-within:border-accent/60 focus-within:ring-4 focus-within:ring-accent/10 ${disabled ? 'opacity-60' : ''}`}>
      <div className="rich-editor-toolbar flex flex-wrap items-center gap-1 border-b border-line bg-sunken/50 px-3 py-2" role="toolbar" aria-label="Text formatting">
        {TOOLS.map((tool, index) => tool.separator
          ? <span key={`sep-${index}`} className="mx-1 h-5 w-px bg-line" aria-hidden="true"/>
          : <button
              key={tool.command + (tool.value || '')}
              type="button"
              className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runCommand(tool)}
              title={`${tool.label}${tool.shortcut ? ` (${tool.shortcut})` : ''}`}
              aria-label={tool.label}
              disabled={disabled}
            ><tool.icon className="h-4 w-4"/></button>)}
        <div className="relative ml-auto flex items-center gap-1.5 px-1">
          <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink" onMouseDown={(event) => event.preventDefault()} onClick={() => setEmojiOpen((open) => !open)} title="Insert emoji" aria-label="Insert emoji" disabled={disabled}><Smile className="h-4 w-4"/></button>
          <span className="flex items-center gap-1.5 px-1 text-[10px] font-medium text-muted"><Type className="h-3.5 w-3.5"/><span>Rich text</span></span>
          {emojiOpen && <div className="absolute right-0 top-10 z-30 grid grid-cols-6 gap-1 rounded-xl border border-line bg-surface p-2 shadow-xl">{EMOJIS.map((emoji) => <button key={emoji} type="button" className="rounded-lg p-2 text-lg hover:bg-sunken" onMouseDown={(event) => event.preventDefault()} onClick={() => { editorRef.current?.focus(); document.execCommand('insertText', false, emoji); emitChange(); setEmojiOpen(false); }}>{emoji}</button>)}</div>}
        </div>
      </div>
      <div
        ref={editorRef}
        className={`rich-editor-content chat-rich-content w-full min-h-0 overflow-y-auto bg-transparent px-5 py-4 text-[15px] leading-7 text-ink outline-none ${compact ? 'text-sm' : ''}`}
        style={{ minHeight, maxHeight: compact ? '180px' : maxHeight }}
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-label={ariaLabel}
        aria-multiline="true"
        data-placeholder={placeholder}
        onInput={emitChange}
        onPaste={handlePaste}
        onBlur={emitChange}
        onKeyDown={onKeyDown}
        spellCheck="true"
      />
      {!compact && <div className="flex items-center justify-between border-t border-line/70 px-3 py-1.5 text-[10px] text-muted">
        <span>Paste from Google Docs, Word, Gmail or Outlook · formatting is kept</span>
        <span className={count > MAX_CHAT_MESSAGE_TEXT ? 'font-bold text-bad' : 'tabular-nums'}>{count.toLocaleString()} / {MAX_CHAT_MESSAGE_TEXT.toLocaleString()}</span>
      </div>}
    </div>
  );
}

