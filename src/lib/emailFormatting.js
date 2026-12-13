export function formatEmailHtml(value = '', options = {}) {
  // Clipboard output defaults to dark text for white email composers. The on-page
  // preview passes its own theme-aware color so it remains readable in dark mode.
  const textColor = options.textColor || '#202124';
  const fontSize = options.fontSize || '14px';
  const escape = (text) => text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const lines = String(value).replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  let list = [];
  let listType = '';

  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(`<p style="margin:0 0 14px 0;font-family:Arial,sans-serif;font-size:${fontSize};line-height:1.7;font-weight:400;color:${textColor}">${paragraph.map(escape).join('<br>')}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    const tag = listType === 'ordered' ? 'ol' : 'ul';
    const style = listType === 'ordered' ? 'margin:0 0 14px 22px;padding:0;list-style-type:decimal' : 'margin:0 0 14px 22px;padding:0;list-style-type:disc';
    blocks.push(`<${tag} style="${style};font-family:Arial,sans-serif;font-size:${fontSize};line-height:1.7;font-weight:400;color:${textColor}">${list.map((line) => `<li style="margin:0 0 4px 0;padding:0;font-weight:400">${escape(line)}</li>`).join('')}</${tag}>`);
    list = [];
    listType = '';
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      flushParagraph();
      const nextType = numbered ? 'ordered' : 'bullet';
      if (list.length && listType !== nextType) flushList();
      listType = nextType;
      list.push((bullet || numbered)[1]);
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return `<div style="font-family:Arial,sans-serif;font-size:${fontSize};line-height:1.7;font-weight:400;color:${textColor}">${blocks.join('')}</div>`;
}

export async function copyEmailBody(value) {
  const plain = String(value || '').replace(/\r\n?/g, '\n').trim();
  if (!plain) throw new Error('There is no message to copy.');
  const html = formatEmailHtml(plain);
  const ClipboardItemType = globalThis.ClipboardItem;
  if (navigator.clipboard?.write && ClipboardItemType && globalThis.Blob) {
    try {
      await navigator.clipboard.write([new ClipboardItemType({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      })]);
      return 'formatted';
    } catch (error) {
      if (!navigator.clipboard?.writeText) throw error;
    }
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(plain);
    return 'plain';
  }
  throw new Error('Clipboard access is unavailable in this browser.');
}

export async function copyPlainText(value) {
  if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.');
  await navigator.clipboard.writeText(String(value || ''));
}

/**
 * Pick exactly ONE subject from a pitch's own alternatives. Call this at click time (never while rendering) so that every
 * "Copy All" click can pick a different one. `random` is injectable for tests; it must behave like Math.random().
 */
export function pickSubject(subjects = [], random = Math.random) {
  const options = (Array.isArray(subjects) ? subjects : []).map((subject) => String(subject ?? '').trim()).filter(Boolean);
  if (!options.length) return '';
  if (options.length === 1) return options[0];
  const index = Math.min(options.length - 1, Math.max(0, Math.floor(random() * options.length)));
  return options[index];
}

/** Ready-to-send email: "Subject: …", one blank line, then the complete body. No subject -> body only (no empty label). */
export function composeEmail(subject, body) {
  const cleanBody = String(body || '').replace(/\r\n?/g, '\n').trim();
  const cleanSubject = String(subject || '').replace(/\s+/g, ' ').trim();
  if (!cleanBody) return { plain: '', html: '', subject: cleanSubject };
  const bodyHtml = formatEmailHtml(cleanBody);
  if (!cleanSubject) return { plain: cleanBody, html: bodyHtml, subject: '' };
  const escape = (text) => text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const subjectHtml = `<p style="margin:0 0 14px 0;font-family:Arial,sans-serif;font-size:14px;line-height:1.7;font-weight:400;color:#202124">Subject: ${escape(cleanSubject)}</p>`;
  return { plain: `Subject: ${cleanSubject}\n\n${cleanBody}`, html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.7;color:#202124">${subjectHtml}${bodyHtml}</div>`, subject: cleanSubject };
}

async function writeClipboard(plain, html) {
  const ClipboardItemType = globalThis.ClipboardItem;
  if (navigator.clipboard?.write && ClipboardItemType && globalThis.Blob) {
    try {
      await navigator.clipboard.write([new ClipboardItemType({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      })]);
      return 'formatted';
    } catch (error) {
      if (!navigator.clipboard?.writeText) throw error;
    }
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(plain);
    return 'plain';
  }
  throw new Error('Clipboard access is unavailable in this browser.');
}

/** Copy All: one randomly chosen subject + the complete body. Resolves with the subject that was used ('' if none). */
export async function copyEmailWithSubject(subjects, body, random = Math.random) {
  const subject = pickSubject(subjects, random);
  const email = composeEmail(subject, body);
  if (!email.plain) throw new Error('There is no message to copy.');
  const mode = await writeClipboard(email.plain, email.html);
  return { subject, mode };
}
