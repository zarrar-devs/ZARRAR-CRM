import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CHAT_MESSAGE_HTML,
  MAX_CHAT_MESSAGE_TEXT,
  escapeHtml,
  isRichTextEmpty,
  isMarkdownTableText,
  markdownToRichHtml,
  plainTextFromRichHtml,
} from './chatRichText.js';

test('rich chat text extractor preserves document paragraph boundaries', () => {
  assert.equal(plainTextFromRichHtml('<h2>Contract</h2><p>Payment terms</p><p>Net 30</p>'), 'Contract Payment terms Net 30');
});

test('rich chat text extractor strips formatting markup from previews', () => {
  assert.equal(plainTextFromRichHtml('<p><strong>Invoice</strong> <a href="https://example.com">#104</a></p>'), 'Invoice #104');
});

test('rich chat text extractor removes empty editor markup', () => {
  assert.equal(isRichTextEmpty('<p><br></p><div>&nbsp;</div>'), true);
  assert.equal(isRichTextEmpty('<p>Ready to send</p>'), false);
});

test('plain text escaping prevents pasted angle brackets from becoming tags', () => {
  assert.equal(escapeHtml('2 < 3 & 4 > 1'), '2 &lt; 3 &amp; 4 &gt; 1');
});

test('rich text message limits allow document formatting overhead', () => {
  assert.equal(MAX_CHAT_MESSAGE_TEXT, 20000);
  assert.equal(MAX_CHAT_MESSAGE_HTML, 100000);
});


test('Markdown tables pasted from chat, docs or email become semantic HTML tables', () => {
  const markdown = [
    '| Name | Role | Email | LinkedIn | Article |',
    '| :---: | --- | :---: | --- | --- |',
    '| Dr Maliha | author, speaker | malihahashmi@gmail.com | [LinkedIn](https://www.linkedin.com/in/dr-maliha-hashmi/) | https://enlight-womenlead.com/top-10-inspiring-women-leader-of-2025/ |',
    '| Allissa | Perforce | allissa.erdmann@perforce.com | https://www.linkedin.com/in/allissa-erdmann/ | https://enlight-womenlead.com/top-10-inspiring-women-leader-of-2024/ |',
    '| Erika | Law Group | erika@attorneysdlg.com | https://www.linkedin.com/in/erika-riggs-8844672a/ | https://enlight-womenlead.com/top-10-inspiring-women-leader-of-2024/ |',
  ].join('\n');
  assert.equal(isMarkdownTableText(markdown), true);
  const html = markdownToRichHtml(markdown);
  assert.match(html, /<table>/);
  assert.match(html, /<thead>/);
  assert.match(html, /<th style="text-align:center">Name<\/th>/);
  assert.match(html, /<td style="text-align:left">Perforce<\/td>/);
  assert.match(html, /href="mailto:malihahashmi@gmail\.com"/);
  assert.match(html, /href="https:\/\/www\.linkedin\.com\/in\/dr-maliha-hashmi\//);
  assert.match(html, /href="https:\/\/enlight-womenlead\.com\/top-10-inspiring-women-leader-of-2025\//);
});

test('Markdown inline links and bare links are clickable, emails use mailto', () => {
  const html = markdownToRichHtml('Contact **Maliha** at maliha@example.com or visit [Profile](https://example.com/profile).');
  assert.match(html, /<strong>Maliha<\/strong>/);
  assert.match(html, /href="mailto:maliha@example\.com"/);
  assert.match(html, /href="https:\/\/example\.com\/profile"/);
});

test('Markdown paragraphs and headings remain readable blocks', () => {
  const html = markdownToRichHtml('# Contract update\n\nPlease review **section 4**.\n\n- Payment terms\n- Delivery date');
  assert.match(html, /<h1>Contract update<\/h1>/);
  assert.match(html, /<strong>section 4<\/strong>/);
  assert.match(html, /<ul><li>Payment terms<\/li><li>Delivery date<\/li><\/ul>/);
});


test('a Markdown table whose first row is a data record does not lose that record as a header', () => {
  const markdown = [
    '| Dr Maliha | author, speaker | malihahashmi@gmail.com | https://www.linkedin.com/in/dr-maliha-hashmi/ |',
    '| :-------: | --------------------------- | :-------------------------------: | ------------------------------------------------------------------------------------------------------ |',
    '| Allissa | Perforce | allissa.erdmann@perforce.com | https://www.linkedin.com/in/allissa-erdmann/ |',
  ].join('\n');
  const html = markdownToRichHtml(markdown);
  assert.doesNotMatch(html, /<thead>/);
  assert.equal((html.match(/<tr>/g) || []).length, 2);
  assert.match(html, /<td style="text-align:center">Dr Maliha<\/td>/);
  assert.match(html, /mailto:malihahashmi@gmail\.com/);
});

test('plain pasted text automatically links website URLs and email addresses', () => {
  const html = markdownToRichHtml('Contact karen@seror.com and visit https://enlight-womenlead.com/leader.');
  assert.match(html, /href="mailto:karen@seror\.com"/);
  assert.match(html, /href="https:\/\/enlight-womenlead\.com\/leader"/);
});
