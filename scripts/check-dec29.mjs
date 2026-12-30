import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { displayName, formatLabel, fragranceKey, normalizeCollection, shelfCount } from '../data.js';
import { recommend, selectPicks } from '../picks.js';
import { contextCaption, scentProfile } from '../search-intent.js';

const collection = normalizeCollection(JSON.parse(readFileSync(new URL('../data/collection.json', import.meta.url))));
assert.equal(shelfCount(collection), '133 vessels · 126 fragrances');
const fixture = { collection, selectedOccasion: 'Family', occasionIsExplicit: true, date: new Date(2026, 11, 29),
  weather: { high: -10, wind: 31, condition: 'Snow' } };
// The supplied list has 49 queries. Date night is the separate synonym requested in the brief.
const queries = [
  'Casino', 'casino night', 'poker night', 'wedding', 'wedding reception', 'job interview', 'first date', 'beach party',
  'Christmas dinner', "New Year's Eve", 'mosque', 'temple', 'funeral', 'hospital visit', 'movie night', 'bar with friends',
  'brunch', 'picnic', 'barbecue', 'camping', 'gym', 'running', 'hiking', 'long drive', 'road trip', 'rain', 'snowstorm',
  'hot summer day', 'cozy at home', 'winter evening', 'red-eye flight', 'flight', 'office party', 'client meeting',
  'presentation', 'clubbing', 'something sexy', 'something clean', 'compliment getter', 'beast mode', 'soft and cozy',
  'fresh citrus', 'vanilla', 'leather', 'oud', 'no oud', 'similar to Bleu de Chanel', 'like Gris Charnel but fresher',
  'flibberty', 'date night',
];
const soft = new Set(['job interview', 'mosque', 'temple', 'funeral', 'hospital visit', 'gym', 'red-eye flight', 'flight', 'soft and cozy']);
const exactProjection = new Map([['clubbing', 'strong'], ['beast mode', 'strong'], ['wedding', 'moderate'],
  ['wedding reception', 'moderate'], ['first date', 'moderate'], ['date night', 'moderate']]);
const requiredReasons = new Map([
  ['Casino', /casino/i], ['casino night', /casino/i], ['poker night', /poker/i], ['wedding', /formal wedding/i],
  ['wedding reception', /formal wedding/i], ['first date', /first date/i], ['beach party', /beach/i],
  ['Christmas dinner', /festive.*christmas/i], ["New Year's Eve", /festive/i], ['funeral', /funeral/i],
  ['hospital visit', /hospital/i], ['movie night', /movie night/i], ['bar with friends', /drinks with friends/i],
  ['brunch', /brunch/i], ['picnic', /picnic/i], ['barbecue', /barbecue/i], ['camping', /camping/i], ['gym', /gym/i],
  ['running', /running/i], ['hiking', /hiking outdoors/i], ['road trip', /road trip/i], ['long drive', /long drive/i],
  ['rain', /rain/i], ['snowstorm', /snowstorm/i], ['winter evening', /winter/i], ['red-eye flight', /red-eye/i],
  ['flight', /flight/i], ['client meeting', /client meeting/i], ['presentation', /presentation/i],
  ['clubbing', /clubbing/i], ['compliment getter', /compliment|crowd-pleasing/i], ['flibberty', /family fallback/i],
]);
assert.equal(new Set(queries).size, 50);
console.log('| Query | Chips or fallback shown | Picks (projection) |');
console.log('|---|---|---|');
for (const instruction of queries) {
  const { context, ranked } = recommend({ ...fixture, instruction });
  const picks = selectPicks(ranked);
  assert.equal(picks.length, 3, instruction);
  assert.equal(new Set(picks.map(pick => fragranceKey(pick.fragrance))).size, 3, instruction);
  if (instruction === 'flibberty') {
    assert.equal(context.occasion, 'Family');
    assert.ok(context.fallback && /didn’t catch.*Family picks/.test(contextCaption(context)));
  } else assert.ok(context.chips.length && !context.fallback, instruction);
  const tier = soft.has(instruction) ? 'soft' : exactProjection.get(instruction);
  if (tier) assert.ok(picks.every(pick => pick.projection === tier), instruction);
  if (soft.has(instruction)) {
    const shuffled = selectPicks(ranked, picks);
    assert.notDeepEqual(shuffled.map(pick => pick.fragrance.id), picks.map(pick => pick.fragrance.id), instruction);
    assert.ok(shuffled.every(pick => pick.projection === 'soft'), instruction);
  }
  if (requiredReasons.has(instruction)) assert.ok(picks.every(pick => requiredReasons.get(instruction).test(pick.reason)), instruction);
  if (instruction === 'first date' || instruction === 'date night') assert.deepEqual(context.occasions, ['Date']);
  if (instruction === 'vanilla') assert.match(displayName(picks[0].fragrance), /vanille|vanilla/i);
  if (instruction === 'no oud') assert.ok(context.avoid.includes('oud') && picks.every(pick => !scentProfile(pick.fragrance).oud.signal));
  if (instruction === 'like Gris Charnel but fresher' || instruction === 'similar to Bleu de Chanel') {
    assert.ok(context.reference && picks.every(pick => !context.reference.excludedProfiles.has(fragranceKey(pick.fragrance))));
    if (context.fresher) {
      assert.ok(picks.every(pick => pick.projection !== 'strong' && /fresher alternative/i.test(pick.reason)));
    }
  }
  if (instruction === 'camping' || instruction === 'barbecue') assert.ok(picks.every(pick => !scentProfile(pick.fragrance).floral.family));
  if (instruction === 'rain' || instruction === 'beach party') assert.ok(picks.every(pick => !/windy|snow|cold weather/i.test(pick.reason)));
  const chips = [contextCaption(context), ...context.chips.map(chip => chip.label)].filter(Boolean).join(' · ');
  const scents = picks.map(({ fragrance, projection }) => displayName(fragrance) + ' · ' + formatLabel(fragrance) + ' (' + projection + ')');
  console.log('| ' + instruction + ' | ' + chips + ' | ' + scents.join(', ') + ' |');
}
const tiny = collection.filter(fragrance => /wood-sage|ombre-leather|another-13/.test(fragrance.id));
const shortfall = recommend({ ...fixture, collection: tiny, instruction: 'flight' });
assert.ok(shortfall.ranked.every(pick => pick.projection === 'soft'));
assert.ok(shortfall.nearMisses.length);
assert.ok(shortfall.nearMisses.every(pick => pick.advisoryOnly && /Not recommended/.test(pick.nearMiss)));
console.log('\n50 searches passed, including Soft-only shuffle and advisory labels for a smaller shelf.');
