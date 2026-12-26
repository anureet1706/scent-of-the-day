import { dateKey, fragranceKey } from './data.js';
import { conceptProfile, interpretInstruction, scentProfile } from './search-intent.js';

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

export function longevityInfo(value) {
  if (Number.isFinite(value)) return { label: value + ' h', long: value >= 8, score: null };
  const text = String(value ?? '').trim();
  const rating = /^(\d+(?:\.\d+)?)(?:\s*\/\s*10\b|$)/.exec(text);
  if (rating && Number(rating[1]) <= 10) {
    const score = Number(rating[1]);
    return { label: score + '/10', long: score >= 8, score };
  }
  const hours = /^(?:about |over |at least )?(\d+(?:\.\d+)?)(?:\s*[-–]\s*\d+(?:\.\d+)?)?\s*\+?\s*(?:h\b|hrs?\b|hours?\b)/i.exec(text);
  if (hours) return { label: text, long: Number(hours[1]) >= 8, score: null };
  const long = /^(?:very |extra )?long(?:[- ]lasting| wear)?\b|^(?:excellent|all day|high)\b/i.test(text);
  return { label: text && !/^unknown$/i.test(text) ? text : 'Unknown', long, score: null };
}

const warmNotes = /\b(amber|vanilla|tonka|tobacco|benzoin|cocoa|cinnamon|saffron|leather|oud|incense|resin|sandalwood)\b/i;
const polishedNotes = /\b(iris|rose|sandalwood|vetiver|neroli|oakmoss|violet|orris|incense)\b/i;
const boldNotes = /\b(oud|tobacco|leather|incense|smoke|saffron|cinnamon|patchouli)\b/i;
const incenseNotes = /\b(incense|olibanum|frankincense|myrrh)\b/i;
const seasonByMonth = ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Fall', 'Fall', 'Fall', 'Winter'];
const namesForSetting = {
  Office: 'the office', Casual: 'a casual day', Date: 'a date', Family: 'time with family',
  Flight: 'a flight', 'Evening out': 'an evening out',
};
const describe = values => values.slice(0, 2).join(' and ');
const unique = values => [...new Set(values)];
const capitalize = text => text[0].toUpperCase() + text.slice(1);

function weatherFit(context, weather, month) {
  const override = context.season || context.weather;
  const cold = context.weather === 'cold' || (!context.weather && context.season === 'Winter') ||
    (!override && Number.isFinite(weather?.high) && weather.high <= 8);
  const hot = context.weather === 'hot' || (!context.weather && context.season === 'Summer') ||
    (!override && Number.isFinite(weather?.high) && weather.high >= 24);
  const windy = context.windy || (!override && Number.isFinite(weather?.wind) && weather.wind >= 23);
  const season = context.season ?? (cold ? 'Winter' : hot ? 'Summer' : seasonByMonth[month]);
  return { cold, hot, windy, season };
}

const noteKey = note => note.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/\b(sicilian|calabrian|italian|haitian|madagascan|madagascar|virginian|egyptian|damask|turkish|bulgarian|indonesian|white|black|pink|red)\s+/g, '')
  .replace(/\b(essential oil|absolute|accord|extract|essence)\b/g, '').replace(/cedarwood/g, 'cedar').trim();

function compareProfiles(fragrance, profile, reference) {
  const shared = unique(fragrance.notes.map(noteKey).filter(note => note && reference.notes.has(note)));
  const accords = Object.keys(profile).filter(term => profile[term].signal && reference.profile[term].signal);
  const targetCoverage = shared.length / Math.max(1, reference.notes.size);
  const candidateCoverage = shared.length / Math.max(1, fragrance.notes.length);
  return { shared, accords, score: targetCoverage * 92 + candidateCoverage * 30 + accords.length * 3 };
}

function weatherReason(fragrance, profile, weather, warm) {
  if (weather.cold && warm.length) return 'warm notes of ' + describe(warm) + ' suit the cold' + (weather.windy ? ', windy day' : ' weather');
  if (weather.hot && (profile.fresh.signal || profile.citrus.signal || profile.aquatic.signal)) {
    return weather.season === 'Summer' ? 'a fresh profile suits summer heat' : 'a fresh profile suits the heat';
  }
  if (fragrance.seasons.includes(weather.season)) return 'tagged for ' + weather.season.toLowerCase();
  return '';
}

function describePick(candidate, context, weather) {
  const { fragrance, profile, projection, longevity, matches, similarity, occasionFit, eveningFit, warm, beach, serene } = candidate;
  const request = [];
  if (similarity?.score > 0) {
    const shared = similarity.shared.length ? similarity.shared : similarity.accords;
    request.push('Shares ' + describe(shared) + ' with ' + context.reference.label);
  }
  if (matches.length) {
    if (matches.length === 1 && (profile[matches[0]].family || profile[matches[0]].title || !profile[matches[0]].notes.length)) {
      const term = matches[0];
      const notes = profile[term].notes;
      request.push(capitalize(term) + '-led, as requested' + (notes.length ? ' (' + describe(notes) + ')' : ''));
    } else if (matches.length === 1) {
      request.push(capitalize(describe(profile[matches[0]].notes)) + ' match' +
        (profile[matches[0]].notes.length === 1 ? 'es' : '') + ' your ' + matches[0] + ' request');
    } else {
      const notes = unique(matches.flatMap(term => profile[term].notes));
      request.push(capitalize(describe(matches)) + ' profile' + (notes.length ? ' with ' + describe(notes) : ', as requested'));
    }
  }
  if (beach?.notes.length || beach?.family) {
    request.push(beach.notes.length ? 'Beach character from ' + describe(beach.notes) : 'Marine character for the beach');
  }
  if (serene?.notes.length) {
    const resins = serene.notes.filter(note => incenseNotes.test(note));
    request.push('Serene character from ' + describe(unique([...resins, ...serene.notes])));
  }
  if (context.strong && projection === 'strong') request.push('Strong projection to stand out');
  if ((context.softPreference || context.projectionCeiling === 'soft') && projection === 'soft') {
    request.push(context.close ? 'Soft projection for close quarters' : 'Soft projection as requested');
  }
  if (context.softPreference && projection === 'moderate' && !candidate.nearMiss) {
    const lower = Number.isFinite(fragrance.projection_score) && fragrance.projection_score <= 6.4;
    request.push(lower ? 'Lower-end moderate projection' : 'Moderate projection');
    if (occasionFit && context.occasion === 'Office') request.push('Office-tagged');
  }
  if (context.long && longevity.long) request.push('Long-lasting (' + longevity.label + ')');
  else if (context.long && context.flightConnection && longevity.label !== 'Unknown') request.push('Longevity ' + longevity.label + ' (below the long-wear target)');
  if (context.flightConnection && eveningFit) request.push('Tagged for an evening out');
  if (context.avoid.length) request.push('No ' + context.avoid.join(' or ') + ' markers in its listed profile');
  if (context.less.includes('sweet') && matches.includes('vanilla') && !candidate.sweetness) {
    request.push('no additional sweet notes or sweet family tag');
  }
  if (context.occasion === 'Office' && context.occasions.includes('Evening out')) {
    if (occasionFit && eveningFit) request.push('Tagged for the office and an evening out');
    else if (occasionFit) {
      const lift = fragrance.notes.filter(note => polishedNotes.test(note) || boldNotes.test(note));
      request.push(lift.length ? 'Office-tagged with an evening lift from ' + describe(lift) : 'Tagged for the office');
    } else if (eveningFit) request.push('Evening-tagged with projection within the office limit');
  }
  if (context.comfort && warm.length) request.push('Warm ' + describe(warm) + ' for a cozy plan');
  if (!request.length && occasionFit) request.push('Tagged for ' + namesForSetting[context.occasion]);
  if (!request.length && context.formal && fragrance.notes.some(note => polishedNotes.test(note))) {
    request.push('Polished notes for a formal setting');
  }
  const weatherFit = context.season || context.weather || context.windy ? '' : weatherReason(fragrance, profile, weather, warm);
  if (weatherFit) request.push(weatherFit);
  if (!request.length) request.push(fragrance.notes.length ? 'An alternative with ' + describe(fragrance.notes) : 'An alternative from your shelf');
  return capitalize(request.join(' · ')) + '.';
}

function evaluate(fragrance, profile, projection, longevity, context, weather, reference) {
  const warm = fragrance.notes.filter(note => warmNotes.test(note));
  const polished = fragrance.notes.filter(note => polishedNotes.test(note));
  const bold = fragrance.notes.filter(note => boldNotes.test(note));
  const matches = context.want.filter(term => profile[term].signal);
  const occasionFit = context.useOccasion && fragrance.occasions.includes(context.occasion);
  const secondaryFit = context.occasions.slice(1).filter(occasion => fragrance.occasions.includes(occasion)).length;
  const eveningFit = fragrance.occasions.includes('Evening out');
  const similarity = reference ? compareProfiles(fragrance, profile, reference) : null;
  const beach = context.beach ? conceptProfile(fragrance, 'beach') : null;
  const serene = context.serene ? conceptProfile(fragrance, 'serene') : null;
  const wantsVanilla = context.want.includes('vanilla');
  const sweetness = Number(profile.sweet.family) * 2 + profile.sweet.notes.filter(note =>
    !wantsVanilla || !profile.vanilla.notes.includes(note)).length;
  let score = occasionFit ? 32 : 0;
  score += secondaryFit * (context.flightConnection ? 5 : 19);
  score += matches.reduce((total, term) => total + profile[term].prominence * 3 + Math.min(profile[term].notes.length, 4) * 3, 0);
  score += similarity?.score ?? 0;
  if (beach) score += 16 * Math.min(beach.notes.length, 4) + (beach.family ? 28 : 0);
  if (serene) score += Math.min(serene.notes.length, 4) * 6 + (serene.notes.some(note => incenseNotes.test(note)) ? 32 : 0);
  if (context.occasion === 'Office' && context.occasions.includes('Evening out')) {
    score += Math.min(polished.length + bold.length, 4) * 4 + (occasionFit ? 10 : 0) + (eveningFit ? 8 : 0);
  } else if (context.formal) score += Math.min(polished.length, 3) * 4 + (eveningFit ? 5 : 0);
  if (context.comfort) score += Math.min(warm.length, 5) * 9 + (profile.amber.signal || profile.gourmand.signal ? 8 : 0);
  if (context.long) {
    if (context.flightConnection) score += 18 * Math.max(0, (longevity.score ?? (longevity.long ? 8 : 0)) - 5) + (longevity.long ? 9 : 0);
    else score += (longevity.score ?? 8) * 5;
  }
  if (context.less.includes('sweet')) score -= sweetness * 10;
  for (const term of context.less.filter(term => term !== 'sweet')) {
    score -= Number(profile[term].family) * 13 + profile[term].notes.length * 6;
  }
  if (context.softPreference && projection === 'soft') score += context.flightConnection ? 15 : 48;
  if (context.softPreference && projection === 'moderate' && Number.isFinite(fragrance.projection_score)) {
    score += Math.max(0, 7.3 - fragrance.projection_score) * (context.flightConnection ? 27 : 12);
  }
  if (context.occasion === 'Flight') {
    score += (profile.fresh.signal ? 7 : 0) + (longevity.long ? 5 : 0);
    if (!context.softPreference && Number.isFinite(fragrance.projection_score)) score += Math.max(0, 7.3 - fragrance.projection_score) * 5;
  }
  score += fragrance.seasons.includes(weather.season) ? 5 : fragrance.seasons.includes('All seasons') ? 3 : 0;
  if (weather.cold && context.occasion !== 'Flight') score += Math.min(warm.length, 3) * 2;
  if (weather.hot) score += (profile.fresh.signal ? 6 : 0) - Math.min(warm.length + bold.length, 4) * 2;
  if (context.outdoors) score += (longevity.long ? 3 : 0) + (weather.windy && projection === 'strong' ? 4 : 0);
  return { fragrance, profile, projection, longevity, matches, similarity, occasionFit, eveningFit, score, warm, sweetness, beach, serene };
}

function lastWearByProfile(collection, wears, date) {
  const profiles = new Map(collection.map(item => [item.id, fragranceKey(item)]));
  const ages = new Map();
  const day = Date.parse(dateKey(date));
  for (const wear of wears) {
    const profile = profiles.get(wear.fragranceId);
    const age = (day - Date.parse(wear.date)) / 86400000;
    if (profile && age >= 0 && age < 14) ages.set(profile, Math.min(age, ages.get(profile) ?? Infinity));
  }
  return ages;
}

function projectionLimit(context, candidate) {
  if (!context.projectionCeiling) return '';
  if (candidate.projection === 'unknown') return 'unverified';
  if (projectionRanks[candidate.projection] <= projectionRanks[context.projectionCeiling]) return '';
  if (context.projectionCeiling === 'soft' && candidate.projection === 'moderate') {
    const office = candidate.fragrance.occasions.includes('Office');
    const rating = candidate.fragrance.projection_score;
    if (rating != null && rating <= 6.2) return office ? 'Slightly stronger, but office-tagged' : 'Slightly stronger than soft';
    return office ? 'Moderate projection, but office-tagged' : 'Moderate projection, above your soft limit';
  }
  return 'over limit';
}

// Another provider can implement the same context and candidate contract.
export function recommend({ collection, selectedOccasion, instruction = null, weather, date, wears = [], skips = [],
  occasionIsExplicit = false, dismissed = new Set(),
}) {
  const context = interpretInstruction(instruction, selectedOccasion, occasionIsExplicit, { collection, dismissed });
  const conditions = weatherFit(context, weather, date.getMonth());
  const recent = lastWearByProfile(collection, wears, date);
  const demoted = new Set(skips.filter(entry => entry.count >= 3).map(entry => entry.fragranceId));
  const reference = context.reference && {
    notes: new Set(context.reference.fragrance.notes.map(noteKey)), profile: scentProfile(context.reference.fragrance),
  };
  const candidates = [];
  for (const fragrance of collection) {
    const key = fragranceKey(fragrance);
    if (fragrance.status !== 'owned' || context.reference?.excludedProfiles.has(key)) continue;
    const profile = scentProfile(fragrance);
    const hasProfile = fragrance.notes.length || (fragrance.scent_family && !/^unknown$/i.test(fragrance.scent_family));
    if (context.avoid.length && (!hasProfile || context.avoid.some(term => profile[term].signal))) continue;
    const candidate = evaluate(fragrance, profile, projectionTier(fragrance), longevityInfo(fragrance.longevity), context, conditions, reference);
    if (reference && candidate.similarity.score === 0) continue;
    const projectionBreach = projectionLimit(context, candidate);
    if (projectionBreach === 'unverified' || projectionBreach === 'over limit') continue;
    const longevityBreach = context.long && !context.flightConnection && !candidate.longevity.long;
    if (longevityBreach && (projectionBreach || candidate.longevity.score < 7 || candidate.longevity.score === null)) continue;
    candidate.nearMiss = projectionBreach || (longevityBreach ? candidate.longevity.label + ' longevity, below your 8/10 minimum' : '');
    candidate.missDistance = projectionBreach ? (fragrance.projection_score ?? 7.3) - 5.5 :
      longevityBreach ? 8 - candidate.longevity.score : 0;
    candidate.score -= recent.has(key) ? 15 - recent.get(key) : 0;
    candidate.demoted = demoted.has(key);
    candidates.push(candidate);
  }

  candidates.sort((a, b) => Number(Boolean(a.nearMiss)) - Number(Boolean(b.nearMiss)) ||
    b.matches.length - a.matches.length ||
    (context.softPreference && !context.flightConnection ? (projectionRanks[a.projection] || 4) - (projectionRanks[b.projection] || 4) : 0) ||
    (context.strong ? Number(b.projection === 'strong') - Number(a.projection === 'strong') : 0) ||
    Number(a.demoted) - Number(b.demoted) ||
    (b.score - b.missDistance * 18) - (a.score - a.missDistance * 18) || a.fragrance.name.localeCompare(b.fragrance.name));

  const ranked = [];
  const nearMisses = [];
  const profiles = new Set();
  for (const candidate of candidates) {
    const profile = fragranceKey(candidate.fragrance);
    if (profiles.has(profile)) continue;
    profiles.add(profile);
    const list = candidate.nearMiss ? nearMisses : ranked;
    list.push({ ...candidate, reason: describePick(candidate, context, conditions) });
  }
  return { context, ranked, nearMisses };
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
