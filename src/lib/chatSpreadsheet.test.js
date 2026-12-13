import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SPREADSHEET_COLUMNS,
  MAX_SPREADSHEET_ROWS,
  parseSpreadsheetPaste,
  spreadsheetRowsToHtml,
  spreadsheetPlainText,
} from './chatSpreadsheet.js';

const sample = [
  'Dr Maliha\tauthor, speaker\tmalihahashmi@gmail.com\thttps://www.linkedin.com/in/dr-maliha-hashmi/',
  'Allissa\tPerforce\tallissa.erdmann@perforce.com\thttps://www.linkedin.com/in/allissa-erdmann/',
  'Erika\tLaw Group\terika@attorneysdlg.com\thttps://www.linkedin.com/in/erika-riggs-8844672a/',
].join('\n');

test('Google Sheets TSV keeps every row and column', () => {
  const parsed = parseSpreadsheetPaste(sample);
  assert.equal(parsed.rowCount, 3);
  assert.equal(parsed.columnCount, 4);
  assert.equal(parsed.rows[0][0], 'Dr Maliha');
  assert.equal(parsed.rows[2][2], 'erika@attorneysdlg.com');
});

test('CSV supports quoted commas and newlines inside cells', () => {
  const parsed = parseSpreadsheetPaste('Name,Company,Note\n"Dr Maliha","Women, Inc.","Line one\nLine two"');
  assert.equal(parsed.rowCount, 2);
  assert.equal(parsed.rows[1][1], 'Women, Inc.');
  assert.equal(parsed.rows[1][2], 'Line one\nLine two');
});

test('Markdown tables import without dropping the first data row', () => {
  const parsed = parseSpreadsheetPaste('| Dr Maliha | author | maliha@example.com |\n| --- | --- | --- |\n| Allissa | CEO | allissa@example.com |');
  assert.equal(parsed.rowCount, 2);
  assert.equal(parsed.suggestedHeader, false);
  assert.equal(parsed.rows[0][0], 'Dr Maliha');
});


test('Markdown tables suggest a heading only when the first row looks like labels', () => {
  const parsed = parseSpreadsheetPaste('| Name | Role | Email |\n| --- | --- | --- |\n| Dr Maliha | author | maliha@example.com |');
  assert.equal(parsed.suggestedHeader, true);
});


test('the six-row CRM contact table keeps Dr Maliha as data and retains all five columns', () => {
  const markdown = [
    '| Dr Maliha | author, speaker | malihahashmi@gmail.com | https://www.linkedin.com/in/dr-maliha-hashmi/ | https://enlight-womenlead.com/top-10-inspiring-women-leader-of-2025/ |',
    '| :-------: | ---------------- | -------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------- |',
    '| Allissa | Perforce | allissa.erdmann@perforce.com | https://www.linkedin.com/in/allissa-erdmann/ | https://enlight-womenlead.com/top-10-inspiring-women-leader-of-2024/ |',
    '| Erika | Law Group | erika@attorneysdlg.com | https://www.linkedin.com/in/erika-riggs-8844672a/ | https://enlight-womenlead.com/top-10-inspiring-women-leader-of-2024/ |',
    '| Karen | CEO | karen@seror.com | https://www.linkedin.com/in/karen-seror/ | https://enlight-womenlead.com/top-10-inspiring-women-leader-of-2024/ |',
    '| Dr. Lisa | Just the Right Balance, LLC | drherbert@justtherightbalance.com | https://www.linkedin.com/in/drlisaherbert/ | https://enlight-womenlead.com/top-10-inspiring-women-leader-of-2024/ |',
    '| Nicole | PR, CEO | nicole@nrprgroup.com | https://www.linkedin.com/in/nicolerpr/ | https://enlight-womenlead.com/top-10-inspiring-women-leader-of-2024/ |',
  ].join('\n');
  const parsed = parseSpreadsheetPaste(markdown);
  assert.equal(parsed.rowCount, 6);
  assert.equal(parsed.columnCount, 5);
  assert.equal(parsed.suggestedHeader, false);
  assert.equal(parsed.rows[0][0], 'Dr Maliha');
  assert.equal(parsed.rows[5][0], 'Nicole');
  assert.equal(parsed.rows[0][2], 'malihahashmi@gmail.com');
  const html = spreadsheetRowsToHtml(parsed.rows, false);
  assert.match(html, /href="mailto:malihahashmi@gmail\.com"/);
  assert.match(html, /href="https:\/\/www\.linkedin\.com\/in\/dr-maliha-hashmi\/"/);
});

test('table HTML escapes cell markup and keeps links as text for safe sanitization', () => {
  const html = spreadsheetRowsToHtml([['Name', 'Website'], ['A < B', 'https://example.com']], true);
  assert.match(html, /A &lt; B/);
  assert.match(html, /https:\/\/example\.com/);
  assert.match(html, /<a href=\"https:\/\/example\.com\"/);
  assert.match(html, /<thead>/);
});

test('Markdown links inside spreadsheet cells become clickable anchors', () => {
  const html = spreadsheetRowsToHtml([['Name', 'Profile'], ['Maliha', '[LinkedIn](https://linkedin.com/in/maliha)']], true);
  assert.match(html, /<a href=\"https:\/\/linkedin\.com\/in\/maliha\"/);
  assert.match(html, />LinkedIn<\/a>/);
});


test('common copied HTML space entities are displayed as normal spaces', () => {
  const html = spreadsheetRowsToHtml([['Name', 'Company'], ['Erika', '&#x20;Law Group&#x20;']], true);
  assert.match(html, /<p>Law Group<\/p>/);
  assert.doesNotMatch(html, /&#x20;/i);
});

test('spreadsheet plain text remains tab-delimited for preview and copy', () => {
  assert.equal(spreadsheetPlainText([['Name', 'Email'], ['Dr Maliha', 'maliha@example.com']]), 'Name\tEmail\nDr Maliha\tmaliha@example.com');
});

test('spreadsheet size guards have safe defaults', () => {
  assert.equal(MAX_SPREADSHEET_ROWS, 200);
  assert.equal(MAX_SPREADSHEET_COLUMNS, 20);
  assert.throws(() => parseSpreadsheetPaste('a\tb\n' + Array.from({ length: 201 }, (_, index) => `row${index}\tvalue`).join('\n')), /up to 200 rows/);
  assert.throws(() => parseSpreadsheetPaste('a\tb\n' + Array.from({ length: 21 }, (_, index) => `c${index}`).join('\t')), /up to 20 columns/);
});
