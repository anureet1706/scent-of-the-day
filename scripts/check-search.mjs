import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fragranceKey, fragranceLabel, normalizeCollection } from '../data.js';
import { recommend } from '../picks.js';
import { contextCaption, scentProfile } from '../search-intent.js';

const collection = normalizeCollection(JSON.parse(readFileSync(new URL('../data/collection.json', import.meta.url))));
const baseline = {
  collection, selectedOccasion: 'Casual', date: new Date(2026, 11, 26),
  weather: { high: -10, low: -18, wind: 31 },
};
const search = (instruction, options = {}) => recommend({ ...baseline, ...options, instruction });
const rememberedFamily = { selectedOccasion: 'Family', occasionIsExplicit: true };
const cases = [
  ['something sweet', {}, ({ context, ranked }) => {
    assert.deepEqual(context.want, ['sweet']);
    assert.ok(ranked.slice(0, 3).every(pick => pick.matches.includes('sweet')));
  }],
  ['something citrus but high longevity', {}, ({ context, ranked }) => {
    assert.deepEqual(context.want, ['citrus']);
    assert.ok(context.long);
    assert.ok(ranked.slice(0, 3).every(pick => pick.longevity.long && pick.matches.includes('citrus')));
  }],
  ['clubbing, loud, want to stand out', rememberedFamily, ({ context, ranked }) => {
    assert.equal(context.occasion, 'Evening out');
    assert.equal(context.projectionCeiling, null);
    assert.ok(ranked.slice(0, 3).every(pick => pick.projection === 'strong'));
  }],
  ['temple, respectful, light', {}, ({ context, ranked, nearMisses }) => {
    assert.equal(context.projectionCeiling, 'soft');
    assert.equal(context.serene, true);
    assert.equal(context.useOccasion, false);
    assert.ok(ranked.every(pick => pick.projection === 'soft'));
    assert.ok(nearMisses.every(pick => pick.projection === 'moderate' && pick.nearMiss));
  }],
  ['vanilla but not too sweet', {}, ({ context, ranked }) => {
    assert.deepEqual(context.want, ['vanilla']);
    assert.deepEqual(context.less, ['sweet']);
    assert.ok(ranked.slice(0, 3).every(pick => pick.matches.includes('vanilla')));
    assert.match(ranked[0].fragrance.name, /Vanille Havane/);
  }],
  ['NOT sweet, NOT floral, office safe', {}, ({ context, ranked, nearMisses }) => {
    assert.deepEqual(context.avoid, ['sweet', 'floral']);
    assert.equal(context.occasion, 'Office');
    assert.equal(context.projectionCeiling, 'moderate');
    assert.ok(context.softPreference);
    assert.ok([...ranked, ...nearMisses].every(({ fragrance }) => {
      const profile = scentProfile(fragrance);
      return !profile.sweet.signal && !profile.floral.signal;
    }));
  }],
  ['office party', {}, ({ context, ranked }) => {
    assert.deepEqual(context.occasions, ['Office', 'Evening out']);
    assert.equal(context.projectionCeiling, 'moderate');
    assert.ok(ranked[0].occasionFit && ranked[0].eveningFit);
    assert.notDeepEqual(ranked.slice(0, 3).map(pick => pick.fragrance.id), search('office').ranked.slice(0, 3).map(pick => pick.fragrance.id));
  }],
  ['summer beach vacation', {}, ({ context, ranked }) => {
    assert.equal(context.season, 'Summer');
    assert.equal(context.beach, true);
    assert.ok(ranked.slice(0, 3).every(pick => (pick.beach.family || pick.beach.notes.length) && !/heat|cold|windy|snow/.test(pick.reason)));
  }],
  ['something like Bleu de Chanel but different', {}, ({ context, ranked, nearMisses }) => {
    assert.equal(context.reference.label, 'Bleu de Chanel');
    assert.ok([...ranked, ...nearMisses].every(pick => !/Bleu de Chanel/i.test(pick.fragrance.name) && pick.similarity.score > 0));
  }],
  ['asdfgh', rememberedFamily, ({ context }) => {
    assert.equal(contextCaption(context), 'I didn’t catch that — showing Family picks');
  }],
];

const signatures = new Set();
for (const [instruction, options, check] of cases) {
  const result = search(instruction, options);
  check(result);
  const { context, ranked, nearMisses } = result;
  const picks = ranked.slice(0, 3).concat(nearMisses.slice(0, Math.max(0, 3 - ranked.length)));
  assert.equal(picks.length, 3);
  const profileKeys = picks.map(pick => fragranceKey(pick.fragrance)).sort();
  const signature = profileKeys.join('|');
  assert.equal(new Set(profileKeys).size, 3);
  assert.ok(!signatures.has(signature), instruction + ' repeated a trio');
  signatures.add(signature);
  console.log('\n' + instruction + '\n' + [contextCaption(context), ...context.chips.map(chip => chip.label)].filter(Boolean).join(' · '));
  for (const pick of picks) {
    const label = pick.nearMiss ? 'Near miss (' + pick.nearMiss + ')' : 'Pick';
    console.log(label + ' · ' + fragranceLabel(pick.fragrance) + ' · ' + pick.reason);
  }
}

const compound = search('long flight then dinner right after', rememberedFamily);
assert.deepEqual(compound.context.occasions, ['Flight', 'Evening out']);
assert.equal(compound.context.projectionCeiling, 'moderate');
assert.ok(compound.context.softPreference);
assert.ok(compound.context.long);
assert.equal(compound.ranked.slice(0, 3).length, 3);
assert.ok(compound.ranked.slice(0, 3).some(pick => pick.longevity.long));
assert.ok(compound.ranked.slice(0, 3).some(pick => pick.fragrance.projection_score <= 6.4));
assert.ok(compound.ranked.slice(0, 3).every(pick => pick.projection !== 'strong' && /longevity|long-lasting/i.test(pick.reason)));
const removed = search('NOT sweet, NOT floral, office safe', { dismissed: new Set(['avoid:sweet', 'projection:soft']) });
assert.deepEqual(removed.context.avoid, ['floral']);
assert.equal(removed.context.projectionCeiling, 'moderate');
assert.ok(removed.ranked.some(({ fragrance }) => scentProfile(fragrance).sweet.signal));
assert.equal(search('', rememberedFamily).context.fallback, true);
assert.equal(search('workout').context.projectionCeiling, 'soft');
assert.ok(search('workout').context.softPreference);
assert.deepEqual(search('gym').context.want, ['fresh']);
assert.equal(search('interview').context.occasion, 'Office');
assert.equal(search('interview').context.projectionCeiling, 'soft');
assert.ok(search('interview').context.softPreference);
assert.equal(search('evening').context.occasion, 'Evening out');
assert.equal(search('rainy cozy at home').context.comfort, true);
assert.equal(search('indoor formal dinner').context.projectionCeiling, 'moderate');
assert.equal(search('indoor office').context.projectionCeiling, 'moderate');
assert.ok(search('indoor office').context.softPreference);
assert.ok(search('hot day').ranked.slice(0, 3).every(pick => !/cold|windy/.test(pick.reason)));
assert.equal(search('office party loud', rememberedFamily).context.projectionCeiling, 'moderate');

for (const query of ['office safe', 'family dinner indoor', 'gym']) {
  const { context, ranked } = search(query, rememberedFamily);
  assert.ok(context.softPreference);
  assert.equal(ranked.slice(0, 3).length, 3);
  assert.equal(ranked[0].projection, 'soft');
  assert.ok(ranked.slice(0, 3).every(pick => pick.projection === 'soft' || pick.projection === 'moderate'));
}
for (const query of ['leather jacket biker vibe', 'citrus but high longevity']) {
  const { context, ranked } = search(query, rememberedFamily);
  assert.equal(context.useOccasion, false);
  assert.equal(context.projectionCeiling, null);
  assert.ok(ranked.slice(0, 3).some(pick => pick.projection === 'strong'));
}
assert.equal(search('flight only').context.projectionCeiling, 'soft');
assert.equal(search('Flight', rememberedFamily).context.projectionCeiling, 'soft');

for (const query of ['long flight then dinner right after', 'office safe', 'leather jacket biker vibe', 'vanilla but not too sweet', 'summer beach vacation']) {
  const { context, ranked } = search(query, rememberedFamily);
  console.log('\nQA · ' + query + '\n' + [contextCaption(context), ...context.chips.map(chip => chip.label)].filter(Boolean).join(' · '));
  for (const { fragrance, projection, reason } of ranked.slice(0, 3)) console.log(fragranceLabel(fragrance) + ' · ' + projection + ' · ' + reason);
}

const fixture = { house: 'Fixture', status: 'owned', notes: ['Vanilla'], projection: 'Moderate', occasions: ['Office'] };
const rotation = normalizeCollection([
  { ...fixture, id: 'a1', profile_id: 'a', name: 'A bottled', kind: 'Full bottle', size_ml: 100 },
  { ...fixture, id: 'a2', profile_id: 'a', name: 'A decant', kind: 'Decant', size_ml: 1 },
  { ...fixture, id: 'b', name: 'B', kind: 'Decant', size_ml: 2 },
]);
const layered = normalizeCollection([
  { ...fixture, id: 'base', name: 'A trace', notes: { top: ['Lemon'], base: ['Vanilla'] } },
  { ...fixture, id: 'top', name: 'A leading note', notes: { top: ['Vanilla'], base: ['Lemon'] } },
]);
assert.equal(search('vanilla', { collection: layered }).ranked[0].fragrance.id, 'top');
assert.equal(search('office vanilla', { collection: rotation }).ranked[0].fragrance.profile_id, 'a');
assert.equal(search('office vanilla', { collection: rotation, wears: [{ fragranceId: 'a2', date: '2026-12-20' }] })
  .ranked[0].fragrance.profile_id, 'b');
assert.equal(search('office vanilla', { collection: rotation, wears: [{ fragranceId: 'a2', date: '2026-12-10' }] })
  .ranked[0].fragrance.profile_id, 'a');
console.log('\nVerified removable criteria, compound plans, shelf limits, profile-level rotation, and ten distinct trios.');
