const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ul', 'ol', 'li',
  'a', 'blockquote', 'pre', 'code', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'span',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'hr', 'sub', 'sup',
]);
const DROP_TAGS = new Set([
  'script', 'style', 'svg', 'math', 'iframe', 'object', 'embed', 'form', 'input',
  'button', 'textarea', 'select', 'option', 'meta', 'link', 'head', 'base', 'template',
  'video', 'audio', 'source', 'canvas', 'noscript', 'applet', 'frame', 'frameset',
]);
const SAFE_STYLE_PROPERTIES = new Set([
  'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style',
  'text-decoration', 'text-align', 'vertical-align', 'white-space', 'line-height',
  'border', 'border-color', 'border-style', 'border-width', 'border-collapse',
  'padding', 'padding-left', 'padding-right', 'padding-top', 'padding-bottom',
  'margin-left', 'margin-right', 'margin-top', 'margin-bottom', 'width', 'height',
  'list-style-type',
]);
export const MAX_CHAT_MESSAGE_TEXT = 20000;
export const MAX_CHAT_MESSAGE_HTML = 100000;

function safeHref(value) {
  const href = String(value || '').trim();
  if (!href || /[\u0000-\u001f]/.test(href)) return '';
  try {
    const parsed = new URL(href, typeof window !== 'undefined' ? window.location.origin : 'https://chat.invalid');
    if (!['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) return '';
    return href;
  } catch {
    return '';
  }
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

function decodeCommonTextEntities(value) {
  return String(value ?? '')
    .replace(/&#x0*20;|&#0*32;|&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function splitTableRow(line) {
  let value = String(line || '').trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|') && !value.endsWith('\\|')) value = value.slice(0, -1);
  const cells = [];
  let current = '';
  let escaped = false;
  for (const character of value) {
    if (escaped) {
      current += character;
      escaped = false;
    } else if (character === '\\') {
      escaped = true;
    } else if (character === '|') {
      cells.push(current.trim());
      current = '';
    } else current += character;
  }
  if (escaped) current += '\\';
  cells.push(current.trim());
  return cells;
}

function tableAlignmentRow(line) {
  const cells = splitTableRow(line);
  if (cells.length < 2 || !cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, '')))) return null;
  return cells.map((cell) => {
    const normalized = cell.replace(/\s/g, '');
    if (normalized.startsWith(':') && normalized.endsWith(':')) return 'center';
    if (normalized.endsWith(':')) return 'right';
    return 'left';
  });
}

export function isMarkdownTableText(input) {
  const lines = String(input || '').replace(/\r/g, '').split('\n');
  return lines.some((line, index) => line.includes('|') && index + 1 < lines.length && tableAlignmentRow(lines[index + 1]));
}

function trimUrlPunctuation(value) {
  let url = value;
  while (/[.,!?;:]$/.test(url)) url = url.slice(0, -1);
  while (url.endsWith(')') && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) url = url.slice(0, -1);
  return url;
}

function autoLinkHtml(input) {
  const value = String(input || '');
  const tokenPattern = /(?:https?:\/\/|www\.)[^\s<>"']+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
  let output = '';
  let cursor = 0;
  let match;
  while ((match = tokenPattern.exec(value))) {
    let candidate = match[0];
    const isEmail = /^[A-Z0-9._%+-]+@/i.test(candidate);
    const linkText = isEmail ? candidate : trimUrlPunctuation(candidate);
    if (!linkText) continue;
    const start = match.index;
    output += value.slice(cursor, start);
    const href = safeHref(isEmail ? `mailto:${linkText}` : (linkText.startsWith('www.') ? `https://${linkText}` : linkText));
    if (href) output += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">${linkText}</a>`;
    else output += linkText;
    if (candidate.length > linkText.length) output += candidate.slice(linkText.length);
    cursor = start + candidate.length;
  }
  return output + value.slice(cursor);
}

function inlineMarkdown(input) {
  let html = escapeHtml(decodeCommonTextEntities(input));
  const tokens = [];
  const stash = (value) => {
    const index = tokens.push(value) - 1;
    return `\u0000${index}\u0000`;
  };

  // Keep explicitly authored Markdown links intact before auto-linking URLs.
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|tel:[^\s)]+)\)/gi, (_all, label, href) => {
    const safe = safeHref(href);
    return safe ? stash(`<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer nofollow">${label}</a>`) : label;
  });
  html = html.replace(/`([^`]+)`/g, (_all, code) => stash(`<code>${code}</code>`));
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/__(.+?)__/g, '<strong>$1</strong>');
  html = html.replace(/~~(.+?)~~/g, '<del>$1</del>');
  html = html.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  html = html.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>');
  html = autoLinkHtml(html);
  return html.replace(/\u0000(\d+)\u0000/g, (_all, index) => tokens[Number(index)] || '');
}

function isTableLine(line) {
  return String(line || '').includes('|');
}

/**
 * Convert plain Markdown copied from chat tools, docs or email into readable HTML.
 * GFM-style pipe tables, headings, lists, quotes, inline emphasis and links are supported.
 */
export function markdownToRichHtml(input) {
  const source = decodeCommonTextEntities(String(input ?? '')).replace(/\r\n?/g, '\n');
  if (!source.trim()) return '';
  const lines = source.split('\n');
  const blocks = [];
  let paragraph = [];
  let listType = '';
  let listItems = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(`<p>${paragraph.map((line) => inlineMarkdown(line)).join('<br>')}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!listItems.length) return;
    blocks.push(`<${listType}>${listItems.map((item) => `<li>${inlineMarkdown(item)}</li>`).join('')}</${listType}>`);
    listItems = [];
    listType = '';
  };
  const flushText = () => { flushParagraph(); flushList(); };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const alignments = index + 1 < lines.length && isTableLine(line) ? tableAlignmentRow(lines[index + 1]) : null;
    if (alignments) {
      flushText();
      const headers = splitTableRow(line);
      const columnCount = Math.max(headers.length, alignments.length);
      // Some copied datasets use the first data record where Markdown expects
      // a header row. A visible email/URL is a strong signal that this is data.
      const firstRowIsData = headers.some((cell) => /(?:https?:\/\/|www\.)|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(cell));
      const headerHtml = firstRowIsData ? '' : Array.from({ length: columnCount }, (_, column) => {
        const align = alignments[column] || 'left';
        return `<th style="text-align:${align}">${inlineMarkdown(headers[column] || '')}</th>`;
      }).join('');
      const rows = [];
      if (firstRowIsData) rows.push(`<tr>${Array.from({ length: columnCount }, (_, column) => {
        const align = alignments[column] || 'left';
        return `<td style="text-align:${align}">${inlineMarkdown(headers[column] || '')}</td>`;
      }).join('')}</tr>`);
      index += 1;
      while (index + 1 < lines.length && isTableLine(lines[index + 1]) && lines[index + 1].trim()) {
        index += 1;
        const cells = splitTableRow(lines[index]);
        rows.push(`<tr>${Array.from({ length: columnCount }, (_, column) => {
          const align = alignments[column] || 'left';
          return `<td style="text-align:${align}">${inlineMarkdown(cells[column] || '')}</td>`;
        }).join('')}</tr>`);
      }
      blocks.push(`<table>${headerHtml ? `<thead><tr>${headerHtml}</tr></thead>` : ''}<tbody>${rows.join('')}</tbody></table>`);
      continue;
    }

    if (!line.trim()) { flushText(); continue; }
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      flushText();
      const level = Math.min(heading[1].length, 6);
      blocks.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }
    const quote = line.match(/^\s{0,3}>\s?(.*)$/);
    if (quote) {
      flushText();
      blocks.push(`<blockquote><p>${inlineMarkdown(quote[1])}</p></blockquote>`);
      continue;
    }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || ordered) {
      flushParagraph();
      const nextType = bullet ? 'ul' : 'ol';
      if (listType && listType !== nextType) flushList();
      listType = nextType;
      listItems.push((bullet || ordered)[1]);
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushText();
  return blocks.join('');
}

function parseColor(value) {
  const color = String(value || '').trim().toLowerCase();
  const named = { white: [255, 255, 255], snow: [255, 250, 250], ivory: [255, 255, 240],
    floralwhite: [255, 250, 240], ghostwhite: [248, 248, 255], whitesmoke: [245, 245, 245] };
  if (named[color]) return named[color];
  let match = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (match) {
    const hex = match[1].length === 3 ? match[1].split('').map((part) => part + part).join('') : match[1];
    return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
  }
  match = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (match) return match.slice(1, 4).map(Number);
  return null;
}
function contrastRatio(foreground, background) {
  const luminance = (rgb) => {
    const channels = rgb.map((value) => value / 255).map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function cleanStyle(styleText, documentRef) {
  const probe = documentRef.createElement('span');
  probe.setAttribute('style', String(styleText || '').slice(0, 4000));
  const background = parseColor(probe.style.getPropertyValue('background-color')) || [255, 255, 255];
  const foreground = parseColor(probe.style.getPropertyValue('color'));
  const textContrastIsWeak = foreground && contrastRatio(foreground, background) < 4.5;
  const clean = [];
  for (const property of SAFE_STYLE_PROPERTIES) {
    if (property === 'color' && textContrastIsWeak) continue;
    const value = probe.style.getPropertyValue(property).trim();
    if (!value || /url\s*\(|expression\s*\(|javascript:|var\s*\(|[{}]/i.test(value)) continue;
    if (!/^[#(),.%\w\s"'/-]+$/.test(value)) continue;
    if (property === 'font-size' && !/^(?:\d+(?:\.\d+)?(?:px|pt|em|rem|%))$/i.test(value)) continue;
    if (property === 'text-align' && !/^(left|right|center|justify|start|end)$/i.test(value)) continue;
    clean.push(`${property}: ${value}`);
  }
  return clean.join('; ');
}

function textNodeWithLinks(value, documentRef, allowLinks = true) {
  if (!allowLinks) return documentRef.createTextNode(value);
  const fragment = documentRef.createDocumentFragment();
  const pattern = /(?:https?:\/\/|www\.)[^\s<>"']+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
  let cursor = 0;
  let match;
  while ((match = pattern.exec(value))) {
    const candidate = match[0];
    const email = /^[A-Z0-9._%+-]+@/i.test(candidate);
    const linkedText = email ? candidate : trimUrlPunctuation(candidate);
    if (!linkedText) continue;
    if (match.index > cursor) fragment.appendChild(documentRef.createTextNode(value.slice(cursor, match.index)));
    const href = safeHref(email ? `mailto:${linkedText}` : (linkedText.startsWith('www.') ? `https://${linkedText}` : linkedText));
    if (href) {
      const anchor = documentRef.createElement('a');
      anchor.setAttribute('href', href);
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer nofollow');
      anchor.textContent = linkedText;
      fragment.appendChild(anchor);
    } else fragment.appendChild(documentRef.createTextNode(linkedText));
    if (candidate.length > linkedText.length) fragment.appendChild(documentRef.createTextNode(candidate.slice(linkedText.length)));
    cursor = match.index + candidate.length;
  }
  if (cursor < value.length) fragment.appendChild(documentRef.createTextNode(value.slice(cursor)));
  return fragment;
}

/** Allowlist sanitizer: retain document/email formatting, links and tables; remove active content. */
export function sanitizeRichTextHtml(input, documentRef = typeof document !== 'undefined' ? document : null) {
  const source = String(input ?? '');
  if (!source) return '';
  if (!documentRef?.createElement) return markdownToRichHtml(source);

  const template = documentRef.createElement('template');
  template.innerHTML = source.slice(0, MAX_CHAT_MESSAGE_HTML * 2);
  const elementNodes = Array.from(template.content.childNodes).filter((node) => node.nodeType === 1);
  if (!elementNodes.length) {
    const text = template.content.textContent || '';
    return markdownToRichHtml(text);
  }

  const sanitizeNode = (node, allowAutoLinks = true) => {
    if (node.nodeType === 3) return textNodeWithLinks(node.nodeValue || '', documentRef, allowAutoLinks);
    if (node.nodeType !== 1) return documentRef.createDocumentFragment();

    const tag = node.tagName.toLowerCase();
    if (DROP_TAGS.has(tag)) return documentRef.createDocumentFragment();
    const fragment = documentRef.createDocumentFragment();
    if (!ALLOWED_TAGS.has(tag)) {
      Array.from(node.childNodes).forEach((child) => fragment.appendChild(sanitizeNode(child, allowAutoLinks)));
      return fragment;
    }

    const clean = documentRef.createElement(tag);
    if (tag === 'a') {
      const href = safeHref(node.getAttribute('href'));
      if (href) {
        clean.setAttribute('href', href);
        clean.setAttribute('target', '_blank');
        clean.setAttribute('rel', 'noopener noreferrer nofollow');
      }
      const title = node.getAttribute('title');
      if (title) clean.setAttribute('title', title.slice(0, 300));
    }
    if (tag === 'td' || tag === 'th') {
      for (const attribute of ['colspan', 'rowspan']) {
        const value = node.getAttribute(attribute);
        if (value && /^\d{1,2}$/.test(value) && Number(value) >= 1 && Number(value) <= 20) clean.setAttribute(attribute, value);
      }
      if (tag === 'th') clean.setAttribute('scope', 'col');
    }
    if (tag === 'ol') {
      const start = node.getAttribute('start');
      if (start && /^\d{1,4}$/.test(start)) clean.setAttribute('start', start);
    }
    const style = cleanStyle(node.getAttribute('style'), documentRef);
    if (style) clean.setAttribute('style', style);

    const canLinkifyChildren = allowAutoLinks && !['a', 'pre', 'code'].includes(tag);
    Array.from(node.childNodes).forEach((child) => clean.appendChild(sanitizeNode(child, canLinkifyChildren)));
    return clean;
  };

  const output = documentRef.createDocumentFragment();
  Array.from(template.content.childNodes).forEach((node) => output.appendChild(sanitizeNode(node)));
  const holder = documentRef.createElement('div');
  holder.appendChild(output);
  return holder.innerHTML;
}

export function plainTextFromRichHtml(input, documentRef = typeof document !== 'undefined' ? document : null) {
  const source = String(input ?? '');
  if (!source) return '';
  if (!documentRef?.createElement) {
    return source
      .replace(/<\/(?:p|div|li|h[1-6]|blockquote|tr|table)>/gi, '\n')
      .replace(/<br\s*\/?\s*>/gi, '\n')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
      .replace(/\s+/g, ' ').trim();
  }
  const holder = documentRef.createElement('div');
  holder.innerHTML = sanitizeRichTextHtml(source, documentRef);
  // A detached element has no layout, so innerText === textContent and <br>/block ends vanish ("line oneline two").
  holder.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
  holder.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,pre,tr').forEach((node) => node.append('\n'));
  holder.querySelectorAll('td,th').forEach((node) => node.append(' '));
  return String(holder.textContent || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

export function isRichTextEmpty(input) {
  return plainTextFromRichHtml(input).length === 0;
}
