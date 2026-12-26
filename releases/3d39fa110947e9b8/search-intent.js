import { displayName, fragranceKey } from './data.js';

const occasionCeilings = new Set(['Family', 'Flight', 'Office', 'Casual']);

// Note lists and family labels are the only evidence used for scent matching.
const scentTerms = {
  citrus: /\b(citrus(?:y)?|bergamot|lemon|lime|grapefruit|yuzu|citron|clementine|mandarin|tangerine|pomelo|bitter orange|blood orange|orange peel|orange zest|orange)\b/i,
  vanilla: /\b(?:vanilla(?!\s+(?:orchid|flower|blossom))|vanille|vanillin)\b/i,
  leather: /\b(leather(?:y)?|suede)\b/i,
  sweet: /\b(sweet(?:ness)?|sugary|sugar|gourmand|honey|caramel|praline|toffee|candy|cotton candy|marshmallow|vanilla|vanillin|tonka|maple syrup|chocolate)\b/i,
  spicy: /\b(spic(?:e|es|y)|pepper|cardamom|cinnamon|clove|nutmeg|ginger|saffron|cumin|coriander|allspice)\b/i,
  fresh: /\b(fresh(?:ness)?|clean|green|lemon|lime|bergamot|mint|menthol|juniper|tea|fig leaf|sea salt|marine|aquatic|ozonic|linen|cucumber|lavender)\b/i,
  floral: /\b(floral(?:s)?|flowery|blossom|rose|jasmine|tuberose|neroli|iris|violet|lavender|lily|ylang|peony|osmanthus|magnolia|cyclamen|mimosa|marigold|gardenia|honeysuckle|freesia|orchid|lilac|geranium|carnation|heliotrope|lotus|champaca)\b/i,
  woody: /\b(wood(?:s|y)?|sandalwood|cedar(?:wood)?|vetiver|guaiac|cashmere wood|cashmeran|oak|birch|cypress|pine|oud|agarwood)\b/i,
  aquatic: /\b(aquatic|marine|ocean(?:ic)?|sea(?:water| water| salt)?|water notes|ozonic|calone|driftwood|seaweed)\b/i,
  gourmand: /\b(gourmand|dessert|caramel|praline|toffee|chocolate|cocoa|marshmallow|coffee|almond|hazelnut|pistachio|cake|cookie|vanilla)\b/i,
  tobacco: /\b(tobacco)\b/i,
  amber: /\b(amber(?:y)?|ambergris|ambrox(?:an)?)\b/i,
  musk: /\b(musk(?:y|s)?|ambrette)\b/i,
  rose: /\b(rose(?:s|y)?|rosy)\b/i,
  oud: /\b(oud|oudh|agarwood|aloeswood)\b/i,
};

const searchAliases = {
  citrus: 'citrus(?:y)?|lemon(?:y)?|bergamot|mandarin|grapefruit', vanilla: 'vanilla|vanillin',
  leather: 'leather(?:y)?|suede', sweet: 'sweet(?:ness)?|sugary', spicy: 'spic(?:e|es|y)',
  fresh: 'fresh(?:ness)?|clean', floral: 'floral(?:s)?|flowery|flowers', woody: 'wood(?:s|y)?',
  aquatic: 'aquatic|marine|ocean(?:ic)?', gourmand: 'gourmand|dessert(?:-like)?', tobacco: 'tobacco',
  amber: 'amber(?:y)?', musk: 'musk(?:y|s)?', rose: 'rose(?:s|y)?|rosy', oud: 'oudh?|agarwood',
};

const conceptTerms = {
  beach: /\b(aquatic|marine|ocean(?:ic)?|sea(?:water| water| salt|weed)?|water notes|coastal|calone|spindrift|driftwood|coconut|sunscreen|sun lotion|solar|tiar[eé])\b/i,
  serene: /\b(incense|frankincense|olibanum|myrrh|elemi|sandalwood|cedar(?:wood)?|sage|musk|tea|benzoin)\b/i,
};

const scentWords = new RegExp('\\b(?:' + Object.entries(searchAliases)
  .map(([term, aliases]) => `(?<${term}>${aliases})`).join('|') + ')\\b', 'g');
const avoided = /\b(?:no|not|without|avoid|skip|neither|nor|don.t want|do not want)\s+(?:(?:any|anything|something|a|an|the|hint of|notes? of)\s+)*$/;
const restrained = /\b(?:not|nothing)\s+(?:too|overly|very)\s*$/;

function scentIntent(text) {
  let previousMode = 'want';
  let lastEnd = 0;
  return [...text.matchAll(scentWords)].map(match => {
    const priorText = text.slice(0, match.index);
    const gap = text.slice(lastEnd, match.index);
    const term = Object.keys(match.groups).find(key => match.groups[key]);
    const mode = restrained.test(priorText) ? 'less' : avoided.test(priorText) ? 'avoid' :
      previousMode !== 'want' && /^[\s,]*(?:(?:and|or|nor)\s+)?$/.test(gap) ? previousMode : 'want';
    lastEnd = match.index + match[0].length;
    previousMode = mode;
    return { term, mode };
  });
}

export function scentProfile(fragrance) {
  return Object.fromEntries(Object.entries(scentTerms).map(([term, pattern]) => {
    const notes = fragrance.notes.filter(note => pattern.test(term === 'citrus' ? note.replace(/orange blossom/gi, '') : note));
    const family = pattern.test(fragrance.scent_family ?? '');
    const title = pattern.test(displayName(fragrance));
    const prominence = Math.max(0, ...notes.map(note => {
      const tiers = fragrance.note_layers;
      if (tiers?.top?.includes(note)) return 11;
      if (tiers?.heart?.includes(note)) return 8;
      if (tiers?.base?.includes(note)) return 3;
      const index = fragrance.notes.indexOf(note);
      return 3 + 8 * (1 - index / Math.max(1, fragrance.notes.length - 1));
    }));
    return [term, { notes, family, title, prominence: prominence + (title ? 18 : 0) + (family ? 12 : 0),
      signal: notes.length > 0 || family || title }];
  }));
}

export function conceptProfile(fragrance, concept) {
  const pattern = conceptTerms[concept];
  return { notes: fragrance.notes.filter(note => pattern.test(note)), family: pattern.test(fragrance.scent_family ?? '') };
}

const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();
const fragranceStem = name => name.replace(/\s+(?:eau de (?:parfum|toilette|cologne)|pure perfume|edp|edt|edc|parfum|cologne)$/, '');

function findReference(text, collection) {
  const cue = /\b(?:something like|smells? like|similar to|reminds? me of|in the style of|along the lines of|like)\s+/.exec(text);
  if (!cue || avoided.test(text.slice(0, cue.index))) return null;
  const start = cue.index + cue[0].length;
  const subject = normalize(text.slice(start).replace(/^\s*(?:the\s+)?["']?/, ''));
  const candidates = collection.flatMap(fragrance => {
    const name = normalize(displayName(fragrance));
    const stem = fragranceStem(name);
    const house = normalize(fragrance.house);
    const aliases = [name, stem, house + ' ' + name, house + ' ' + stem];
    return [...new Set(aliases)].filter(alias => alias.length >= 3 && (subject === alias || subject.startsWith(alias + ' ')))
      .map(alias => ({ fragrance, alias, generic: name !== stem && (alias === stem || alias === house + ' ' + stem) }));
  }).sort((a, b) => b.alias.length - a.alias.length);
  const selected = candidates[0];
  if (!selected) return null;
  const matching = candidates.filter(item => item.alias === selected.alias);
  const end = text.slice(start).search(/[,;.!?]|\b(?:but|with|without|then|and|except)\b/);
  return { fragrance: selected.fragrance, end: end === -1 ? text.length : start + end, start: cue.index,
    excludedProfiles: new Set(matching.map(item => fragranceKey(item.fragrance))),
    label: selected.generic ? displayName(selected.fragrance).replace(/\s+(?:eau de (?:parfum|toilette|cologne)|edp|edt|edc|parfum|cologne)$/i, '') :
      displayName(selected.fragrance) };
}

const occasionRules = [
  ['Flight', /\b(flight|airplane|on a plane|flying|air travel|airport)\b/],
  ['Family', /\b(family|cousin|parents|in-laws|grandparents|relatives)\b/],
  ['Office', /\b(office|work meeting|coworkers|interview|at work|conference)\b/],
  ['Date', /\b(date night|a date|romantic|anniversary)\b/],
  ['Evening out', /\b(formal|black tie|wedding|gala|evening(?: out)?|night out|party|clubbing|nightclub|at a club|at (?:the|a) bar|bar|drinks out)\b/],
  ['Casual', /\b(casual|errands|hike|hiking|gym|workout|work out|at home|beach|vacation)\b/],
];

const positive = (pattern, text) => {
  const matches = text.matchAll(new RegExp(pattern.source, 'g'));
  return [...matches].some(match => !avoided.test(text.slice(0, match.index)) && !restrained.test(text.slice(0, match.index)));
};

export function interpretInstruction(instruction, selectedOccasion, occasionIsExplicit = false, {
  collection = [], dismissed = new Set(),
} = {}) {
  const text = (instruction ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/[–—]/g, ' ').trim();
  const reference = findReference(text, collection);
  const query = reference ? text.slice(0, reference.start) + ' ' + text.slice(reference.end) : text;
  const chips = new Map();
  const add = (type, value, label = value) => {
    const id = type + ':' + value;
    chips.set(id, { id, type, value, label });
  };

  for (const [occasion, pattern] of occasionRules) if (positive(pattern, query)) add('occasion', occasion);
  if (positive(/\bdinner\b/, query)) {
    if (!occasionIsExplicit || chips.size > 0) {
      if (!chips.has('occasion:Evening out')) add('occasion', 'Evening out', 'Dinner');
    } else add('occasion', selectedOccasion);
  }

  const close = positive(/\b((?:close|tight)[- ]quarters|close[- ]?contact|confined|cramped|crowded|packed|(?:small|tight)[- ](?:room|space|area|apartment|cabin|elevator))\b/, query);
  const serene = positive(/\b(temple|church|mosque|synagogue|religious|worship|prayer (?:service|meeting))\b/, query);
  const quietSetting = positive(/\b(respectful|interview|gym|workout|work out)\b/, query);
  const flightConnection = chips.has('occasion:Flight') && chips.has('occasion:Evening out');
  const soft = close || quietSetting || flightConnection || positive(/\b(soft|subtle|light(?:ly)?|low[- ]projection|quiet|skin scent|office[- ]safe|understated|scent[- ]sensitive)\b/, query) ||
    /\b(too strong|overpowering|(?:no|nothing|not(?: anything)?)(?: too)? (?:strong|loud|heavy)|don.t want.{0,20}\b(strong|loud|heavy))\b/.test(query);
  const strong = positive(/\b(high[- ]projection|strong projection|loud|stand out|beast(?: mode)?|room[- ]filling|big sillage|strong scent)\b/, query);
  if (soft) add('projection', 'soft', 'Prefer soft projection');
  if (strong) add('projection', 'strong', 'Prefer strong projection');
  if (positive(/\bindoors?\b/, query)) add('projection', 'indoor', 'Lower indoor projection');
  if (flightConnection || positive(/\b(long[- ]lasting|long[- ]wear(?:ing)?|all[- ]day|high longevity|long longevity|last (?:a long time|all day|for hours))\b/, query)) {
    add('longevity', 'long', 'Long-lasting');
  }

  const scent = new Map(scentIntent(query).map(item => [item.term, item.mode]));
  const beach = positive(/\b(beach|seaside|poolside|coastal vacation)\b/, query);
  const summer = positive(/\b(vacation|summer)\b/, query);
  const exercise = positive(/\b(gym|workout|work out)\b/, query);
  if (((!beach && summer) || exercise) && !scent.has('fresh')) scent.set('fresh', 'want');
  if (!beach && summer && !scent.has('citrus')) scent.set('citrus', 'want');
  for (const [term, mode] of scent) {
    const title = term[0].toUpperCase() + term.slice(1);
    add(mode, term, mode === 'avoid' ? 'Avoid ' + term : mode === 'less' ? 'Less ' + term : title);
  }
  if (reference) add('similar', fragranceKey(reference.fragrance), 'Like ' + reference.label);
  if (beach) add('style', 'beach', 'Beach · marine or solar');
  if (serene) add('style', 'serene', 'Serene · incense-leaning');

  const season = [...query.matchAll(/\b(spring|summer|fall|autumn|winter)\b/g)]
    .filter(match => !avoided.test(query.slice(0, match.index))).at(-1)?.[0];
  if (season) add('season', season === 'autumn' ? 'Fall' : season[0].toUpperCase() + season.slice(1));
  else if (beach || summer) add('season', 'Summer');
  if (positive(/\b(cold|freezing|frigid|snowy|chilly)\b/, query)) add('weather', 'cold', 'Cold weather');
  else if (positive(/\b(hot|heat|sweltering|humid|warm day)\b/, query)) add('weather', 'hot', 'Hot weather');
  else if (positive(/\b(rainy|raining|wet day)\b/, query)) add('weather', 'rain', 'Rainy weather');
  if (positive(/\bwindy\b/, query)) add('wind', 'windy', 'Windy');

  if (positive(/\b(cozy|cosy|home|rainy|raining|comfort(?:ing)?)\b/, query)) add('style', 'comfort', 'Warm comfort');
  if (positive(/\b(formal|black tie|wedding|gala|elegant|dressy)\b/, query)) add('style', 'formal', 'Formal');
  if (positive(/\b(outdoors?|outside|hike|hiking)\b/, query)) add('style', 'outdoors', 'Outdoors');

  const active = [...chips.values()].filter(chip => !dismissed.has(chip.id));
  const values = type => active.filter(chip => chip.type === type).map(chip => chip.value);
  const occasions = values('occasion');
  const occasion = occasions[0] ?? selectedOccasion;
  const useOccasion = occasions.length > 0 || !active.length && !chips.size;
  const projection = values('projection');
  const wantsStrong = projection.includes('strong');
  const base = occasions.length ? occasions : useOccasion ? [selectedOccasion] : [];
  const lowerIndoors = projection.includes('indoor');
  const moderate = base.some(value => occasionCeilings.has(value));
  const strictSoft = values('style').includes('serene') || (base.length === 1 && base[0] === 'Flight');
  const softPreference = projection.includes('soft') || lowerIndoors || base.includes('Flight');
  const ceiling = strictSoft ? 'soft' : moderate || lowerIndoors ? 'moderate' : null;
  return {
    occasion, occasions: base, useOccasion, chips: strictSoft ? active.filter(chip => chip.id !== 'projection:soft') : active,
    fallback: instruction !== null && !chips.size,
    close: close || base.includes('Flight'), projectionCeiling: ceiling, softPreference,
    strong: wantsStrong && !ceiling && !softPreference, long: values('longevity').length > 0,
    flightConnection: base.includes('Flight') && base.includes('Evening out'),
    want: values('want'), avoid: values('avoid'), less: values('less'),
    reference: values('similar').length ? reference : null,
    season: values('season')[0], weather: values('weather')[0], windy: values('wind').length > 0,
    comfort: values('style').includes('comfort'), formal: values('style').includes('formal'),
    beach: values('style').includes('beach'), serene: values('style').includes('serene'),
    outdoors: values('style').includes('outdoors'),
  };
}

export function contextCaption(context) {
  if (context.fallback) return 'I didn’t catch that — showing ' + context.occasion + ' picks';
  const includes = (type, value) => context.chips.some(chip => chip.type === type && (!value || chip.value === value));
  const occasion = includes('occasion') || !context.useOccasion ? '' : context.occasion;
  const projection = context.projectionCeiling === 'moderate' ? 'Up to moderate projection' :
    context.projectionCeiling === 'soft' ? 'Soft only' : '';
  return [occasion, projection].filter(Boolean).join(' · ');
}
