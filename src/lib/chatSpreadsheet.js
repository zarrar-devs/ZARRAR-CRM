import { escapeHtml, markdownToRichHtml } from './chatRichText.js';

export const MAX_SPREADSHEET_ROWS = 200;
export const MAX_SPREADSHEET_COLUMNS = 20;
export const MAX_SPREADSHEET_TEXT = 20000;

function splitQuotedDelimited(source, delimiter) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const text = String(source || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === delimiter && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if (character === '\n' && !quoted) {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  row.push(cell.trim());
  rows.push(row);
  return rows;
}

function splitMarkdownRow(line) {
  let value = String(line || '').trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|') && !value.endsWith('\\|')) value = value.slice(0, -1);
  const cells = [];
  let cell = '';
  let escaped = false;
  for (const character of value) {
    if (escaped) {
      cell += character;
      escaped = false;
    } else if (character === '\\') {
      escaped = true;
    } else if (character === '|') {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += character;
    }
  }
  if (escaped) cell += '\\';
  cells.push(cell.trim());
  return cells;
}

function isMarkdownSeparator(line) {
  const cells = splitMarkdownRow(line);
  return cells.length >= 2 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, '')));
}

function parseMarkdownTable(source) {
  const lines = String(source || '').replace(/\r/g, '').split('\n').filter((line) => line.trim());
  const separatorIndex = lines.findIndex(isMarkdownSeparator);
  if (separatorIndex < 1) return null;
  const header = splitMarkdownRow(lines[separatorIndex - 1]);
  const rows = lines
    .filter((_line, index) => index !== separatorIndex)
    .map(splitMarkdownRow);
  if (rows.length === 0) rows.push(header);
  const firstRowLooksLikeData = header.some((cell) => /(?:https?:\/\/|www\.)|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(cell));
  return { rows, delimiter: 'markdown', suggestedHeader: !firstRowLooksLikeData };
}

function normalizeRows(rows) {
  const cleaned = rows
    .map((row) => row.map((cell) => String(cell ?? '').replace(/\u0000/g, '').trim()))
    .filter((row) => row.some((cell) => cell.length > 0));
  while (cleaned.length && cleaned[cleaned.length - 1].every((cell) => !cell)) cleaned.pop();
  if (!cleaned.length) throw new Error('Paste some rows from Google Sheets, Excel or a TSV/CSV file.');
  const columns = Math.max(...cleaned.map((row) => row.length));
  if (columns < 2) throw new Error('This looks like a single column. Copy at least two columns to create a table.');
  if (cleaned.length > MAX_SPREADSHEET_ROWS) throw new Error(`A table can contain up to ${MAX_SPREADSHEET_ROWS} rows at a time.`);
  if (columns > MAX_SPREADSHEET_COLUMNS) throw new Error(`A table can contain up to ${MAX_SPREADSHEET_COLUMNS} columns.`);
  const totalText = cleaned.reduce((total, row) => total + row.reduce((sum, cell) => sum + cell.length, 0), 0);
  if (totalText > MAX_SPREADSHEET_TEXT) throw new Error(`Table text is limited to ${MAX_SPREADSHEET_TEXT.toLocaleString()} characters per message.`);
  return cleaned.map((row) => Array.from({ length: columns }, (_value, index) => row[index] || ''));
}

/** Parse tab-separated Google Sheets clipboard data, CSV, or a Markdown pipe table. */
export function parseSpreadsheetPaste(input) {
  const source = String(input ?? '').replace(/^\uFEFF/, '').trim();
  if (!source) throw new Error('Paste a range of cells first.');
  let parsed = parseMarkdownTable(source);
  if (!parsed) {
    const delimiter = source.includes('\t') ? '\t' : ',';
    if (!source.includes(delimiter)) {
      throw new Error('No columns were detected. Copy cells from Google Sheets or Excel, then paste them here.');
    }
    parsed = { rows: splitQuotedDelimited(source, delimiter), delimiter, suggestedHeader: false };
  }
  const rows = normalizeRows(parsed.rows);
  return {
    rows,
    delimiter: parsed.delimiter,
    suggestedHeader: parsed.suggestedHeader,
    rowCount: rows.length,
    columnCount: rows[0].length,
  };
}

function decodeCellEntities(value) {
  return String(value ?? '')
    .replace(/&#x0*20;|&#0*32;|&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function cellHtml(value) {
  const rendered = markdownToRichHtml(decodeCellEntities(value).trim());
  return rendered || escapeHtml(value).replace(/\n/g, '<br>');
}

/** Create a simple, consistent table. Values remain literal text and are sanitized/linkified by the chat renderer. */
export function spreadsheetRowsToHtml(rows, firstRowIsHeader = false) {
  const matrix = normalizeRows(rows);
  const header = firstRowIsHeader ? matrix[0] : null;
  const body = firstRowIsHeader ? matrix.slice(1) : matrix;
  const headerHtml = header
    ? `<thead><tr>${header.map((cell) => `<th>${cellHtml(cell)}</th>`).join('')}</tr></thead>`
    : '';
  const bodyHtml = body.map((row) => `<tr>${row.map((cell) => `<td>${cellHtml(cell)}</td>`).join('')}</tr>`).join('');
  return `<table>${headerHtml}<tbody>${bodyHtml}</tbody></table>`;
}

export function spreadsheetPlainText(rows) {
  return normalizeRows(rows).map((row) => row.join('\t')).join('\n');
}
