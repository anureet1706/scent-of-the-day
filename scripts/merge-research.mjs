import { readFileSync, writeFileSync } from 'node:fs';

const inventoryURL = new URL('../data/collection.json', import.meta.url);
const read = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const inventory = read(inventoryURL);
const fields = ['seasons', 'occasions', 'longevity', 'projection', 'scent_family', 'notes', 'photo_url'];
const lists = new Set(['seasons', 'occasions', 'notes']);
const supportable = new Set([...fields, 'identity']);
const [mode, input, start = '1', end = String(inventory.length)] = process.argv.slice(2);

function isHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function sanitizeSources(sources) {
  return (Array.isArray(sources) ? sources : []).filter(source => isHttps(source.url)).map(source => ({
    url: source.url,
    supports: (Array.isArray(source.supports) ? source.supports : []).filter(value => supportable.has(value)),
    ...(typeof source.evidence === 'string' && source.evidence.trim() ? { evidence: source.evidence.trim() } : {}),
  })).filter(source => source.supports.length);
}

function writeInventory() {
  for (const row of inventory) {
    const source = row.sources.find(item => item.supports.includes('projection') &&
      /(^|\.)parfumo\.(com|de)$/i.test(new URL(item.url).hostname) &&
      /\b(?:sillage\s*[:=]?\s*\d+(?:\.\d+)?\s*\/10|\d+(?:\.\d+)?\s*\/10\s+sillage)\b/i.test(item.evidence ?? ''));
    const rating = source?.evidence.match(/\bsillage\s*[:=]?\s*(\d+(?:\.\d+)?)\s*\/10\b|\b(\d+(?:\.\d+)?)\s*\/10\s+sillage\b/i);
    const score = Number(rating?.[1] ?? rating?.[2]);
    if (score >= 0 && score <= 10 && row.projection !== 'unknown') row.projection_score = score;
    else delete row.projection_score;
  }
  const json = '[\n' + inventory.map(row => '  ' + JSON.stringify(row)).join(',\n') + '\n]\n';
  if (/[$€£]\s*\d/.test(json)) throw new Error('Remove financial content from the research evidence.');
  writeFileSync(inventoryURL, json);
}

function applyResearch(research, first, last) {
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last > inventory.length || first > last) {
    throw new Error('Choose a valid one-based range.');
  }
  for (let number = first; number <= last; number++) {
    const row = inventory[number - 1];
    const record = research[number];
    if (!record) continue;
    const reference = record.same_as;
    if (reference && (!Number.isInteger(reference) || !inventory[reference - 1] ||
        !research[reference] || research[reference]?.same_as)) {
      throw new Error('Invalid duplicate reference at row ' + number);
    }
    const metadata = research[reference || number];
    const sources = sanitizeSources(metadata.sources);
    const evidence = new Set(sources.flatMap(source => source.supports));

    for (const field of fields) {
      if (!Object.hasOwn(metadata, field)) continue;
      const value = metadata[field];
      if (value !== 'unknown') {
        const valid = lists.has(field) ? Array.isArray(value) && value.length > 0 &&
          value.every(item => typeof item === 'string' && item.trim()) :
          field === 'photo_url' ? isHttps(value) :
          typeof value === 'string' && value.trim();
        if (!valid || !evidence.has(field)) {
          throw new Error('Invalid or unsourced ' + field + ' at row ' + number);
        }
      }
      row[field] = value;
    }
    if (reference) row.profile_id = inventory[reference - 1].id;
    const retainedSources = row.sources.map(source => ({
      ...source,
      supports: source.supports.filter(field => !Object.hasOwn(metadata, field)),
    })).filter(source => source.supports.length);
    const uniqueSources = new Map([...retainedSources, ...sources].map(source => [JSON.stringify(source), source]));
    row.sources = [...uniqueSources.values()];
    row.research_reviewed = true;
  }
  writeInventory();
}

const reviewed = () => inventory.filter(row => row.research_reviewed).length;
const cited = () => inventory.filter(row => row.sources.length > 0).length;
const unknown = (row, field) => row[field] === 'unknown';
const knownCounts = () => Object.fromEntries(fields.map(field =>
  [field, inventory.filter(row => !unknown(row, field)).length]));

function report() {
  const counts = knownCounts();
  const esc = value => value.replaceAll('|', '\\|');
  const missing = inventory.filter(row => fields.some(field => unknown(row, field)));
  return [
    '# Collection research gaps',
    '',
    inventory.length + ' inventory entries. ' + reviewed() + ' reviewed. ' + cited() + ' with source links. ' +
      missing.length + ' have at least one unknown field.',
    '',
    '| Field | Verified | Unknown |',
    '| --- | ---: | ---: |',
    ...fields.map(field => '| ' + field + ' | ' + counts[field] + ' | ' + (inventory.length - counts[field]) + ' |'),
    '',
    '| Row | Brand | Fragrance | Unknown fields |',
    '| ---: | --- | --- | --- |',
    ...inventory.flatMap((row, index) => {
      const gaps = fields.filter(field => unknown(row, field));
      return gaps.length ? ['| ' + (index + 1) + ' | ' + esc(row.brand) + ' | ' +
        esc(row.name) + ' | ' + gaps.join(', ') + ' |'] : [];
    }),
    '',
    'The sources attached to each inventory record contain the evidence and any documented variant ambiguities.',
    '',
  ].join('\n');
}

if (mode === 'merge' && input) {
  applyResearch(read(input), Number(start), Number(end));
} else if (mode === 'audit' && input) {
  writeFileSync(input, report());
} else {
  throw new Error('Use merge <research.json> [first row] [last row] or audit <report.md>.');
}

console.log(JSON.stringify({ total: inventory.length, reviewed: reviewed(), cited: cited(), ...knownCounts() }));
