const STORAGE_PREFIX = 'zarrar:personal-tools:v1';

/** Build a Geoapify geocoding URL for a manually submitted city/town search.
 * The browser key must be restricted to the CRM's allowed HTTP referrers in Geoapify.
 */
export function buildLocationSearchUrl(query, apiKey) {
  const term = String(query || '').trim();
  if (term.length < 2) throw new Error('Enter at least 2 characters to search for a location.');
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('Location search is not configured. Add VITE_GEOAPIFY_API_KEY to the app environment.');
  const url = new URL('https://api.geoapify.com/v1/geocode/search');
  url.searchParams.set('text', term);
  url.searchParams.set('type', 'city');
  url.searchParams.set('limit', '8');
  url.searchParams.set('lang', 'en');
  url.searchParams.set('format', 'json');
  url.searchParams.set('apiKey', key);
  return url.toString();
}

/** Convert Geoapify place results to safe, IANA-time-zone-aware clock entries. */
export function normalizeLocationSearchResults(payload) {
  if (!payload || payload.error) return [];
  return (Array.isArray(payload.results) ? payload.results : []).map((place) => {
    const timezone = place?.timezone?.name;
    if (!place || !timezone) return null;
    try { new Intl.DateTimeFormat('en', { timeZone: timezone }).format(new Date()); }
    catch { return null; }
    const city = place.city || place.name || place.suburb || place.county;
    if (!city) return null;
    const latitude = Number(place.lat);
    const longitude = Number(place.lon);
    return {
      id: `place-${place.place_id || `${city}-${timezone}`}`,
      city: String(city),
      area: String(place.state || place.county || place.suburb || ''),
      country: String(place.country || ''),
      formatted: String(place.formatted || [city, place.state, place.country].filter(Boolean).join(', ')),
      timezone: String(timezone),
      latitude: Number.isFinite(latitude) ? latitude : null,
      longitude: Number.isFinite(longitude) ? longitude : null,
      local: false,
    };
  }).filter(Boolean);
}

export function getBrowserTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}

export function personalStorageKey(userId, kind) {
  if (!userId || !kind) throw new Error('A signed-in employee ID and data type are required.');
  return `${STORAGE_PREFIX}:${encodeURIComponent(String(userId))}:${kind}`;
}

export function readPersonalData(userId, kind, storage) {
  const key = personalStorageKey(userId, kind);
  try {
    const store = storage || globalThis.localStorage;
    const raw = store.getItem(key);
    if (!raw) return { data: [], error: null, exists: false };
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || parsed.kind !== kind || !Array.isArray(parsed.items)) {
      return { data: [], error: 'Saved data has an unsupported format. Export or repair the original backup before replacing it.', exists: true, raw };
    }
    const checked = validatePersonalBackup(parsed, kind);
    if (!checked.ok) return { data: [], error: `${checked.error} Your saved data was left untouched.`, exists: true, raw };
    return { data: checked.items, error: null, exists: true };
  } catch (error) {
    return { data: [], error: `Could not read this browser's saved data: ${error.message}`, exists: false };
  }
}

export function writePersonalData(userId, kind, items, storage) {
  const key = personalStorageKey(userId, kind);
  try {
    const store = storage || globalThis.localStorage;
    store.setItem(key, JSON.stringify({ version: 1, kind, items }));
    return { ok: true, error: null };
  } catch (error) {
    const quota = error?.name === 'QuotaExceededError' || error?.code === 22 || error?.code === 1014;
    return { ok: false, error: quota
      ? 'Browser storage is full. Your previous saved data has not been removed. Export a backup or delete items you no longer need.'
      : `The browser could not save your changes: ${error.message}` };
  }
}

/** Read small UI state for productivity tools, namespaced to the signed-in employee. */
export function readToolState(userId, kind, fallback, storage) {
  if (!userId || !kind) return { data: fallback, error: 'A signed-in employee is required to load saved tool data.' };
  const key = personalStorageKey(userId, `tool-${kind}`);
  try {
    const store = storage || globalThis.localStorage;
    const raw = store.getItem(key);
    if (!raw) return { data: fallback, error: null, exists: false };
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || parsed.kind !== `tool-${kind}` || !Object.prototype.hasOwnProperty.call(parsed, 'data')) {
      return { data: fallback, error: 'Saved tool data has an unsupported format. It was left untouched.', exists: true };
    }
    return { data: parsed.data, error: null, exists: true };
  } catch (error) {
    return { data: fallback, error: `Could not read saved tool data: ${error.message}`, exists: false };
  }
}

/** Persist tool state without sending it to Appwrite or another server. */
export function writeToolState(userId, kind, data, storage) {
  if (!userId || !kind) return { ok: false, error: 'A signed-in employee is required to save tool data.' };
  const key = personalStorageKey(userId, `tool-${kind}`);
  try {
    const store = storage || globalThis.localStorage;
    store.setItem(key, JSON.stringify({ version: 1, kind: `tool-${kind}`, data }));
    return { ok: true, error: null };
  } catch (error) {
    const quota = error?.name === 'QuotaExceededError' || error?.code === 22 || error?.code === 1014;
    return { ok: false, error: quota
      ? 'Browser storage is full. Your previous saved tool data has not been removed.'
      : `The browser could not save this tool data: ${error.message}` };
  }
}

export function validatePersonalBackup(payload, kind) {
  if (!payload || payload.version !== 1 || payload.kind !== kind || !Array.isArray(payload.items)) {
    return { ok: false, error: `This file is not a valid ${kind} backup.` };
  }
  if (payload.items.length > 5000) return { ok: false, error: 'The backup contains too many items.' };
  const valid = payload.items.every((item) => {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || item.id.length > 160) return false;
    if (kind === 'notes') return typeof item.title === 'string' && typeof item.content === 'string'
      && Array.isArray(item.checklist || []) && (item.checklist || []).every((x) => x && typeof x.id === 'string' && typeof x.text === 'string' && typeof x.done === 'boolean')
      && (item.reminderAt == null || (typeof item.reminderAt === 'string' && !Number.isNaN(Date.parse(item.reminderAt))));
    if (kind === 'snippets') return typeof item.title === 'string' && typeof item.category === 'string' && typeof item.content === 'string';
    return false;
  });
  if (!valid) return { ok: false, error: 'One or more backup items are invalid.' };
  const maxChars = 100000;
  const tooLarge = payload.items.some((item) => JSON.stringify(item).length > maxChars);
  if (tooLarge) return { ok: false, error: 'A backup item is too large to import safely.' };
  return { ok: true, items: payload.items };
}

export function localDateParts(date = new Date(), timezone = getBrowserTimeZone()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
}

export function timeZoneOffsetMinutes(date, timezone) {
  const p = localDateParts(date, timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const rounded = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((asUtc - rounded) / 60000);
}

export function formatClock(date, timezone) {
  return new Intl.DateTimeFormat('en', {
    timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h12',
  }).format(date);
}

export function getDayNightLabel(date, timezone) {
  const { hour } = localDateParts(date, timezone);
  return hour >= 6 && hour < 18 ? 'Daytime' : 'Nighttime';
}

/** Solar-horizon day/night estimate for geocoded places (NOAA solar-position equations). */
export function getSolarDayNightLabel(date, latitude, longitude) {
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!(date instanceof Date) || Number.isNaN(date.getTime()) || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return 'Nighttime';
  }
  const radians = Math.PI / 180;
  const degrees = 180 / Math.PI;
  const julianDay = date.getTime() / 86400000 + 2440587.5;
  const century = (julianDay - 2451545) / 36525;
  const meanLongitude = ((280.46646 + century * (36000.76983 + century * 0.0003032)) % 360 + 360) % 360;
  const meanAnomaly = (357.52911 + century * (35999.05029 - 0.0001537 * century)) * radians;
  const eccentricity = 0.016708634 - century * (0.000042037 + 0.0000001267 * century);
  const equationCenter = Math.sin(meanAnomaly) * (1.914602 - century * (0.004817 + 0.000014 * century))
    + Math.sin(2 * meanAnomaly) * (0.019993 - 0.000101 * century)
    + Math.sin(3 * meanAnomaly) * 0.000289;
  const trueLongitude = meanLongitude + equationCenter;
  const omega = (125.04 - 1934.136 * century) * radians;
  const apparentLongitude = (trueLongitude - 0.00569 - 0.00478 * Math.sin(omega)) * radians;
  const meanObliquity = 23 + (26 + (21.448 - century * (46.815 + century * (0.00059 - century * 0.001813))) / 60) / 60;
  const correctedObliquity = (meanObliquity + 0.00256 * Math.cos(omega)) * radians;
  const declination = Math.asin(Math.sin(correctedObliquity) * Math.sin(apparentLongitude));
  const y = Math.tan(correctedObliquity / 2) ** 2;
  const eqTime = 4 * degrees * (y * Math.sin(2 * meanLongitude * radians)
    - 2 * eccentricity * Math.sin(meanAnomaly)
    + 4 * eccentricity * y * Math.sin(meanAnomaly) * Math.cos(2 * meanLongitude * radians)
    - 0.5 * y * y * Math.sin(4 * meanLongitude * radians)
    - 1.25 * eccentricity * eccentricity * Math.sin(2 * meanAnomaly));
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const solarMinutes = ((utcMinutes + eqTime + 4 * lon) % 1440 + 1440) % 1440;
  let hourAngle = solarMinutes / 4 - 180;
  if (hourAngle < -180) hourAngle += 360;
  const hourAngleRadians = hourAngle * radians;
  const latitudeRadians = lat * radians;
  const cosineZenith = Math.sin(latitudeRadians) * Math.sin(declination)
    + Math.cos(latitudeRadians) * Math.cos(declination) * Math.cos(hourAngleRadians);
  const solarElevation = 90 - Math.acos(Math.min(1, Math.max(-1, cosineZenith))) * degrees;
  return solarElevation > 0 ? 'Daytime' : 'Nighttime';
}

export function formatZonedDate(date, timezone, options = {}) {
  return new Intl.DateTimeFormat('en', {
    timeZone: timezone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', ...options,
  }).format(date);
}

export function offsetLabel(minutes) {
  const sign = minutes >= 0 ? '+' : '−';
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return `UTC${sign}${hours}${mins ? `:${String(mins).padStart(2, '0')}` : ''}`;
}


export function getBusinessHoursStatus(date, timezone) {
  const p = localDateParts(date, timezone);
  // weekday is computed from the actual instant's zoned calendar date, not the device locale.
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short' }).format(date);
  const isWeekday = !['Sat', 'Sun'].includes(weekday);
  const inHours = isWeekday && (p.hour > 9 || (p.hour === 9 && p.minute >= 0)) && p.hour < 17;
  return { inHours, label: inHours ? 'Within typical business hours (09:00–17:00)' : 'Outside typical business hours' };
}

export function calculateOutreach({
  emailsSent = 0,
  repliesReceived = 0,
  interestedReplies = 0,
  notInterestedReplies = 0,
  clientsWon = 0,
}) {
  const n = (value) => Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0);
  const sent = n(emailsSent);
  const replies = n(repliesReceived);
  const interested = n(interestedReplies);
  const notInterested = n(notInterestedReplies);
  const won = n(clientsWon);
  const rate = (count, denominator) => denominator > 0 ? (count / denominator) * 100 : null;
  return {
    emailsSent: sent,
    repliesReceived: replies,
    interestedReplies: interested,
    notInterestedReplies: notInterested,
    otherReplies: Math.max(0, replies - interested - notInterested),
    clientsWon: won,
    replyRate: rate(replies, sent),
    interestedReplyRate: rate(interested, sent),
    notInterestedReplyRate: rate(notInterested, sent),
    interestedShareOfReplies: rate(interested, replies),
    notInterestedShareOfReplies: rate(notInterested, replies),
    clientConversionRate: rate(won, sent),
    closeRateFromInterest: rate(won, interested),
  };
}
