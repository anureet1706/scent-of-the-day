import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { displayName, normalizeCollection } from '../data.js';
import { recommend, selectPicks } from '../picks.js';

const collection = normalizeCollection(JSON.parse(readFileSync(new URL('../data/collection.json', import.meta.url))));
const scenarios = [
  { name: 'Cold, windy office day', occasion: 'Office', instruction: '', soft: false },
  { name: 'Family dinner, nothing too strong', occasion: 'Family',
    instruction: 'Dinner at my cousin’s with lots of family. I don’t want anything too strong.', soft: true },
  { name: 'Long flight, close quarters', occasion: 'Flight',
    instruction: 'Long flight, close quarters.', soft: true },
];

for (const scenario of scenarios) {
  const { context, ranked } = recommend({
    collection, selectedOccasion: scenario.instruction ? 'Casual' : scenario.occasion,
    instruction: scenario.instruction,
    weather: { high: -5, low: -16, wind: 32, condition: 'Overcast' },
    date: new Date(2026, 11, 25), wears: [],
  });
  assert.equal(context.occasion, scenario.occasion);
  assert.equal(context.soft, scenario.soft);
  const picks = selectPicks(ranked);
  const seen = new Set(picks.map(pick => pick.fragrance.id));
  const shuffled = selectPicks(ranked, picks, seen);
  assert.equal(picks.length, 3);
  assert.equal(new Set(picks.map(pick => pick.fragrance.profile_id)).size, 3);
  assert.equal(shuffled.length, 3);
  assert.ok(shuffled.every(pick => !picks.includes(pick)));
  if (ranked.length >= 9) {
    for (const pick of shuffled) seen.add(pick.fragrance.id);
    assert.ok(selectPicks(ranked, shuffled, seen).every(pick => !seen.has(pick.fragrance.id)));
  }
  assert.ok(picks.every(pick => pick.fragrance.status === 'owned' && pick.reason.length > 0));
  if (scenario.soft) {
    assert.ok(picks.every(pick => !/strong|above average/i.test(pick.fragrance.projection)));
  }
  console.log('\n' + scenario.name);
  for (const { fragrance, reason } of picks) {
    console.log(fragrance.house + ' · ' + displayName(fragrance) + ' — ' + reason);
  }
}
