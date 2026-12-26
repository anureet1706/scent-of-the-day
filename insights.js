import { OCCASIONS, displayName } from './data.js';

const DAY = 86400000;
const stamp = date => Date.parse(date + 'T00:00:00Z');
const fromStamp = time => new Date(time).toISOString().slice(0, 10);
const label = item => item.house + ' · ' + displayName(item);

export function summarizeWears(collection, wears, today) {
  const todayTime = stamp(today);
  const loggedDays = new Set(wears.map(entry => entry.date));
  const byItem = new Map();
  const byOccasion = new Map(OCCASIONS.map(occasion => [occasion, 0]));
  for (const entry of wears) {
    const summary = byItem.get(entry.fragranceId) ?? { name: label(entry), count: 0, last: '' };
    summary.count += 1;
    if (entry.date > summary.last) summary.last = entry.date;
    byItem.set(entry.fragranceId, summary);
    byOccasion.set(entry.occasion, (byOccasion.get(entry.occasion) ?? 0) + 1);
  }

  const byFragrance = new Map();
  const ownedIDs = new Set(collection.map(item => item.id));
  for (const item of collection) {
    const key = item.profile_id || item.id;
    const wear = byItem.get(item.id);
    const summary = byFragrance.get(key) ?? { name: label(item), count: 0, last: '' };
    summary.count += wear?.count ?? 0;
    if (wear && wear.last > summary.last) summary.last = wear.last;
    byFragrance.set(key, summary);
  }
  const mostWorn = [...byFragrance.values(), ...[...byItem].filter(([id]) => !ownedIDs.has(id)).map(([, entry]) => entry)]
    .filter(entry => entry.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const neglected = [...byFragrance.values()].flatMap(entry => {
    if (!entry.last) return [];
    const days = Math.floor((todayTime - stamp(entry.last)) / DAY);
    return days >= 60 ? [{ name: entry.name, days }] : [];
  }).sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
  const never = [...byFragrance.values()].filter(entry => !entry.last).map(entry => entry.name)
    .sort((a, b) => a.localeCompare(b));

  let streak = 0;
  const streakStart = loggedDays.has(today) ? todayTime : todayTime - DAY;
  while (loggedDays.has(fromStamp(streakStart - streak * DAY))) streak += 1;

  const weekday = (new Date(todayTime).getUTCDay() + 6) % 7;
  const calendar = Array.from({ length: 28 }, (_, index) => {
    const date = fromStamp(todayTime + (index - 21 - weekday) * DAY);
    return { date, logged: loggedDays.has(date), today: date === today, future: date > today };
  });
  return { mostWorn, neglected, never, byOccasion: [...byOccasion], streak, calendar };
}
