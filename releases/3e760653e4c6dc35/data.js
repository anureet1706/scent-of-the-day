export const OCCASIONS = ['Office', 'Casual', 'Date', 'Family', 'Flight', 'Evening out'];
export const SEASONS = ['Spring', 'Summer', 'Fall', 'Winter'];
export const KINDS = ['Full bottle', 'Decant', 'Travel spray'];
export const MIN_SPRAYS = 1;
export const MAX_SPRAYS = 20;
export const QUICK_WEAR_WINDOW = 3000;
export const MAX_COMPLIMENTS = 99;
export const DEFAULT_CITY = {
  label: 'Sherwood Park, Alberta', latitude: 53.5168, longitude: -113.3187,
};

export const fragranceKey = fragrance => fragrance.profile_id || fragrance.id;

export function shelfCount(items) {
  const vessels = items.length;
  const fragrances = new Set(items.map(fragranceKey)).size;
  return vessels + (vessels === 1 ? ' vessel' : ' vessels') + ' · ' + fragrances + (fragrances === 1 ? ' fragrance' : ' fragrances');
}

export const STORAGE_KEY = 'scent-of-the-day:v1';
const clean = value => typeof value === 'string' ? value.trim() : '';
const key = value => clean(value).toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
const validID = value => typeof value === 'string' || Number.isFinite(value);
const list = value => (Array.isArray(value) ? value : clean(value).split(/[,;|]/))
  .map(clean).filter(item => item && item.toLowerCase() !== 'unknown');

export function displayName({ name, house }) {
  const short = name.replace(/\s*\((?:full bottle|\d+(?:\.\d+)?\s*ml(?:\s+travel spray)?)\)\s*$/i, '');
  const words = text => [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
  const plain = word => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const brand = words(house).map(([word]) => plain(word));
  const parts = words(short);
  if (!brand.length || parts.length <= brand.length) return short || name;
  let start = 0;
  let end = parts.length;
  const matchesBrand = index => brand.every((word, position) => word === plain(parts[index + position][0]));
  while (end - start > brand.length && matchesBrand(start)) start += brand.length;
  while (end - start > brand.length && matchesBrand(end - brand.length)) end -= brand.length;
  const begin = start ? parts[start - 1].index + parts[start - 1][0].length : 0;
  const finish = end < parts.length ? parts[end].index : short.length;
  return short.slice(begin, finish).replace(/^[\s:·–—\-]+|[\s:·–—\-]+$/gu, '') || name;
}

export function fragranceFormat({ name, kind, size_ml }) {
  const suffix = clean(name).match(/\((?:(\d+(?:\.\d+)?)\s*ml(?:\s+(travel spray))?|(full bottle))\)\s*$/i);
  const suppliedKind = key(kind) === 'unknown' ? '' : clean(kind);
  const type = suffix?.[2] || suppliedKind || suffix?.[3] || '';
  const size = [size_ml, suffix?.[1]].map(Number).find(amount => Number.isFinite(amount) && amount > 0);
  return {
    kind: KINDS.find(item => key(item) === key(type)) ?? type,
    size_ml: size ?? null,
  };
}

export function formatLabel(item) {
  const { kind, size_ml } = fragranceFormat(item.format ?? item);
  const type = kind === 'Full bottle' ? 'bottle' : kind.toLowerCase();
  if (size_ml && type) return size_ml + ' ml ' + type;
  if (size_ml) return size_ml + ' ml, kind unknown';
  return type ? type + ', size unknown' : 'Size and kind unknown';
}

export function fragranceLabel(item, formats = [formatLabel(item)]) {
  return [displayName(item), item.house, [...formats].join(' / ')].join(' · ');
}

export function backfillWearFormats(wears, collection, bundled = []) {
  const itemsById = new Map([...bundled, ...collection].map(item => [item.id, item]));
  return wears.map(entry => {
    const item = itemsById.get(entry.fragranceId);
    return entry.format || !item ? entry : { ...entry, format: fragranceFormat(item) };
  });
}

export function dateIsValid(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function tags(value, options, aliases = {}) {
  return [...new Set(list(value).map(item => {
    const name = key(item);
    return Object.prototype.hasOwnProperty.call(aliases, name) ? aliases[name] :
      options.find(option => key(option) === name) ?? item;
  }))];
}

function noteList(notes) {
  if (notes && typeof notes === 'object' && !Array.isArray(notes)) {
    return [...new Set(['top', 'middle', 'heart', 'base'].flatMap(level => list(notes[level])))];
  }
  return [...new Set(list(notes))];
}

function noteLayers(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const layers = { top: list(value.top), heart: [...new Set([...list(value.middle), ...list(value.heart)])], base: list(value.base) };
  return Object.values(layers).some(layer => layer.length) ? layers : null;
}

function photoURL(value) {
  const raw = clean(value);
  if (!raw) return null;
  if (/^\.\/assets\/[a-z0-9-]+\.(?:jpg|png|webp)$/i.test(raw)) return raw;
  try {
    const url = new URL(raw, 'http://local.invalid/');
    if (raw.startsWith('/') && !raw.startsWith('//') && url.hostname === 'local.invalid') return raw;
    return ['http:', 'https:'].includes(url.protocol) && url.hostname !== 'local.invalid' &&
      !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function normalizeCollection(input) {
  if (!Array.isArray(input)) throw new Error('Choose a JSON file with an array of fragrance records.');
  const ids = new Set();
  return input.flatMap((record, index) => {
    if (!record || typeof record !== 'object' || Array.isArray(record) || !clean(record.status)) {
      throw new Error('Record ' + (index + 1) + ' is missing a valid status.');
    }
    if (key(record.status) !== 'owned') return [];
    const id = validID(record.id) ? String(record.id).trim() : '';
    const house = clean(record.house);
    const name = clean(record.name);
    if (!id || !house || !name || ids.has(id)) {
      throw new Error('Owned record ' + (index + 1) + ' needs a unique ID, house and name.');
    }
    ids.add(id);
    const layers = noteLayers(record.note_layers ?? record.notes);
    const remaining = record.remaining_ml;
    return [{
      id, house, name,
      profile_id: clean(record.profile_id) || id,
      ...fragranceFormat(record),
      ...(Number.isFinite(remaining) && remaining >= 0 ? { remaining_ml: remaining } : {}),
      seasons: tags(record.seasons, SEASONS, { autumn: 'Fall', 'all season': 'All seasons', 'all seasons': 'All seasons', 'year round': 'All seasons' }),
      occasions: tags(record.occasions, OCCASIONS, { work: 'Office', 'office safe': 'Office', 'date night': 'Date', 'family gathering': 'Family', travel: 'Flight', evening: 'Evening out', formal: 'Evening out' }),
      longevity: Number.isFinite(record.longevity) ? record.longevity : clean(record.longevity),
      projection: clean(record.projection),
      projection_score: Number.isFinite(record.projection_score) && record.projection_score >= 0 && record.projection_score <= 10
        ? record.projection_score : null,
      scent_family: clean(record.scent_family),
      ...(Number.isFinite(record.scent_rating) && record.scent_rating > 0 && record.scent_rating <= 10 ? { scent_rating: record.scent_rating } : {}),
      notes: key(record.notes) === 'unknown' ? [] : noteList(record.notes),
      ...(layers ? { note_layers: layers } : {}),
      photo_url: photoURL(record.photo_url),
      status: 'owned',
      want_full_bottle: record.want_full_bottle === true,
    }];
  });
}

export function normalizeCity(city) {
  if (!clean(city?.label) || !Number.isFinite(city.latitude) || Math.abs(city.latitude) > 90 ||
      !Number.isFinite(city.longitude) || Math.abs(city.longitude) > 180) return null;
  return { label: clean(city.label), latitude: city.latitude, longitude: city.longitude };
}

export function dateKey(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
}

export function hasWearOnDate(wears, fragranceId, date) {
  return wears.some(entry => entry.fragranceId === fragranceId && entry.date === date);
}

export function validSprays(value) {
  return Number.isSafeInteger(value) && value >= MIN_SPRAYS && value <= MAX_SPRAYS;
}

export function validCompliments(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_COMPLIMENTS;
}

export function backupIsDue(lastBackup, day = dateKey()) {
  return !dateIsValid(lastBackup) || Date.parse(day) - Date.parse(lastBackup) > 30 * 86400000;
}

export function appendWear(state, entry) {
  if (entry.quickLoggedAt && state.wears.some(wear => wear.fragranceId === entry.fragranceId && wear.date === entry.date &&
    wear.quickLoggedAt && Math.abs(wear.quickLoggedAt - entry.quickLoggedAt) < QUICK_WEAR_WINDOW)) return null;
  return { ...state, wears: [entry, ...state.wears] };
}

export function groupWearsByDate(wears) {
  const groups = new Map();
  for (const entry of wears) {
    const day = groups.get(entry.date) ?? [];
    day.push(entry);
    groups.set(entry.date, day);
  }
  return [...groups].sort(([a], [b]) => b.localeCompare(a));
}

export function normalizeWears(input) {
  if (!Array.isArray(input)) throw new Error('The backup is missing a wear log.');
  const ids = new Set();
  return input.map(entry => {
    if (!entry || !clean(entry.id) || !clean(entry.fragranceId) ||
        !clean(entry.name) || !clean(entry.house) || !dateIsValid(entry.date)) {
      throw new Error('The backup contains an invalid wear entry.');
    }
    const id = clean(entry.id);
    const fragranceId = clean(entry.fragranceId);
    if (ids.has(id)) throw new Error('The backup contains duplicate wear entry IDs.');
    ids.add(id);
    return {
      id, fragranceId, name: clean(entry.name), house: clean(entry.house), date: entry.date,
      ...(Number.isSafeInteger(entry.quickLoggedAt) && entry.quickLoggedAt > 0 ? { quickLoggedAt: entry.quickLoggedAt } : {}),
      ...(entry.format ? { format: fragranceFormat(entry.format) } : {}),
      occasion: OCCASIONS.includes(entry.occasion) ? entry.occasion : 'Casual',
      sprays: Number.isSafeInteger(entry.sprays) && entry.sprays >= 0 ? entry.sprays : null,
      rating: Number.isInteger(entry.rating) && entry.rating >= 1 && entry.rating <= 5 ? entry.rating : null,
      note: clean(entry.note).slice(0, 400),
      ...(validCompliments(entry.compliments) ? { compliments: entry.compliments } : {}),
      ...(clean(entry.complimentContext) ? { complimentContext: clean(entry.complimentContext).slice(0, 200) } : {}),
    };
  });
}

function normalizeSkips(input = []) {
  if (!Array.isArray(input)) throw new Error('The backup has invalid skip history.');
  const ids = new Set();
  return input.map(entry => {
    const fragranceId = clean(entry?.fragranceId);
    const name = clean(entry?.name);
    const house = clean(entry?.house);
    const count = entry?.count;
    if (!fragranceId || !name || !house || ids.has(fragranceId) || !Number.isSafeInteger(count) || count < 1) {
      throw new Error('The backup has an invalid skip entry.');
    }
    ids.add(fragranceId);
    return { fragranceId, name, house, count, ...(entry.format ? { format: fragranceFormat(entry.format) } : {}) };
  });
}

export function recordSkip(skips, fragrance) {
  const fragranceId = fragranceKey(fragrance);
  const previous = skips.find(entry => entry.fragranceId === fragranceId);
  const entry = {
    fragranceId, name: fragrance.name, house: fragrance.house,
    format: fragranceFormat(fragrance),
    count: Math.min(Number.MAX_SAFE_INTEGER, (previous?.count ?? 0) + 1),
  };
  return previous ? skips.map(item => item === previous ? entry : item) : [...skips, entry];
}

export function mergeSkips(current, earlier) {
  const byFragrance = new Map(current.map(item => [item.fragranceId, item]));
  for (const item of earlier) {
    const recent = byFragrance.get(item.fragranceId);
    byFragrance.set(item.fragranceId, recent ? { ...recent, count: Math.min(Number.MAX_SAFE_INTEGER, recent.count + item.count) } : item);
  }
  return [...byFragrance.values()];
}

export function normalizeBackup(input) {
  if (input?.version !== 1) throw new Error('Choose a version 1 Scent of the Day backup.');
  const savedCity = normalizeCity(input.settings?.city);
  if (!savedCity) throw new Error('The backup has an invalid city.');
  const city = savedCity.label === 'Current location' ? DEFAULT_CITY : savedCity;
  const occasion = OCCASIONS.includes(input.settings.occasion) ? input.settings.occasion : 'Casual';
  const occasionIsExplicit = typeof input.settings.occasionIsExplicit === 'boolean'
    ? input.settings.occasionIsExplicit : occasion !== 'Casual';
  return {
    version: 1,
    settings: { city, occasion, occasionIsExplicit },
    lastBackup: dateIsValid(input.lastBackup) ? input.lastBackup : null,
    wears: normalizeWears(input.wears),
    skips: normalizeSkips(input.skips),
    collection: input.collection === null ? null : normalizeCollection(input.collection),
  };
}

export function loadState() {
  const defaults = {
    version: 1, settings: { city: DEFAULT_CITY, occasion: 'Casual', occasionIsExplicit: false },
    wears: [], skips: [], collection: null, lastBackup: null,
  };
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return { state: saved ? normalizeBackup(JSON.parse(saved)) : defaults };
  } catch {
    return { state: defaults, warning: 'Your saved data could not be loaded.' };
  }
}

export async function updateSavedState(update) {
  const commit = () => {
    const next = update(loadState().state);
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  };
  return globalThis.navigator?.locks ? navigator.locks.request(STORAGE_KEY, commit) : commit();
}
