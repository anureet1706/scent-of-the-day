import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_CITY, OCCASIONS, backfillWearFormats, displayName, formatLabel, fragranceFormat, fragranceKey, fragranceLabel,
  STORAGE_KEY, groupWearsByDate, hasWearOnDate, loadState, normalizeBackup, normalizeCollection, recordSkip, updateSavedState,
  shelfCount, validSprays, appendWear, QUICK_WEAR_WINDOW, mergeSkips, backupIsDue, validCompliments,
} from '../data.js';
import { summarizeWears, wearStatsByVessel, fragranceDossier } from '../insights.js';
import { projectionTier, recommend, replacePick, selectPicks } from '../picks.js';
import { findCities, reverseGeocodeCity } from '../weather.js';

const collection = normalizeCollection(JSON.parse(readFileSync(new URL('../data/collection.json', import.meta.url))));
const date = new Date(2026, 11, 25);
const cold = { high: -5, low: -16, wind: 32, condition: 'Overcast' };
const scenarios = [
  { name: 'Family dinner on a cold, windy day', occasion: 'Family',
    instruction: 'family dinner', ceiling: 'moderate', weather: cold },
  { name: 'Long flight, close quarters', occasion: 'Flight',
    instruction: 'long flight, close quarters', ceiling: 'soft', weather: cold },
  { name: 'Office on a cold day', occasion: 'Office', instruction: '',
    ceiling: 'moderate', weather: { ...cold, wind: 10 } },
];

for (const scenario of scenarios) {
  const { context, ranked } = recommend({
    collection, selectedOccasion: scenario.instruction ? 'Casual' : scenario.occasion,
    instruction: scenario.instruction, weather: scenario.weather, date, wears: [],
  });
  assert.equal(context.occasion, scenario.occasion);
  assert.equal(context.projectionCeiling, scenario.ceiling);
  const picks = selectPicks(ranked);
  const seen = new Set(picks.map(pick => fragranceKey(pick.fragrance)));
  const shuffled = selectPicks(ranked, picks, seen);
  assert.ok(picks.length > 0);
  assert.equal(picks.length, Math.min(3, ranked.length));
  assert.equal(seen.size, picks.length);
  assert.equal(shuffled.length, picks.length);
  const allowed = scenario.ceiling === 'soft' ? ['soft'] : ['soft', 'moderate'];
  assert.ok(ranked.every(({ fragrance }) => fragrance.status === 'owned' && allowed.includes(projectionTier(fragrance))));
  if (ranked.length >= 6) assert.ok(shuffled.every(pick => !picks.includes(pick)));

  console.log('\n' + scenario.name);
  for (const { fragrance, reason } of picks) {
    console.log(fragrance.house + ' · ' + displayName(fragrance) + ' [' + projectionTier(fragrance) + '] — ' + reason);
  }
  if (picks.length < 3) console.log('Only ' + picks.length + ' fit this projection ceiling.');
}

const warm = { house: 'Fixture', status: 'owned', seasons: ['Winter'], notes: ['Amber', 'Tobacco', 'Vanilla'] };
const fixture = normalizeCollection([
  { ...warm, id: 'heavy', name: 'Heavy', occasions: OCCASIONS, projection: 'Heavy' },
  { ...warm, id: 'conflicting', name: 'Conflicting ratings', occasions: OCCASIONS, projection: 'Moderate', projection_score: 8.2 },
  { ...warm, id: 'unverified', name: 'Unverified', occasions: OCCASIONS, projection: 'unknown' },
  { ...warm, id: 'weather', name: 'Warm weather fit', occasions: ['Date'], projection: 'Moderate' },
  { ...warm, id: 'office', name: 'Office fit', occasions: ['Office'], projection: 'Moderate', notes: ['Lemon'], seasons: ['Summer'] },
  { ...warm, id: 'second', name: 'Another office fit', occasions: ['Office'], projection: 'Moderate', notes: ['Amber'] },
  { ...warm, id: 'soft', name: 'Quiet', occasions: OCCASIONS, projection: 'Soft', notes: ['Musk'] },
]);
const rank = (selectedOccasion, instruction = '', skips = [], occasionIsExplicit = false) => recommend({
  collection: fixture, selectedOccasion, instruction, weather: cold, date, wears: [], skips, occasionIsExplicit,
}).ranked;
for (const occasion of ['Office', 'Family', 'Flight', 'Casual']) {
  for (const instruction of ['', 'Dinner at 7']) {
    const picks = rank(occasion, instruction, [], true);
    assert.ok(picks.length > 0);
    assert.ok(picks.every(({ fragrance }) => ['soft', 'moderate'].includes(projectionTier(fragrance))));
    if (instruction === 'Dinner at 7') assert.ok(picks[0].fragrance.occasions.includes(occasion));
  }
}
assert.ok(rank('Casual', 'dinner at 7').some(({ fragrance }) => fragrance.id === 'heavy'));
for (const occasion of ['Date', 'Evening out']) {
  assert.ok(rank(occasion).some(({ fragrance }) => fragrance.id === 'heavy'));
  for (const instruction of ['nothing too strong', 'close quarters', 'small space', 'something subtle',
    'Dinner in a small apartment', 'No loud fragrance please']) {
    assert.equal(rank(occasion, instruction)[0].fragrance.id, 'soft');
  }
}
const office = rank('Office');
assert.ok(office.findIndex(pick => pick.fragrance.id === 'office') < office.findIndex(pick => pick.fragrance.id === 'weather'));
const chosen = selectPicks(office);
const skipped = chosen[1].fragrance;
const replacement = replacePick(office, chosen, skipped.id);
assert.equal(replacement.length, 3);
assert.equal(replacement[0], chosen[0]);
assert.equal(replacement[2], chosen[2]);
assert.ok(!chosen.includes(replacement[1]));
assert.deepEqual(replacePick(chosen, chosen, skipped.id), [chosen[0], chosen[2]]);

const initial = { version: 1, settings: { city: DEFAULT_CITY, occasion: 'Office' }, wears: [], collection: null };
const savedOffice = normalizeBackup(initial).settings;
assert.equal(savedOffice.occasionIsExplicit, true);
assert.ok(rank(savedOffice.occasion, 'office formal dinner', [], savedOffice.occasionIsExplicit)
  .every(({ fragrance }) => projectionTier(fragrance) !== 'strong'));
assert.equal(normalizeBackup({ ...initial, settings: { city: DEFAULT_CITY, occasion: 'Casual' } })
  .settings.occasionIsExplicit, false);
assert.equal(normalizeBackup({ ...initial, settings: { city: DEFAULT_CITY, occasion: 'Casual', occasionIsExplicit: true } })
  .settings.occasionIsExplicit, true);
const oldDeviceCity = { label: 'Current location', latitude: 43.45, longitude: -80.49 };
assert.deepEqual(normalizeBackup({ ...initial, settings: { city: oldDeviceCity } }).settings.city, DEFAULT_CITY);
const first = office[0].fragrance;
let skips = normalizeBackup(initial).skips;
for (let count = 0; count < 3; count++) skips = recordSkip(skips, first);
const restored = normalizeBackup(JSON.parse(JSON.stringify({ ...initial, skips })));
assert.equal(restored.skips[0].count, 3);
assert.notEqual(rank('Office', '', restored.skips)[0].fragrance.id, first.id);

const grisCharnel = collection.filter(item => item.house === 'BDK Parfums' && displayName(item).startsWith('Gris Charnel'));
const decant = grisCharnel.find(item => item.size_ml === 1);
const bottle = grisCharnel.find(item => item.size_ml === 100);
assert.equal(fragranceLabel(decant), 'Gris Charnel · BDK Parfums · 1 ml decant');
assert.equal(fragranceLabel(bottle), 'Gris Charnel EDP · BDK Parfums · 100 ml bottle');
assert.equal(formatLabel({ name: 'Example (7.5ml Travel Spray)' }), '7.5 ml travel spray');
assert.equal(shelfCount(collection), '133 vessels · 126 fragrances');
assert.equal(displayName({ name: 'EX NIHILO — Ex Nihilo Blue Talisman EDP (7.5ml Travel Spray)', house: 'Ex Nihilo' }), 'Blue Talisman EDP');
assert.equal(displayName({ name: 'Talisman Extrait Welton x Chris Collins', house: 'Welton x Chris Collins' }), 'Talisman Extrait');
assert.equal(displayName({ name: 'Bleu de Chanel EDP', house: 'Chanel' }), 'Bleu de Chanel EDP');
const oldWear = { id: 'legacy', fragranceId: decant.id, name: decant.name, house: decant.house,
  date: '2026-12-25', occasion: 'Office', rating: null, note: '' };
const bottleWear = { ...oldWear, id: 'bottle', fragranceId: bottle.id, name: bottle.name,
  format: fragranceFormat(bottle) };
const wearBackup = normalizeBackup({ ...initial, wears: [oldWear, bottleWear] });
const migrated = backfillWearFormats(wearBackup.wears, [bottle], grisCharnel);
assert.equal(formatLabel(migrated[0]), '1 ml decant');
assert.equal(formatLabel(migrated[1]), '100 ml bottle');
assert.equal(formatLabel(backfillWearFormats([migrated[1]], [{ ...bottle, size_ml: 50 }])[0]), '100 ml bottle');
assert.equal(formatLabel(backfillWearFormats([oldWear], [bottle])[0]), 'Size and kind unknown');
const totals = summarizeWears(grisCharnel, migrated, '2026-12-25').mostWorn;
assert.equal(totals[0].count, 2);
assert.ok(totals[0].name.endsWith('1 ml decant / 100 ml bottle'));
console.log('Verified distinct bottle and decant labels, legacy wear backfill, and preserved wear snapshots.');

const backdatedWear = { ...bottleWear, id: 'backdated', date: '2026-12-24', sprays: null, occasion: 'Flight' };
const firstWear = { ...bottleWear, id: 'first', sprays: 2, occasion: 'Casual', rating: 3, note: 'Morning' };
const secondWear = { ...bottleWear, id: 'second', sprays: 4, occasion: 'Evening out', rating: 5, note: 'Dinner' };
const decantWear = { ...oldWear, id: 'decant', sprays: 0, occasion: 'Family' };
const sameDay = normalizeBackup({ ...initial, wears: [backdatedWear, secondWear, decantWear, firstWear] }).wears;
assert.equal(sameDay.length, 4);
assert.deepEqual(sameDay.slice(1).map(({ id, sprays, occasion, rating, note }) => [id, sprays, occasion, rating, note]), [
  ['second', 4, 'Evening out', 5, 'Dinner'],
  ['decant', 0, 'Family', null, ''],
  ['first', 2, 'Casual', 3, 'Morning'],
]);
assert.equal(sameDay[0].sprays, null);
const grouped = groupWearsByDate(sameDay);
assert.deepEqual(grouped.map(([day, entries]) => [day, entries.map(entry => entry.id)]), [
  ['2026-12-25', ['second', 'decant', 'first']],
  ['2026-12-24', ['backdated']],
]);
assert.ok(hasWearOnDate(sameDay, bottle.id, '2026-12-25'));
assert.ok(hasWearOnDate(sameDay, decant.id, '2026-12-25'));
assert.ok(!hasWearOnDate(sameDay, decant.id, '2026-12-24'));
assert.ok(hasWearOnDate(sameDay.filter(item => item.id !== 'second'), bottle.id, '2026-12-25'));
assert.deepEqual([0, 1, 20, 21, 1.5].map(validSprays), [false, true, true, false, false]);
assert.equal(wearStatsByVessel(sameDay).get(bottle.id).ratingTotal, 8);
assert.equal(wearStatsByVessel(sameDay).get(bottle.id).ratingCount, 2);
const wearStats = summarizeWears(grisCharnel, sameDay, '2026-12-25');
assert.equal(wearStats.totalWears, 4);
assert.equal(wearStats.mostWorn[0].count, 4);
assert.equal(wearStats.byOccasion.reduce((sum, [, count]) => sum + count, 0), 4);
assert.equal(wearStats.streak, 2);
assert.equal(wearStats.calendar.filter(day => day.logged).length, 2);
console.log('Verified backdated and same-day wear entries, sprays, date grouping, badges, counts, and streaks.');

const personal = normalizeBackup({ ...initial, lastBackup: '2026-11-25', wears: [
  { ...firstWear, compliments: 2, complimentContext: 'Family dinner' },
  { ...decantWear, compliments: 1, rating: 5 },
  backdatedWear,
] });
assert.equal(personal.wears[0].complimentContext, 'Family dinner');
assert.equal(personal.wears[2].compliments, undefined);
assert.deepEqual(fragranceDossier(bottle, grisCharnel, personal.wears), {
  count: 3, last: '2026-12-25', ratingTotal: 8, ratingCount: 2, compliments: 3, complimentEntries: 2,
});
assert.equal(summarizeWears(grisCharnel, personal.wears, '2026-12-25').totalCompliments, 3);
assert.equal(summarizeWears(grisCharnel, personal.wears, '2026-12-25').mostComplimented[0].count, 3);
assert.equal(normalizeCollection([{ ...bottle, remaining_ml: 0 }])[0].remaining_ml, 0);
assert.deepEqual([-1, 0, 99, 100, null].map(validCompliments), [false, true, true, false, false]);
assert.equal(personal.lastBackup, '2026-11-25');
assert.equal(backupIsDue(personal.lastBackup, '2026-12-25'), false);
assert.equal(backupIsDue(personal.lastBackup, '2026-12-26'), true);
assert.equal(backupIsDue(null, '2026-12-26'), true);
assert.equal(shelfCount(summarizeWears(collection, [], '2026-12-25').never.flatMap(item => item.formats)), shelfCount(collection));
assert.equal(summarizeWears(grisCharnel, personal.wears, '2026-12-25').never.length, 0);
console.log('Verified profile dossier aggregation, compliments, backup snapshots, and reminders.');

const browserGlobals = ['localStorage', 'navigator'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
const savedData = new Map();
let writeQueue = Promise.resolve();
let writeLocks = 0;
try {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => savedData.get(key) ?? null, setItem: (key, value) => savedData.set(key, value),
  } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: {
    request(key, update) {
      assert.equal(key, STORAGE_KEY);
      writeLocks++;
      const pending = writeQueue.then(update);
      writeQueue = pending;
      return pending;
    },
  } } });
  await Promise.all([
    updateSavedState(current => ({ ...current, wears: [firstWear, ...current.wears] })),
    updateSavedState(current => ({ ...current, wears: [decantWear, ...current.wears] })),
    updateSavedState(current => ({ ...current, skips: recordSkip(current.skips, first) })),
  ]);
  assert.deepEqual(loadState().state.wears.map(entry => entry.id), ['decant', 'first']);
  assert.equal(loadState().state.skips[0].count, 1);
  assert.equal(writeLocks, 3);
  const quickFirst = { ...bottleWear, id: 'quick-first', quickLoggedAt: 10000 };
  const quickDouble = { ...quickFirst, id: 'quick-double', quickLoggedAt: 10120 };
  const secondVessel = { ...decantWear, id: 'quick-decant', quickLoggedAt: 10150 };
  const later = { ...quickFirst, id: 'quick-later', quickLoggedAt: 10000 + QUICK_WEAR_WINDOW + 1 };
  const [firstSaved, duplicate, distinct] = await Promise.all([quickFirst, quickDouble, secondVessel]
    .map(entry => updateSavedState(current => appendWear(current, entry))));
  assert.ok(firstSaved && distinct);
  assert.equal(duplicate, null);
  assert.ok(await updateSavedState(current => appendWear(current, later)));
  assert.deepEqual(loadState().state.wears.slice(0, 3).map(entry => entry.id), ['quick-later', 'quick-decant', 'quick-first']);
  assert.equal(mergeSkips(loadState().state.skips, restored.skips)[0].count, 4);
} finally {
  for (const [name, descriptor] of browserGlobals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
}
console.log('Verified simultaneous wear and skip updates read the latest saved data.');
console.log('Verified rapid-repeat protection, later rewears, independent vessels, and skip undo merging.');

const originalFetch = globalThis.fetch;
const deviceCoordinates = { latitude: 43.45164, longitude: -80.49251 };
let locationResponse = { city: 'Kitchener', locality: 'City Commercial Core', principalSubdivision: 'Ontario' };
try {
  globalThis.fetch = async input => {
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, 'https://api.bigdatacloud.net/data/reverse-geocode-client');
    assert.equal(url.searchParams.get('latitude'), String(deviceCoordinates.latitude));
    assert.equal(url.searchParams.get('longitude'), String(deviceCoordinates.longitude));
    assert.equal(url.searchParams.get('localityLanguage'), 'en');
    return new Response(JSON.stringify(locationResponse));
  };
  const city = await reverseGeocodeCity(deviceCoordinates);
  assert.deepEqual(city, { label: 'Kitchener, Ontario', latitude: 43.452, longitude: -80.493 });
  assert.equal(normalizeBackup({ ...initial, settings: { city } }).settings.city.label, 'Kitchener, Ontario');
  locationResponse = { city: '', locality: 'St. Jacobs', principalSubdivision: 'Ontario' };
  assert.equal((await reverseGeocodeCity(deviceCoordinates)).label, 'St. Jacobs, Ontario');
  locationResponse = { city: '', locality: '', principalSubdivision: 'Ontario' };
  await assert.rejects(reverseGeocodeCity(deviceCoordinates), /No city or locality/);
  globalThis.fetch = async input => {
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, 'https://geocoding-api.open-meteo.com/v1/search');
    assert.equal(url.searchParams.get('name'), 'Kitchener');
    const region = { admin1: 'Ontario', country: 'Canada', country_code: 'CA' };
    return new Response(JSON.stringify({ results: [
      { ...region, ...deviceCoordinates, name: 'Kitchener', feature_code: 'PPL' },
      { ...region, latitude: 45.9, longitude: -81.7, name: 'Kitchener Island', feature_code: 'ISL' },
      { ...region, latitude: 45.8, longitude: -81.6, name: 'Kitchener Island', feature_code: 'ISL' },
    ] }));
  };
  assert.deepEqual((await findCities('Kitchener, Ontario')).map(city => city.label), ['Kitchener, Ontario, Canada']);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('Verified city search, device city resolution, locality fallback, and saved location migration.');
console.log('\nProjection ceilings, occasion priority, targeted replacement, and skip backup checks passed.');
