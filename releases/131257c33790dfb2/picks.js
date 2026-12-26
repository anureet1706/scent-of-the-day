import { fragranceKey } from './data.js';

const moderateCeiling = new Set(['Family', 'Flight', 'Office', 'Casual']);
const projectionRanks = { unknown: 0, soft: 1, moderate: 2, strong: 3 };

export function projectionTier(fragrance) {
  const label = (fragrance.projection ?? '').toLowerCase().replace(/[_-]+/g, ' ');
  let reported = 0;
  if (/\b(strong|heavy|above average|high|powerful|loud|enormous|beast(?: mode)?|room filling)\b/.test(label)) reported = 3;
  else if (/\b(moderate|medium|average)\b/.test(label)) reported = 2;
  else if (/\b(soft|low|light|weak|intimate|skin scent)\b/.test(label)) reported = 1;
  const score = fragrance.projection_score;
  const measured = Number.isFinite(score) && score >= 0 && score <= 10
    ? (score < 5.5 ? 1 : score < 7.3 ? 2 : 3) : 0;
  return Object.keys(projectionRanks)[Math.max(reported, measured)];
}

export function interpretInstruction(instruction, selectedOccasion, occasionIsExplicit = false) {
  const text = instruction.toLowerCase().replace(/[’‘]/g, "'");
  const signals = [
    ['Flight', /\b(flight|airplane|on a plane|flying|air travel|airport)\b/],
    ['Family', /\b(family|cousin|parents|in-laws|grandparents|relatives)\b/],
    ['Office', /\b(office|work meeting|coworkers|interview|at work|conference)\b/],
    ['Date', /\b(date night|a date|romantic|anniversary)\b/],
    ['Evening out', /\b(formal|black tie|wedding|gala|evening out|night out|party)\b/],
    ['Casual', /\b(casual|errands|hike|hiking)\b/],
  ];
  const inferred = signals.find(([, pattern]) => pattern.test(text))?.[0];
  const dinner = !occasionIsExplicit && /\bdinner\b/.test(text);
  const occasion = inferred ?? (dinner ? 'Evening out' : selectedOccasion);
  const close = /\b((?:close|tight)[- ]quarters|close[- ]?contact|confined|cramped|crowded|packed|(?:small|tight)[- ](?:room|space|area|apartment|cabin|elevator))\b/.test(text);
  const soft = close ||
    /\b(soft|subtle|light (?:scent|projection)|low[- ]projection|quiet|skin scent|office[- ]safe|understated|overpowering|too strong|scent[- ]sensitive|(?:no|nothing|not(?: anything)?)(?: too)? (?:strong|loud|heavy)|don.t want.{0,20}\b(strong|loud|heavy))\b/.test(text);
  const limited = moderateCeiling.has(occasion) || (occasionIsExplicit && moderateCeiling.has(selectedOccasion));
  return {
    occasion, close, soft, projectionCeiling: soft ? 'soft' : limited ? 'moderate' : null,
    formal: /\b(formal|black tie|wedding|gala|elegant|dressy)\b/.test(text),
    outdoors: /\b(outdoor[s]?|outside|hike|hiking|walk outdoors|windy)\b/.test(text),
    cold: /\b(cold|freezing|frigid|snowy)\b/.test(text),
    hot: /\b(hot|heat|sweltering|humid)\b/.test(text),
  };
}

const notesMatching = (notes, pattern) => notes.filter(note => pattern.test(note));
const warmNotes = /\b(amber|vanilla|tonka|tobacco|benzoin|cocoa|cinnamon|saffron|leather|oud|incense|resin)\b/i;
const boldNotes = /\b(oud|tobacco|leather|incense|smoke|saffron|cinnamon|patchouli)\b/i;
const freshNotes = /\b(citrus|lemon|lime|grapefruit|neroli|bergamot|mint|tea|fig leaf|sea salt|juniper|lavender|rain|green|linen|aquatic)\b/i;
const gentleNotes = /\b(white musk|soft musk|gentle musk|musk|white tea|iris|powder|linen|cashmere|aldehydes)\b/i;
const polishedNotes = /\b(iris|rose|sandalwood|vetiver|neroli|oakmoss|violet|orris)\b/i;
const descriptions = notes => notes.slice(0, 2).join(' and ');

function weatherFit(context, weather, month) {
  const high = weather?.high;
  const cold = context.cold || (!context.hot && Number.isFinite(high) && high <= 8);
  const hot = !context.cold && (context.hot || (Number.isFinite(high) && high >= 24));
  const windy = Number.isFinite(weather?.wind) && weather.wind >= 23;
  const season = cold ? 'Winter' : hot ? 'Summer' :
    ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Fall', 'Fall', 'Fall', 'Winter'][month];
  return { cold, hot, windy, season };
}

function evaluate(fragrance, projection, context, conditions) {
  const warm = notesMatching(fragrance.notes, warmNotes);
  const fresh = notesMatching(fragrance.notes, freshNotes);
  const gentle = notesMatching(fragrance.notes, gentleNotes);
  const polished = notesMatching(fragrance.notes, polishedNotes);
  const bold = notesMatching(fragrance.notes, boldNotes);
  const softProjection = projection === 'soft';
  const strongProjection = projection === 'strong';
  const trail = fragrance.projection_score;
  const moderateLow = projection === 'moderate' && Number.isFinite(trail) && trail <= 6.1;
  const officeFit = fragrance.occasions.includes('Office');
  const flightFit = fragrance.occasions.includes('Flight');
  const occasionFit = fragrance.occasions.includes(context.occasion);
  const exactSeason = fragrance.seasons.includes(conditions.season);
  const allSeasons = fragrance.seasons.includes('All seasons');
  const longWear = Number(fragrance.longevity) >= 8 || /long|excellent|all day/i.test(fragrance.longevity);
  let score = exactSeason ? 5 : allSeasons ? 4 : 0;

  if (context.projectionCeiling) {
    score += (flightFit ? 14 : 0) + (officeFit ? 6 : 0) + (gentle.length ? 5 : 0) +
      (fresh.length ? 2 : 0) - bold.length * (moderateLow ? 2 : 8);
    if (softProjection) score += context.soft ? 37 : 16;
    if (projection === 'moderate' && Number.isFinite(trail)) {
      const priority = (context.soft ? 15 : 4) + (context.occasion === 'Flight' ? 7 : 0);
      score += Math.max(0, 7.3 - trail) * priority;
    }
  }
  if (context.formal) {
    score += (polished.length ? 10 : 0) +
      (fragrance.occasions.some(value => ['Date', 'Evening out'].includes(value)) ? 8 : 0);
  }
  if (conditions.cold && context.occasion !== 'Flight') score += Math.min(warm.length, 3) * (context.soft ? 1 : 3);
  if (context.occasion === 'Flight') score += Math.min(fresh.length, 2) * 3 + (longWear ? 2 : 0);
  if (conditions.hot) score += (fresh.length ? 8 : 0) - warm.length * 2 - bold.length * 2;
  if (context.outdoors && !context.soft) {
    score += (longWear ? 4 : 0) + (conditions.cold && bold.length ? 5 : 0);
    if (strongProjection) score += conditions.cold || conditions.windy ? 7 : 3;
  }

  const seasonalCue = conditions.cold ? 'cold weather' : conditions.hot ? 'heat' : conditions.season.toLowerCase() + ' days';
  const setting = {
    Office: 'the office', Casual: 'a casual day', Date: 'a date', Family: 'time with family',
    Flight: 'a flight', 'Evening out': 'an evening out',
  }[context.occasion];
  let reason;
  if (context.projectionCeiling && softProjection) {
    const space = context.close || context.occasion === 'Flight' ? 'close quarters' : setting;
    reason = 'Soft projection suits ' + space +
      (conditions.cold && warm.length && context.occasion !== 'Flight' ? ', with ' + descriptions(warm) + ' for a cold day' :
        gentle.length || fresh.length ? ', with ' + descriptions(gentle.length ? gentle : fresh) : '') + '.';
  } else if (context.formal && polished.length) {
    reason = descriptions(polished) + ' give this a polished profile for a formal setting.';
  } else if (conditions.cold && warm.length) {
    const day = conditions.windy ? 'a cold, windy day' : 'a cold day';
    reason = 'Warm notes of ' + descriptions(warm) + ' suit ' + day +
      (occasionFit ? ', and it’s tagged for ' + setting : '') + '.';
  } else if (conditions.hot && fresh.length) {
    reason = 'Fresh notes of ' + descriptions(fresh) + ' suit a hot day.';
  } else if (occasionFit && (exactSeason || allSeasons)) {
    reason = 'Tagged for ' + setting + ' and suits ' + seasonalCue + '.';
  } else if (occasionFit) {
    reason = 'Tagged for ' + setting + '.';
  } else if (exactSeason || allSeasons) {
    reason = 'A seasonal match for ' + seasonalCue + '.';
  } else {
    reason = 'An alternative from your shelf' + (fragrance.notes.length ? ' with ' + descriptions(fragrance.notes) : '') + '.';
  }
  return { fragrance, occasionFit, score, reason: reason[0].toUpperCase() + reason.slice(1) };
}

// The UI consumes this ranked list and interpreted context. Another provider can
// return the same result shape without changing the UI or the wear log.
export function recommend({ collection, selectedOccasion, instruction, weather, date, wears, skips = [], occasionIsExplicit = false }) {
  const context = interpretInstruction(instruction, selectedOccasion, occasionIsExplicit);
  const conditions = weatherFit(context, weather, date.getMonth());
  const recent = new Set(wears.map(entry => entry.fragranceId));
  const demoted = new Set(skips.filter(entry => entry.count >= 3).map(entry => entry.fragranceId));
  const ranked = collection.flatMap(fragrance => {
    if (fragrance.status !== 'owned') return [];
    const projection = projectionTier(fragrance);
    if (context.projectionCeiling && (
      projection === 'unknown' || projectionRanks[projection] > projectionRanks[context.projectionCeiling]
    )) return [];
    const candidate = evaluate(fragrance, projection, context, conditions);
    if (recent.has(fragrance.id)) candidate.score -= 3;
    return [{ ...candidate, demoted: demoted.has(fragranceKey(fragrance)) }];
  }).sort((a, b) => Number(b.occasionFit) - Number(a.occasionFit) ||
    Number(a.demoted) - Number(b.demoted) || b.score - a.score || a.fragrance.name.localeCompare(b.fragrance.name));
  const profiles = new Set();
  const distinct = ranked.filter(({ fragrance }) => {
    const profile = fragranceKey(fragrance);
    if (profiles.has(profile)) return false;
    profiles.add(profile);
    return true;
  });
  return { context, ranked: distinct };
}

export function selectPicks(ranked, previous = [], seen = new Set()) {
  if (!previous.length) return ranked.slice(0, 3);
  const prior = new Set(previous.map(pick => fragranceKey(pick.fragrance)));
  const alternatives = ranked.filter(pick => !prior.has(fragranceKey(pick.fragrance)));
  const shortlist = alternatives.slice(0, 12);
  const unseen = shortlist.filter(pick => !seen.has(fragranceKey(pick.fragrance)));
  const chosen = unseen.length >= 3 ? unseen.slice(0, 3) : shortlist.slice(0, 3);
  return chosen.concat(previous.slice(0, 3 - chosen.length));
}

export function replacePick(ranked, shown, id) {
  const index = shown.findIndex(pick => pick.fragrance.id === id);
  if (index < 0) return shown;
  const displayed = new Set(shown.map(pick => fragranceKey(pick.fragrance)));
  const replacement = ranked.find(pick => !displayed.has(fragranceKey(pick.fragrance)));
  const updated = [...shown];
  if (replacement) updated.splice(index, 1, replacement);
  else updated.splice(index, 1);
  return updated;
}
