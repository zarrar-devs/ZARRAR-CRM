import test from 'node:test';
import assert from 'node:assert/strict';
import { NAV, ROLES } from './roles.js';
import {
  personalStorageKey, readPersonalData, writePersonalData, readToolState, writeToolState, validatePersonalBackup,
  calculateOutreach, timeZoneOffsetMinutes, getBusinessHoursStatus, getBrowserTimeZone, getDayNightLabel, getSolarDayNightLabel, formatClock,
  buildLocationSearchUrl, normalizeLocationSearchResults,
} from './productivity.js';

function fakeStorage() {
  const data = new Map();
  return {
    getItem: (k) => data.has(k) ? data.get(k) : null,
    setItem: (k, v) => data.set(k, String(v)),
    data,
  };
}

test('personal storage keys use employee IDs and isolate users', () => {
  assert.notEqual(personalStorageKey('employee-a', 'notes'), personalStorageKey('employee-b', 'notes'));
  assert.match(personalStorageKey('employee-a', 'notes'), /employee-a/);
});

test('personal data is saved and read using the namespaced key', () => {
  const storage = fakeStorage();
  const note = { id: '1', title: 'Daily', content: 'Call prospects', checklist: [], pinned: false };
  assert.equal(writePersonalData('a', 'notes', [note], storage).ok, true);
  assert.deepEqual(readPersonalData('a', 'notes', storage).data, [note]);
  assert.deepEqual(readPersonalData('b', 'notes', storage).data, []);
});

test('tool state is persisted per employee and restored after reload', () => {
  const storage = fakeStorage();
  const state = { draft: { emailsSent: '120' }, history: [{ id: 'h1' }] };
  assert.equal(writeToolState('employee-a', 'calculator', state, storage).ok, true);
  assert.deepEqual(readToolState('employee-a', 'calculator', { draft: {}, history: [] }, storage).data, state);
  assert.deepEqual(readToolState('employee-b', 'calculator', { draft: {}, history: [] }, storage).data, { draft: {}, history: [] });
});

test('corrupt tool state is reported and left untouched', () => {
  const storage = fakeStorage();
  const key = personalStorageKey('employee-a', 'tool-timezones');
  storage.setItem(key, '{broken json');
  const result = readToolState('employee-a', 'timezones', [], storage);
  assert.ok(result.error);
  assert.deepEqual(result.data, []);
  assert.equal(storage.getItem(key), '{broken json');
});

test('tool storage quota errors preserve the previous saved state', () => {
  const storage = fakeStorage();
  const first = { draft: { emailsSent: '100' }, history: [] };
  assert.equal(writeToolState('employee-a', 'calculator', first, storage).ok, true);
  const key = personalStorageKey('employee-a', 'tool-calculator');
  const previous = storage.getItem(key);
  const failing = { getItem: storage.getItem, setItem() { const error = new Error('full'); error.name = 'QuotaExceededError'; throw error; } };
  const result = writeToolState('employee-a', 'calculator', { draft: { emailsSent: '200' }, history: [] }, failing);
  assert.equal(result.ok, false);
  assert.equal(storage.getItem(key), previous);
});

test('storage quota errors do not clear existing information', () => {
  const storage = fakeStorage();
  const first = { id: '1', title: 'Keep', content: 'Old', checklist: [] };
  writePersonalData('a', 'notes', [first], storage);
  const previous = storage.getItem(personalStorageKey('a', 'notes'));
  const failing = { getItem: storage.getItem, setItem() { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } };
  const result = writePersonalData('a', 'notes', [{ ...first, content: 'New' }], failing);
  assert.equal(result.ok, false);
  assert.equal(storage.getItem(personalStorageKey('a', 'notes')), previous);
});

test('backup validation checks kind and item shape before import', () => {
  assert.equal(validatePersonalBackup({ version: 1, kind: 'notes', items: [{ id: '1', title: 'x', content: '', checklist: [] }] }, 'notes').ok, true);
  assert.equal(validatePersonalBackup({ version: 1, kind: 'notes', items: [{ id: '1', title: 2, content: '' }] }, 'notes').ok, false);
  assert.equal(validatePersonalBackup({ version: 1, kind: 'snippets', items: [] }, 'notes').ok, false);
});


test('browser Intl time zone offsets automatically reflect winter and summer daylight saving', () => {
  const winter = new Date('2026-12-10T15:00:00.000Z');
  const summer = new Date('2026-07-10T15:00:00.000Z');
  assert.equal(timeZoneOffsetMinutes(winter, 'America/New_York'), -300);
  assert.equal(timeZoneOffsetMinutes(summer, 'America/New_York'), -240);
});

test('timezone comparison and business-hours check use the searched location calendar', () => {
  const utc = new Date('2026-12-10T15:00:00.000Z');
  assert.equal(getBusinessHoursStatus(utc, 'Europe/London').inHours, true);
});

test('Tools navigation is available to every existing signed-in role without adding a new role', () => {
  const tools = NAV.find((item) => item.to === '/tools');
  assert.ok(tools);
  assert.deepEqual([...tools.roles].sort(), Object.keys(ROLES).sort());
});

test('unreadable personal data is reported without mutating its stored bytes', () => {
  const storage = fakeStorage();
  const key = personalStorageKey('employee-a', 'notes');
  const invalid = '{broken json';
  storage.setItem(key, invalid);
  const result = readPersonalData('employee-a', 'notes', storage);
  assert.ok(result.error);
  assert.equal(storage.getItem(key), invalid);
});

test('world clock uses the browser detected IANA timezone for the default local clock', () => {
  assert.equal(getBrowserTimeZone(), Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
});

test('world clock labels daytime and nighttime using the displayed city time', () => {
  const earlyMorning = new Date('2026-12-10T05:00:00.000Z');
  const afternoon = new Date('2026-12-10T14:00:00.000Z');
  assert.equal(getDayNightLabel(earlyMorning, 'UTC'), 'Nighttime');
  assert.equal(getDayNightLabel(afternoon, 'UTC'), 'Daytime');
});

test('world clock time labels explicitly include AM or PM', () => {
  assert.match(formatClock(new Date('2026-12-10T05:00:00.000Z'), 'UTC'), /AM/);
  assert.match(formatClock(new Date('2026-12-10T17:00:00.000Z'), 'UTC'), /PM/);
});

test('searched location day/night uses solar position rather than fixed clock hours', () => {
  const johnstown = { latitude: 40.3344, longitude: -104.9122 };
  assert.equal(getSolarDayNightLabel(new Date('2026-12-10T00:00:00.000Z'), johnstown.latitude, johnstown.longitude), 'Nighttime');
  assert.equal(getSolarDayNightLabel(new Date('2026-12-10T15:00:00.000Z'), johnstown.latitude, johnstown.longitude), 'Daytime');
});

test('outreach calculator calculates replies, interested, not interested and client rates only', () => {
  const result = calculateOutreach({
    emailsSent: 500, repliesReceived: 75, interestedReplies: 30,
    notInterestedReplies: 35, clientsWon: 5,
  });
  assert.equal(result.replyRate, 15);
  assert.equal(result.interestedReplyRate, 6);
  assert.ok(Math.abs(result.notInterestedReplyRate - 7) < 1e-9);
  assert.equal(result.interestedShareOfReplies, 40);
  assert.equal(result.notInterestedShareOfReplies, 46.666666666666664);
  assert.equal(result.otherReplies, 10);
  assert.equal(result.clientConversionRate, 1);
  assert.equal(result.closeRateFromInterest, 16.666666666666664);
  assert.equal('meetingRate' in result, false);
  assert.equal('meetingsBooked' in result, false);
});

test('outreach calculator handles empty denominators without inventing rates', () => {
  const result = calculateOutreach({ emailsSent: 0, repliesReceived: 0, interestedReplies: 0, notInterestedReplies: 0, clientsWon: 0 });
  assert.equal(result.replyRate, null);
  assert.equal(result.interestedReplyRate, null);
  assert.equal(result.notInterestedReplyRate, null);
  assert.equal(result.clientConversionRate, null);
});

test('Geoapify location search builds a city query URL and normalizes IANA time zones', () => {
  const url = new URL(buildLocationSearchUrl('Johnstown, Colorado, United States', 'test-browser-key'));
  assert.equal(url.origin, 'https://api.geoapify.com');
  assert.equal(url.pathname, '/v1/geocode/search');
  assert.equal(url.searchParams.get('text'), 'Johnstown, Colorado, United States');
  assert.equal(url.searchParams.get('type'), 'city');
  assert.equal(url.searchParams.get('apiKey'), 'test-browser-key');
  const matches = normalizeLocationSearchResults({ results: [
    { place_id: 'johnstown-1', city: 'Johnstown', state: 'Colorado', country: 'United States', formatted: 'Johnstown, Colorado, United States', timezone: { name: 'America/Denver' }, lat: 40.3344, lon: -104.9122 },
    { place_id: 'missing-tz', city: 'Missing Timezone', country: 'United States', lat: 10, lon: 10 },
    { place_id: 'bad-tz', city: 'Invalid Zone', country: 'United States', timezone: { name: 'Mars/Unknown' }, lat: 10, lon: 10 },
  ] });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].city, 'Johnstown');
  assert.equal(matches[0].area, 'Colorado');
  assert.equal(matches[0].country, 'United States');
  assert.equal(matches[0].timezone, 'America/Denver');
  assert.equal(matches[0].latitude, 40.3344);
  assert.equal(matches[0].longitude, -104.9122);
});

test('Geoapify location search rejects empty, short and unconfigured searches', () => {
  assert.throws(() => buildLocationSearchUrl(' ', 'test-key'), /at least 2 characters/);
  assert.throws(() => buildLocationSearchUrl('A', 'test-key'), /at least 2 characters/);
  assert.throws(() => buildLocationSearchUrl('Johnstown, Colorado'), /VITE_GEOAPIFY_API_KEY/);
});
