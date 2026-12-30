import { dateKey, fragranceKey } from './data.js';
import { conceptProfile, interpretInstruction, scentProfile } from './search-intent.js';

const projectionRanks = { unknown: 0, soft: 1, moderate: 2, strong: 3 };
const softScoreLimit = 6.3;

export function projectionTier(fragrance) {
  const label = (fragrance.projection ?? '').toLowerCase().replace(/[_-]+/g, ' ');
  let reported = 0;
  if (/\b(strong|heavy|above average|high|powerful|loud|enormous|beast(?: mode)?|room filling)\b/.test(label)) reported = 3;
  else if (/\b(moderate|medium|average)\b/.test(label)) reported = 2;
  else if (/\b(soft|low|light|weak|intimate|skin scent)\b/.test(label)) reported = 1;
  const score = fragrance.projection_score;
  const measured = Number.isFinite(score) && score >= 0 && score <= 10
    ? (score < softScoreLimit ? 1 : score < 7.3 ? 2 : 3) : 0;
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

const planReasons = {
  casino: 'Dressed-up choice with presence for a casino crowd', poker: 'Dressed-up scent with presence for poker night',
  wedding: 'Polished choice for a formal wedding', interview: 'Discreet and professional for an interview',
  firstDate: 'Noticeable at a first date’s close range', dateNight: 'A noticeable trail for date night',
  funeral: 'Restrained projection for a respectful funeral', hospital: 'Restrained projection for a hospital visit',
  mosque: 'Restrained projection for a mosque visit', temple: 'Restrained projection for a temple visit',
  meeting: 'Polished choice for a client meeting', presentation: 'Professional projection for a presentation',
  sexy: 'Warm character for an intimate evening', newYear: 'Festive presence for New Year’s Eve',
  christmas: 'Warm festive character for Christmas dinner', movie: 'Cozy profile for movie night', bar: 'A social evening pick for drinks with friends',
  brunch: 'Fresh daytime character for brunch', picnic: 'Fresh character for an outdoor picnic',
  barbecue: 'Fresh and sturdy for an outdoor barbecue', camping: 'Fresh woods or aromatics for camping',
  gym: 'Soft projection for the gym', running: 'Fresh character and restrained projection for running', hiking: 'Fresh trail for hiking outdoors',
  drive: 'Moderate projection for a long drive', roadTrip: 'Moderate projection for a shared car on a road trip',
  redEye: 'A restrained trail for a red-eye flight', clubbing: 'Strong projection for clubbing',
  snowstorm: 'Warm character for a winter snowstorm',
};

function describePick(candidate, context, weather) {
  const { fragrance, profile, projection, longevity, matches, similarity, occasionFit, eveningFit, warm, beach, serene } = candidate;
  const request = context.plans.filter(plan => !candidate.advisoryOnly || !['mosque', 'temple', 'funeral', 'hospital', 'gym', 'redEye', 'interview'].includes(plan))
    .map(plan => planReasons[plan]).filter(Boolean);
  if (context.fallback) request.push(context.occasion + ' fallback');
  if (context.plans.includes('compliments')) {
    request.push(candidate.compliments ? candidate.compliments + ' compliments recorded in your wear log' :
      Number.isFinite(fragrance.scent_rating) ? 'Crowd-pleasing pick with a ' + fragrance.scent_rating + '/10 community scent rating' :
      'Crowd-pleasing profile with a noticeable trail');
  }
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
  if (context.strong && projection === 'strong' && !context.plans.includes('clubbing')) request.push('Strong projection to stand out');
  if ((context.softPreference || context.projectionCeiling === 'soft') && projection === 'soft') {
    request.push(context.occasions.includes('Flight') ? 'Soft projection for the flight' :
      context.close ? 'Soft projection for close quarters' : 'Soft projection as requested');
  }
  if (context.softPreference && projection === 'moderate' && !candidate.nearMiss) {
    const lower = Number.isFinite(fragrance.projection_score) && fragrance.projection_score <= 6.4;
    request.push(lower ? 'Lower-end moderate projection' : 'Moderate projection');
    if (occasionFit && context.occasion === 'Office') request.push('Office-tagged');
  }
  if (context.long && longevity.long) request.push('Long-lasting (' + longevity.label + ')');
  else if (context.long && longevity.label !== 'Unknown') request.push('Longevity ' + longevity.label + ' (below the long-wear target)');
  if (context.flightConnection && eveningFit) request.push('Tagged for an evening out');
  if (occasionFit && context.occasion === 'Date' && context.plans.length) request.push('Date-tagged');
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
  if (context.fresher) {
    const fresh = unique([...profile.citrus.notes, ...profile.fresh.notes, ...profile.aquatic.notes]);
    request.push('A fresher alternative with ' + (describe(fresh) || 'a fresh accord'));
  }
  if (context.clean && (profile.fresh.signal || profile.musk.signal)) {
    request.push('Clean character from ' + (describe(unique([...profile.fresh.notes, ...profile.musk.notes])) || 'fresh accords'));
  }
  if (context.comfort && warm.length) request.push('Warm ' + describe(warm) + (context.plans.length ? '' : ' for a cozy plan'));
  if (context.outdoors && !context.plans.length) request.push('An outdoor pick with ' + (describe(fragrance.notes) || 'a verified scent profile'));
  if (context.weather === 'rain') request.push('Fresh, green or aquatic character for rain');
  if (context.season && !context.beach && !context.plans.includes('snowstorm')) {
    request.push(fragrance.seasons.includes(context.season) ? 'Tagged for ' + context.season.toLowerCase() :
      context.season === 'Winter' && warm.length ? 'Warm notes for a winter plan' : 'Fits your ' + context.season.toLowerCase() + ' plan');
  }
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
  const car = context.plans.some(plan => plan === 'drive' || plan === 'roadTrip');
  let score = occasionFit ? (car ? 17 : 32) : 0;
  score += secondaryFit * (context.flightConnection ? 5 : 19);
  score += matches.reduce((total, term) => total + profile[term].prominence * 3 + Math.min(profile[term].notes.length, 4) * 3, 0);
  score += similarity?.score ?? 0;
  if (beach) score += 16 * Math.min(beach.notes.length, 4) + (beach.family ? 28 : 0);
  if (serene) score += Math.min(serene.notes.length, 4) * 6 + (serene.notes.some(note => incenseNotes.test(note)) ? 32 : 0);
  if (context.clean) score += (profile.fresh.signal ? 18 : 0) + (profile.musk.signal ? 10 : 0) - bold.length * 6;
  if (context.fresher || context.weather === 'rain') {
    score += profile.fresh.prominence * 2 + profile.citrus.prominence + profile.aquatic.prominence * 2 - warm.length * 5;
  }
  if (context.plans.some(plan => ['camping', 'barbecue', 'hiking'].includes(plan))) {
    score += profile.woody.prominence * 3 + profile.fresh.prominence - profile.floral.prominence;
  }
  if (context.plans.includes('camping')) score += fragrance.notes.filter(note => /\b(balsam|pine|fir|smoke|cedar(?:wood)?|juniper|incense)\b/i.test(note)).length * 8;
  if (context.plans.includes('barbecue')) score += profile.citrus.prominence;
  if (context.plans.some(plan => plan === 'casino' || plan === 'poker')) {
    score += Math.min(polished.length, 3) * 6 - Math.max(0, (fragrance.projection_score ?? 7.5) - 7.8) * 20;
  }
  if (car && Number.isFinite(fragrance.projection_score)) score += (7.3 - fragrance.projection_score) * 22;
  if (context.plans.some(plan => ['firstDate', 'dateNight', 'sexy'].includes(plan))) {
    score += Math.min(warm.length, 3) * 5 + Math.min(polished.length, 3) * 3;
  }
  if (context.occasion === 'Office' && context.occasions.includes('Evening out')) {
    score += Math.min(polished.length + bold.length, 4) * 4 + (occasionFit ? 10 : 0) + (eveningFit ? 8 : 0);
  } else if (context.formal) score += Math.min(polished.length, 3) * 4 + (eveningFit ? 5 : 0);
  if (context.comfort) score += Math.min(warm.length, 5) * 9 + (profile.amber.signal || profile.gourmand.signal ? 8 : 0);
  if (context.long) {
    if (context.flightConnection) score += 18 * Math.max(0, (longevity.score ?? (longevity.long ? 8 : 0)) - 5) + (longevity.long ? 9 : 0);
    else score += (longevity.score ?? (longevity.long ? 8 : 0)) * 5 + (longevity.long ? 18 : 0);
  }
  if (context.less.includes('sweet')) score -= sweetness * 10;
  for (const term of context.less.filter(term => term !== 'sweet')) {
    score -= Number(profile[term].family) * 13 + profile[term].notes.length * 6;
  }
  if (context.flightConnection && (projection === 'soft' || projection === 'moderate')) {
    const sillage = fragrance.projection_score ?? (projection === 'soft' ? 6 : 7.2);
    score += Math.max(0, 7.3 - sillage) * 26;
  } else if (context.softPreference && projection === 'soft') score += 48;
  else if (context.softPreference && projection === 'moderate' && Number.isFinite(fragrance.projection_score)) {
    score += Math.max(0, 7.3 - fragrance.projection_score) * 12;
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
  if (context.projectionCeiling === 'soft' && candidate.projection === 'moderate') return 'Not recommended here · Moderate projection';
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
  const compliments = new Map();
  if (context.plans.includes('compliments')) {
    const profilesById = new Map(collection.map(item => [item.id, fragranceKey(item)]));
    for (const wear of wears) {
      const profile = profilesById.get(wear.fragranceId);
      if (profile && wear.compliments > 0) compliments.set(profile, (compliments.get(profile) ?? 0) + wear.compliments);
    }
  }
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
    if (context.fresher && ![profile.fresh, profile.citrus, profile.aquatic].some(accord => accord.notes.length || accord.family)) continue;
    if (context.plans.some(plan => plan === 'barbecue' || plan === 'camping') && profile.floral.family) continue;
    if (context.projectionFloor && projectionRanks[candidate.projection] < projectionRanks[context.projectionFloor]) continue;
    const projectionBreach = projectionLimit(context, candidate);
    if (projectionBreach === 'unverified' || projectionBreach === 'over limit') continue;
    const longevityBreach = context.strictLong && !context.flightConnection && !candidate.longevity.long;
    if (longevityBreach && (projectionBreach || candidate.longevity.score < 7 || candidate.longevity.score === null)) continue;
    candidate.nearMiss = projectionBreach || (longevityBreach ? candidate.longevity.label + ' longevity, below your 8/10 minimum' : '');
    candidate.advisoryOnly = Boolean(projectionBreach);
    candidate.missDistance = projectionBreach ? Math.max(0, (fragrance.projection_score ?? 7.3) - softScoreLimit) :
      longevityBreach ? 8 - candidate.longevity.score : 0;
    candidate.score -= recent.has(key) ? 15 - recent.get(key) : 0;
    if (context.plans.includes('compliments')) {
      candidate.compliments = compliments.get(key) ?? 0;
      candidate.score += Math.min(candidate.compliments, 20) * 10 + (fragrance.scent_rating ?? 0) * 7;
    }
    candidate.demoted = demoted.has(key);
    candidates.push(candidate);
  }

  candidates.sort((a, b) => Number(Boolean(a.nearMiss)) - Number(Boolean(b.nearMiss)) ||
    Number(Boolean(b.beach?.family || b.beach?.notes.length)) - Number(Boolean(a.beach?.family || a.beach?.notes.length)) ||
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
  if (!alternatives.length) return previous.slice(1).concat(previous[0]);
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
