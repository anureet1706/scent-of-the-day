import { OCCASIONS, backfillWearFormats, formatLabel, fragranceKey, fragranceLabel } from './data.js';

const DAY = 86400000;
const stamp = date => Date.parse(date + 'T00:00:00Z');
const fromStamp = time => new Date(time).toISOString().slice(0, 10);

export function wearStatsByVessel(wears) {
  const byItem = new Map();
  for (const entry of wears) {
    const summary = byItem.get(entry.fragranceId) ?? {
      fragrance: entry, count: 0, last: '', ratingTotal: 0, ratingCount: 0, compliments: 0, complimentEntries: 0, formats: new Set(),
    };
    summary.count += 1;
    if (entry.rating != null) {
      summary.ratingTotal += entry.rating;
      summary.ratingCount += 1;
    }
    if (entry.compliments != null) {
      summary.compliments += entry.compliments;
      summary.complimentEntries += 1;
    }
    summary.formats.add(formatLabel(entry));
    if (entry.date > summary.last) summary.last = entry.date;
    byItem.set(entry.fragranceId, summary);
  }
  return byItem;
}

export function fragranceDossier(fragrance, collection, wears) {
  const profile = fragranceKey(fragrance);
  const ids = new Set(collection.filter(item => fragranceKey(item) === profile).map(item => item.id));
  ids.add(fragrance.id);
  const summary = { count: 0, last: '', ratingTotal: 0, ratingCount: 0, compliments: 0, complimentEntries: 0 };
  for (const stats of wearStatsByVessel(wears.filter(entry => ids.has(entry.fragranceId))).values()) {
    if (stats.last > summary.last) summary.last = stats.last;
    for (const key of ['count', 'ratingTotal', 'ratingCount', 'compliments', 'complimentEntries']) summary[key] += stats[key];
  }
  return summary;
}

export function summarizeWears(collection, wears, today) {
  const todayTime = stamp(today);
  const loggedDays = new Set(wears.map(entry => entry.date));
  const byItem = wearStatsByVessel(backfillWearFormats(wears, collection));
  const byOccasion = new Map(OCCASIONS.map(occasion => [occasion, 0]));
  for (const entry of wears) {
    byOccasion.set(entry.occasion, (byOccasion.get(entry.occasion) ?? 0) + 1);
  }

  const byFragrance = new Map();
  const ownedIDs = new Set(collection.map(item => item.id));
  for (const item of collection) {
    const key = fragranceKey(item);
    const wear = byItem.get(item.id);
    const summary = byFragrance.get(key) ?? {
      fragrance: item, count: 0, last: '', compliments: 0, shelfFormats: new Set(), formats: new Set(), inventory: [],
    };
    summary.shelfFormats.add(formatLabel(item));
    summary.inventory.push(item);
    summary.count += wear?.count ?? 0;
    if (wear) {
      summary.compliments += wear.compliments;
      for (const format of wear.formats) summary.formats.add(format);
      if (wear.last > summary.last) summary.last = wear.last;
    }
    byFragrance.set(key, summary);
  }
  const summaries = [...byFragrance.values(), ...[...byItem].filter(([id]) => !ownedIDs.has(id)).map(([, entry]) => entry)];
  const mostWorn = summaries
    .filter(entry => entry.count > 0)
    .map(({ fragrance, formats, count, last }) => ({ name: fragranceLabel(fragrance, formats), count, last }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const mostComplimented = summaries.filter(entry => entry.compliments > 0)
    .map(({ fragrance, formats, compliments }) => ({ name: fragranceLabel(fragrance, formats), count: compliments }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const totalCompliments = mostComplimented.reduce((sum, entry) => sum + entry.count, 0);

  const neglected = [...byFragrance.values()].flatMap(entry => {
    if (!entry.last) return [];
    const days = Math.floor((todayTime - stamp(entry.last)) / DAY);
    return days >= 60 ? [{ name: fragranceLabel(entry.fragrance, entry.shelfFormats), days, formats: entry.inventory }] : [];
  }).sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
  const never = [...byFragrance.values()].filter(entry => !entry.last)
    .map(entry => ({ name: fragranceLabel(entry.fragrance, entry.shelfFormats), formats: entry.inventory }))
    .sort((a, b) => a.name.localeCompare(b.name));

  let streak = 0;
  const streakStart = loggedDays.has(today) ? todayTime : todayTime - DAY;
  while (loggedDays.has(fromStamp(streakStart - streak * DAY))) streak += 1;

  const weekday = (new Date(todayTime).getUTCDay() + 6) % 7;
  const calendar = Array.from({ length: 28 }, (_, index) => {
    const date = fromStamp(todayTime + (index - 21 - weekday) * DAY);
    return { date, logged: loggedDays.has(date), today: date === today, future: date > today };
  });
  return { totalWears: wears.length, totalCompliments, mostComplimented, mostWorn, neglected, never, byOccasion: [...byOccasion], streak, calendar };
}
