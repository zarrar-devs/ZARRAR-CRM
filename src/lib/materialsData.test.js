import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const data = JSON.parse(readFileSync(new URL('../../content/zarrar_materials.json', import.meta.url), 'utf8'));

test('the bundled sales materials JSON contains website and lead-generation content', () => {
  assert.ok(data.website_materials.pitches.length >= 4);
  assert.ok(data.website_materials.reply_templates.length >= 5);
  assert.ok(data.lead_generation_materials.pitches.length >= 4);
  assert.ok(data.lead_generation_materials.objection_and_reply_templates.length >= 6);
  assert.equal(data.brand.name, 'ZARRAR');
});

test('all material IDs are unique and every pitch has copy', () => {
  const ids = [
    ...data.website_materials.pitches.map((entry) => entry.id),
    ...data.website_materials.reply_templates.map((entry) => entry.id),
    ...data.lead_generation_materials.pitches.map((entry) => entry.id),
    ...data.lead_generation_materials.objection_and_reply_templates.map((entry) => entry.id),
  ];
  assert.equal(new Set(ids).size, ids.length);
  for (const pitch of [...data.website_materials.pitches, ...data.lead_generation_materials.pitches]) {
    assert.ok(pitch.email?.trim(), `${pitch.id} should include email copy`);
  }
});
