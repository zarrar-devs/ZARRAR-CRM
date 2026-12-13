import test from 'node:test';
import assert from 'node:assert/strict';
import { formatEmailHtml } from './emailFormatting.js';

test('email HTML preserves paragraph spacing without bold tags or bold styles', () => {
  const html = formatEmailHtml('Hello [First Name],\n\nThis is the first paragraph.\n\nThis is the second paragraph.');
  assert.equal((html.match(/<p /g) || []).length, 3);
  assert.match(html, /Hello \[First Name\],/);
  assert.match(html, /margin:0 0 14px 0/);
  assert.doesNotMatch(html, /<(strong|b)(\s|>)/i);
  assert.doesNotMatch(html, /font-weight:\s*(bold|[6-9]00)/i);
});

test('email HTML converts bullet and numbered lines into semantic lists', () => {
  const html = formatEmailHtml('Intro:\n\n- First point\n- Second point\n\n1. First step\n2. Second step');
  assert.match(html, /<ul /);
  assert.match(html, /<ol /);
  assert.match(html, /<li[^>]*>First point<\/li>/);
  assert.match(html, /<li[^>]*>Second step<\/li>/);
  assert.doesNotMatch(html, /<(strong|b)(\s|>)/i);
});

test('email HTML escapes user-provided content', () => {
  const html = formatEmailHtml('Hello <script>alert(1)</script> & goodbye');
  assert.doesNotMatch(html, /<script>/i);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&amp;/);
});

test('email preview supports a theme-aware text color without changing clipboard defaults', () => {
  const preview = formatEmailHtml('Readable preview', { textColor: 'rgb(var(--ink))', fontSize: '15px' });
  const clipboard = formatEmailHtml('Readable email');
  assert.match(preview, /color:rgb\(var\(--ink\)\)/);
  assert.match(preview, /font-size:15px/);
  assert.match(clipboard, /color:#202124/);
  assert.doesNotMatch(preview, /<(strong|b)(\s|>)/i);
});

import { pickSubject, composeEmail, copyEmailWithSubject } from './emailFormatting.js';
import { readFileSync } from 'node:fs';

test('pickSubject: one subject is used as-is, empty/blank subjects yield none', () => {
  assert.equal(pickSubject(['Only one']), 'Only one');
  assert.equal(pickSubject([]), '');
  assert.equal(pickSubject(['  ', '', null]), '');
  assert.equal(pickSubject(undefined), '');
});

test('pickSubject: chooses exactly one option by Math.random-style index, never out of range', () => {
  const options = ['A personal website idea for Jane.', 'Your professional brand online.'];
  assert.equal(pickSubject(options, () => 0), options[0]);
  assert.equal(pickSubject(options, () => 0.49), options[0]);
  assert.equal(pickSubject(options, () => 0.5), options[1]);
  assert.equal(pickSubject(options, () => 0.999999), options[1]);
  assert.equal(pickSubject(options, () => 1), options[1]); // defensive: random() must be < 1, but never index past the end
  const three = ['a', 'b', 'c'];
  assert.deepEqual([0.1, 0.4, 0.9].map((n) => pickSubject(three, () => n)), ['a', 'b', 'c']);
});

test('pickSubject: real Math.random eventually produces every alternative and nothing else', () => {
  const options = ['one', 'two', 'three'];
  const seen = new Set();
  for (let i = 0; i < 300; i += 1) seen.add(pickSubject(options));
  assert.deepEqual([...seen].sort(), ['one', 'three', 'two']);
});

test('composeEmail: Subject line, blank line, complete body; no empty Subject label without a subject', () => {
  const body = 'Hi [First Name],\n\nSecond paragraph.\n\n- point one\n- point two';
  const withSubject = composeEmail('Your professional brand online.', body);
  assert.equal(withSubject.plain, `Subject: Your professional brand online.\n\n${body}`);
  assert.match(withSubject.html, /Subject: Your professional brand online\./);
  assert.match(withSubject.html, /<ul /);
  const without = composeEmail('', body);
  assert.equal(without.plain, body);
  assert.doesNotMatch(without.html, /Subject:/);
  assert.equal(composeEmail('Subject only', '   ').plain, '');
});

const setNav = (value) => Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });

test('copyEmailWithSubject writes ONE subject + full body, a fresh pick per call, and fails loudly when the clipboard fails', async () => {
  const writes = [];
  setNav({ clipboard: { writeText: async (text) => { writes.push(text); } } });
  const body = 'Line one\n\nLine two';
  const subjects = ['Subject A', 'Subject B'];
  const first = await copyEmailWithSubject(subjects, body, () => 0);
  const second = await copyEmailWithSubject(subjects, body, () => 0.9);
  assert.equal(first.subject, 'Subject A');
  assert.equal(second.subject, 'Subject B');
  assert.equal(writes[0], `Subject: Subject A\n\n${body}`);
  assert.equal(writes[1], `Subject: Subject B\n\n${body}`);
  for (const text of writes) assert.equal((text.match(/Subject:/g) || []).length, 1);
  assert.equal(writes[0].includes('Subject B'), false);
  await assert.rejects(() => copyEmailWithSubject(subjects, '   '), /no message/i);
  setNav({ clipboard: { writeText: async () => { throw new Error('denied'); } } });
  await assert.rejects(() => copyEmailWithSubject(subjects, body), /denied/);
  setNav({});
  await assert.rejects(() => copyEmailWithSubject(subjects, body), /unavailable/i);
});

test('every bundled pitch keeps its own subjects (website: subject + alternate, lead-gen: options) and Copy All never leaks another pitch\'s subject', () => {
  const data = JSON.parse(readFileSync(new URL('../../content/zarrar_materials.json', import.meta.url), 'utf8'));
  const pitches = [
    ...data.website_materials.pitches.map((p) => ({ id: p.id, subjects: [p.subject, p.alternate_subject], body: p.email })),
    ...data.lead_generation_materials.pitches.map((p) => ({ id: p.id, subjects: p.subject_line_options || [], body: p.email })),
  ];
  assert.ok(pitches.length >= 8);
  const all = new Set(pitches.flatMap((p) => p.subjects).filter(Boolean));
  for (const pitch of pitches) {
    const own = new Set(pitch.subjects.filter(Boolean));
    for (let i = 0; i < 25; i += 1) {
      const picked = pickSubject(pitch.subjects);
      if (own.size) assert.ok(own.has(picked), `${pitch.id}: ${picked}`);
      else assert.equal(picked, '');
    }
    for (const subject of all) if (!own.has(subject)) assert.equal(composeEmail(pickSubject(pitch.subjects), pitch.body).plain.includes(subject), false);
  }
});
