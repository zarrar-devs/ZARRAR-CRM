import source from '../../content/zarrar_materials.json';
export { formatEmailHtml, copyEmailBody, copyPlainText, copyEmailWithSubject, pickSubject, composeEmail } from './emailFormatting.js';

const clean = (value) => typeof value === 'string' ? value.trim() : '';

function item({ id, section, group, title, type, body, subjects = [], description = '', day = null, audience = '' }) {
  const message = clean(body);
  if (!message) return null;
  return {
    id,
    section,
    group,
    title: clean(title) || 'Untitled material',
    type,
    body: message,
    subjects: subjects.map(clean).filter(Boolean),
    description: clean(description),
    day,
    audience: clean(audience),
  };
}

function collectWebsite() {
  const section = 'Website';
  const data = source.website_materials || {};
  const result = [];
  for (const pitch of data.pitches || []) {
    result.push(item({ id: pitch.id, section, group: 'Pitches', title: pitch.name, type: 'Pitch', body: pitch.email, subjects: [pitch.subject, pitch.alternate_subject], description: pitch.before_sending, audience: pitch.audience }));
  }
  for (const followup of data.followup_sequence?.schedule || []) {
    result.push(item({ id: `website_followup_${followup.step}`, section, group: 'Follow-ups', title: followup.name, type: 'Follow-up', body: followup.email, day: followup.day }));
  }
  for (const reply of data.reply_templates || []) {
    result.push(item({ id: reply.id, section, group: 'Replies & Objections', title: reply.trigger, type: 'Reply template', body: reply.email }));
  }
  return result.filter(Boolean);
}

function collectLeadGeneration() {
  const section = 'Lead Generation';
  const data = source.lead_generation_materials || {};
  const result = [];
  for (const pitch of data.pitches || []) {
    result.push(item({ id: pitch.id, section, group: 'Pitches', title: pitch.name, type: 'Pitch', body: pitch.email, subjects: pitch.subject_line_options || [], description: pitch.usage }));
  }
  for (const followup of data.followup_sequence?.schedule || []) {
    result.push(item({ id: `leadgen_followup_${followup.step}`, section, group: 'Follow-ups', title: followup.name, type: 'Follow-up', body: followup.email, day: followup.day }));
  }
  for (const reply of data.objection_and_reply_templates || []) {
    result.push(item({ id: reply.id, section, group: 'Replies & Objections', title: reply.trigger, type: 'Reply template', body: reply.email }));
  }
  const spoken = data.spoken_or_dm_pitch;
  if (spoken) result.push(item({ id: 'leadgen_spoken_dm', section, group: 'Short Pitches', title: spoken.name, type: 'Spoken / DM pitch', body: spoken.text }));
  return result.filter(Boolean);
}

export const MATERIALS = [...collectWebsite(), ...collectLeadGeneration()];
export const MATERIAL_SOURCE = source;
export const MATERIAL_SECTIONS = ['All', 'Website', 'Lead Generation'];

