import {
  OCCASIONS, SEASONS, KINDS, DEFAULT_CITY, STORAGE_KEY, dateKey, displayName, fragranceKey, loadState, updateSavedState,
  normalizeCollection, normalizeBackup, recordSkip, fragranceFormat, formatLabel,
  fragranceLabel, backfillWearFormats, dateIsValid, hasWearOnDate, groupWearsByDate, shelfCount,
  MIN_SPRAYS, MAX_SPRAYS, validSprays, appendWear, mergeSkips,
  MAX_COMPLIMENTS, validCompliments, backupIsDue,
} from './data.js';
import { recommend, replacePick, selectPicks } from './picks.js';
import { contextCaption, interpretInstruction } from './search-intent.js';
import { fetchJSON, findCities, getForecast, reverseGeocodeCity } from './weather.js';
import { fragranceDossier, summarizeWears, wearStatsByVessel } from './insights.js';

const view = document.querySelector('#view');
const modal = document.querySelector('#modal');
const modalContent = document.querySelector('#modal-content');
let { state, warning } = loadState();
let bundled = [];
let bundledStatus = 'loading';
let forecast = null;
let forecastRequest = 0;
let forecastStatus = 'Loading forecast…';
let forecastDay = dateKey();
let locationRequest = 0;
let shown = [];
const shownInPlan = new Set();
const skippedInPlan = new Set();
let instruction = null;
let draft = '';
const dismissedIntents = new Set();
let toastTimer;
let clearedSkips = null;
let page = 'today';
const filters = { search: '', house: '', kind: '', season: '', occasion: '' };
const collectionSorts = ['Brand', 'Name', 'Size', 'Last worn', 'Community rating', 'My rating'];
let collectionSort = collectionSorts[0];
let focusPlanSearch = false;

const e = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const owned = () => state.collection ?? bundled;
const today = () => dateKey();
const formatDate = (day, options = { month: 'short', day: 'numeric', year: 'numeric' }) =>
  new Date(day + 'T12:00:00').toLocaleDateString(undefined, options);
const wornToday = id => hasWearOnDate(state.wears, id, today());
const title = fragrance => fragrance.house + ' ' + displayName(fragrance);

function toast(message, wearId) {
  const output = document.querySelector('#toast');
  clearTimeout(toastTimer);
  output.innerHTML = '<p>' + e(message) + '</p>' + (wearId ? '<div class="actions toast-actions">' +
    '<button type="button" class="button" data-undo-wear="' + e(wearId) + '">Undo</button>' +
    '<button type="button" class="button" data-add-details="' + e(wearId) + '">Add details</button></div>' : '');
  toastTimer = setTimeout(() => { output.textContent = ''; }, wearId ? 15000 : 4500);
}

async function persist(update) {
  try {
    const next = await updateSavedState(current => {
      const updated = update(current);
      if (updated) updated.wears = backfillWearFormats(updated.wears, updated.collection ?? bundled, bundled);
      return updated;
    });
    if (!next) return false;
    state = next;
    updateBackupIndicator();
    return true;
  } catch {
    toast('Your browser could not save this change. Check available storage.');
    return false;
  }
}

function options(values, selected, placeholder) {
  return (placeholder ? '<option value="">' + e(placeholder) + '</option>' : '') +
    values.map(value => '<option' + (selected === value ? ' selected' : '') + '>' + e(value) + '</option>').join('');
}

function artwork(fragrance) {
  const notes = fragrance.notes.join(' ');
  const tone = /iris|powder|rose|musk/i.test(notes) ? ' soft' : /tea|citrus|fig|salt|juniper/i.test(notes) ? ' cool' : '';
  const icon = '<span class="scent-symbol" aria-hidden="true">✧</span>';
  const photo = fragrance.photo_url ? '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' +
    e(fragrance.photo_url) + '" alt="">' : '';
  return '<span class="scent-icon' + tone + '" aria-hidden="true">' + icon + photo + '</span>';
}

function fragranceMetadata(fragrance) {
  const known = value => value && value.toLowerCase() !== 'unknown' ? value : '';
  return {
    'Notes': fragrance.notes.join(' · '),
    'Longevity': typeof fragrance.longevity === 'number' ? fragrance.longevity + ' h' : known(fragrance.longevity),
    'Projection': known(fragrance.projection),
    'Scent family': known(fragrance.scent_family),
    'Seasons': fragrance.seasons.join(', '),
    'Occasions': fragrance.occasions.join(', '),
    'Size': fragrance.size_ml ? fragrance.size_ml + ' mL' : '',
    'Kind': known(fragrance.kind),
  };
}

function fragranceDetails(id) {
  const fragrance = owned().find(item => item.id === id);
  if (!fragrance) return;
  const info = fragranceDossier(fragrance, [...bundled, ...owned()], state.wears);
  const dossier = [
    ['Last worn', info.last && formatDate(info.last)], ['Wear count', info.count || ''],
    ['My average rating', info.ratingCount ? (info.ratingTotal / info.ratingCount).toFixed(1) + ' / 5' : ''],
    ['Compliments total', info.complimentEntries ? info.compliments : ''],
    ['Vessel', fragrance.size_ml || fragrance.kind ? formatLabel(fragrance) : ''],
    ['Remaining', Number.isFinite(fragrance.remaining_ml) ? fragrance.remaining_ml + ' ml' : ''],
  ].filter(([, value]) => value !== '');
  openModal(displayName(fragrance), '<div class="stack"><div class="detail-identity">' + artwork(fragrance) +
    '<p class="eyebrow">' + e(fragrance.house) + '</p></div>' + (dossier.length ?
    '<section><h3>My dossier</h3><dl class="fragrance-details dossier-details">' + dossier.map(([name, value]) =>
      '<div><dt>' + e(name) + '</dt><dd>' + e(value) + '</dd></div>').join('') + '</dl></section>' : '') +
    '<dl class="fragrance-details">' +
    Object.entries(fragranceMetadata(fragrance)).map(([name, value]) =>
      '<div><dt>' + e(name) + '</dt><dd>' + e(value || 'Unknown') + '</dd></div>').join('') + '</dl></div>');
}

function pageHead(heading, description) {
  return '<header class="page-head"><h1>' + heading + '</h1><p>' + description + '</p></header>';
}

function shelfMessage(emptyMessage) {
  if (state.collection === null) {
    if (bundledStatus === 'loading') return '<p class="empty">Loading your shelf…</p>';
    if (bundledStatus === 'failed') {
      return '<div class="empty"><p>Could not load your shelf.</p>' +
        '<button class="button" data-retry-shelf>Try again</button></div>';
    }
  }
  return '<p class="empty">' + e(emptyMessage) + '</p>';
}

function wearButton(fragrance) {
  const worn = wornToday(fragrance.id);
  return '<button class="button' + (worn ? ' is-worn' : '') + '" data-wear="' + e(fragrance.id) +
    '" aria-label="' + e((worn ? 'Log another wear · ' : 'Wore today · ') + fragranceLabel(fragrance)) + '">' +
    (worn ? '<span>＋ Log another</span><span class="worn-badge">Worn today ✓</span>' : '＋ Wore today') + '</button>';
}

function weatherHTML() {
  const detail = forecast ? Math.round(forecast.low) + '° to ' + Math.round(forecast.high) +
    '°C · ' + forecast.condition + (forecast.wind >= 23 ? ' · Windy' : '') : forecastStatus;
  return '<span class="weather-mark" aria-hidden="true">◈</span><strong>' + e(state.settings.city.label) +
    '</strong><span aria-hidden="true">·</span><span>' + e(detail) + '</span>';
}

function renderToday() {
  const date = formatDate(today(), { weekday: 'long', month: 'long', day: 'numeric' });
  view.innerHTML = '<section class="hero"><p class="eyebrow">' + e(date) + '</p>' +
    '<h1>Scent of the Day</h1>' +
    '<button class="weather" data-location aria-haspopup="dialog" title="Change forecast location">' + weatherHTML() + '</button></section>' +
    '<section class="panel planner" aria-label="Today’s plans"><fieldset><legend>What’s the occasion?</legend><div class="chips">' +
    OCCASIONS.map(value => '<button class="chip" data-occasion="' + value + '" aria-pressed="' +
      (state.settings.occasion === value) + '">' + value + '</button>').join('') +
    '</div></fieldset><form id="instruction-form" class="inline-form"><label>Describe your plans' +
    '<input name="instruction" type="search" maxlength="400" placeholder="e.g. Citrus, long-lasting" value="' + e(draft) +
    '"></label><button class="button primary">Find picks</button></form></section>' +
    '<section class="today-results" aria-labelledby="picks-title"><div class="section-head"><div><h2 id="picks-title" tabindex="-1">Today’s picks</h2>' +
    '<p id="pick-context" aria-live="polite"></p></div><button class="button" data-shuffle>⇄ Shuffle</button></div>' +
    '<div id="intent-chips" class="intent-chips" aria-label="Search criteria" hidden></div>' +
    '<div id="picks" class="pick-grid" aria-live="polite"></div><p id="picks-limit" class="shelf-caption" role="status" hidden></p>' +
    '<section id="near-misses" class="near-misses" aria-labelledby="near-title" hidden></section></section>' +
    '<p class="shelf-caption" id="shelf-caption"></p>';
  renderPicks();
}

function resetPicks() {
  shown = [];
  shownInPlan.clear();
  skippedInPlan.clear();
}

function pickCard({ fragrance, reason, projection, longevity, nearMiss, advisoryOnly }) {
  const projectionLabel = { soft: 'Soft projection', moderate: 'Moderate projection', strong: 'Strong projection', unknown: 'Projection unknown' }[projection];
  return '<article class="pick' + (nearMiss ? ' near-pick' : '') + '">' +
    (nearMiss ? '<p class="near-note">' + e(nearMiss) + '</p>' : '') +
    '<h3><button class="pick-top" data-details="' + e(fragrance.id) +
    '" aria-haspopup="dialog" aria-label="Details for ' + e(fragranceLabel(fragrance)) + '">' + artwork(fragrance) +
    '<span class="pick-title"><span class="eyebrow">' + e(fragrance.house) + '</span><span>' +
    e(displayName(fragrance)) + '</span><span class="tag">' + e(formatLabel(fragrance)) +
    '</span></span></button></h3><p class="performance"><span>' + e(projectionLabel) + '</span><span>' +
    e('Longevity ' + longevity.label.toLowerCase()) + '</span></p><p class="reason">' + e(reason) +
    '</p>' + (advisoryOnly ? '' : '<div class="pick-actions">' + wearButton(fragrance) + (nearMiss ? '' :
      '<button class="button skip-button" data-skip="' + e(fragrance.id) +
      '" aria-label="Not this one · ' + e(fragranceLabel(fragrance)) + '">Not this one</button>') + '</div>') + '</article>';
}

function renderPickAlternatives(result) {
  const section = view.querySelector('#near-misses');
  const limit = view.querySelector('#picks-limit');
  const count = shown.length;
  const constrained = result.context.projectionCeiling === 'soft' ? 'your soft projection limit' :
    result.context.projectionCeiling === 'moderate' ? 'your moderate projection limit' : '';
  const requirements = [constrained, result.context.strictLong ? 'the longevity minimum' : '',
    result.context.avoid.length ? 'your exclusions' : ''].filter(Boolean);
  const criteria = requirements.length ? requirements.join(' and ') : 'this plan';
  limit.hidden = count >= 3 || !owned().length;
  limit.textContent = count === 1 ? 'Only one fragrance on your shelf meets ' + criteria + '.' :
    count === 2 ? 'Only two fragrances on your shelf meet ' + criteria + '.' :
      'No fragrances on your shelf meet ' + criteria + '.';
  const near = count < 3 ? result.nearMisses.filter(pick => !skippedInPlan.has(fragranceKey(pick.fragrance))).slice(0, 3 - count) : [];
  section.hidden = near.length === 0;
  section.innerHTML = near.length ? '<h3 id="near-title">Near misses</h3><div class="pick-grid">' + near.map(pickCard).join('') + '</div>' : '';
}

function renderPicks({ shuffle = false, replace = false, skippedButton = null } = {}) {
  if (page !== 'today') return;
  const result = recommend({
    collection: owned(), selectedOccasion: state.settings.occasion, instruction, weather: forecast,
    date: new Date(), wears: state.wears, skips: state.skips,
    occasionIsExplicit: state.settings.occasionIsExplicit, dismissed: dismissedIntents,
  });
  for (const chip of view.querySelectorAll('[data-occasion]')) {
    chip.setAttribute('aria-pressed', String(result.context.useOccasion && chip.dataset.occasion === result.context.occasion));
  }
  const ranked = result.ranked.filter(pick => !skippedInPlan.has(fragranceKey(pick.fragrance)));
  const previous = shown;
  if (skippedButton) {
    shown = replacePick(ranked, shown, skippedButton.dataset.skip);
  } else if (shuffle || replace || !shown.length) {
    shown = selectPicks(ranked, shuffle ? shown : [], shownInPlan);
  }
  for (const pick of shown) shownInPlan.add(fragranceKey(pick.fragrance));
  const caption = view.querySelector('#pick-context');
  caption.textContent = contextCaption(result.context);
  caption.hidden = !caption.textContent;
  const chips = view.querySelector('#intent-chips');
  chips.innerHTML = result.context.chips.map(({ id, label }) =>
    '<button type="button" class="intent-chip" data-dismiss-intent="' + e(id) + '" aria-label="' + e('Remove ' + label) +
    '">' + e(label) + ' <span aria-hidden="true">×</span></button>').join('');
  chips.hidden = !result.context.chips.length;
  view.querySelector('[data-shuffle]').disabled = ranked.length < 2;
  const grid = view.querySelector('#picks');
  if (!shown.length) {
    grid.innerHTML = owned().length ? '' : shelfMessage('Import a collection with owned fragrances to see picks.');
  } else if (skippedButton) {
    const index = previous.findIndex(pick => pick.fragrance.id === skippedButton.dataset.skip);
    const card = skippedButton.closest('.pick');
    if (shown.length === previous.length) card.outerHTML = pickCard(shown[index]);
    else card.remove();
  } else {
    grid.innerHTML = shown.map(pickCard).join('');
  }
  if (skippedButton) {
    const index = previous.findIndex(pick => pick.fragrance.id === skippedButton.dataset.skip);
    const next = grid.children[Math.min(index, shown.length - 1)]?.querySelector('[data-skip]');
    (next ?? view.querySelector('#picks-title')).focus({ preventScroll: true });
  }
  renderPickAlternatives(result);
  view.querySelector('#shelf-caption').innerHTML = (state.collection === null ? 'Bundled shelf' : 'Imported shelf') +
    ' · ' + shelfCount(owned()) + ' <span aria-hidden="true">·</span> <button class="text-button" data-import>Import collection</button>';
}

async function skipPick(button) {
  const pick = shown.find(item => item.fragrance.id === button.dataset.skip);
  if (!pick) return;
  button.disabled = true;
  const saved = await persist(current => ({ ...current, skips: recordSkip(current.skips, pick.fragrance) }));
  button.disabled = false;
  if (!saved || !button.isConnected) return;
  skippedInPlan.add(fragranceKey(pick.fragrance));
  renderPicks({ skippedButton: button });
}

async function refreshWeather() {
  const request = ++forecastRequest;
  forecastDay = today();
  forecastStatus = 'Loading forecast…';
  forecast = null;
  const updateWeather = () => {
    if (page === 'today') view.querySelector('.weather').innerHTML = weatherHTML();
  };
  updateWeather();
  try {
    const next = await getForecast(state.settings.city);
    if (request !== forecastRequest) return;
    forecast = next;
  } catch {
    if (request !== forecastRequest) return;
    forecastStatus = 'Forecast unavailable';
  }
  updateWeather();
  renderPicks({ replace: true });
}

function renderCollection() {
  const houses = [...new Set(owned().map(item => item.house))].sort((a, b) => a.localeCompare(b));
  const otherKinds = [...new Set(owned().map(item => item.kind).filter(kind => kind && !KINDS.includes(kind)))];
  if (!houses.includes(filters.house)) filters.house = '';
  if (![...KINDS, ...otherKinds].includes(filters.kind)) filters.kind = '';
  view.innerHTML = pageHead('Collection', shelfCount(owned())) +
    '<div class="section-head"><p class="muted">' + (state.collection === null ? 'Bundled shelf' : 'Imported shelf') +
    '</p><button class="button" data-import>Import collection</button></div>' +
    '<div class="panel filters"><label class="wide">Search<input type="search" data-filter="search" placeholder="Name, house or note" value="' +
    e(filters.search) + '"></label><label>Brand<select data-filter="house">' + options(houses, filters.house, 'All') +
    '</select></label><label>Kind<select data-filter="kind">' + options(KINDS.concat(otherKinds), filters.kind, 'All') +
    '</select></label><label>Season<select data-filter="season">' + options(SEASONS, filters.season, 'All') +
    '</select></label><label>Occasion<select data-filter="occasion">' + options(OCCASIONS, filters.occasion, 'All') +
    '</select></label><label class="collection-sort">Sort by<select data-collection-sort>' + options(collectionSorts, collectionSort) + '</select></label></div>' +
    '<div class="collection-tools"><p id="collection-count" class="muted" aria-live="polite"></p>' +
    '<button type="button" class="button" data-clear-filters hidden>Clear filters</button></div>' +
    '<div id="collection-results" class="collection-grid"></div>';
  renderCollectionResults();
}

function renderCollectionResults() {
  const query = filters.search.trim().toLowerCase();
  const results = owned().filter(item =>
    (!query || [title(item), ...item.notes].some(value => value.toLowerCase().includes(query))) &&
    (!filters.house || item.house === filters.house) && (!filters.kind || item.kind === filters.kind) &&
    (!filters.season || item.seasons.includes(filters.season) || item.seasons.includes('All seasons')) &&
    (!filters.occasion || item.occasions.includes(filters.occasion)));
  const history = wearStatsByVessel(state.wears);
  const rating = item => {
    const stats = history.get(item.id);
    return stats?.ratingCount ? stats.ratingTotal / stats.ratingCount : 0;
  };
  const comparators = {
    Name: (a, b) => displayName(a).localeCompare(displayName(b)),
    Size: (a, b) => (b.size_ml ?? 0) - (a.size_ml ?? 0),
    'Last worn': (a, b) => (history.get(b.id)?.last ?? '').localeCompare(history.get(a.id)?.last ?? ''),
    'Community rating': (a, b) => (b.scent_rating ?? 0) - (a.scent_rating ?? 0),
    'My rating': (a, b) => rating(b) - rating(a),
  };
  const compare = comparators[collectionSort];
  results.sort((a, b) => (compare?.(a, b) ?? 0) || title(a).localeCompare(title(b)));
  const hasFilters = Object.values(filters).some(Boolean);
  view.querySelector('[data-clear-filters]').hidden = !hasFilters && collectionSort === collectionSorts[0];
  const resultCount = view.querySelector('#collection-count');
  resultCount.hidden = !hasFilters;
  resultCount.textContent = 'Matching ' + shelfCount(results);
  view.querySelector('#collection-results').innerHTML = results.length ? results.map(item => {
    const fields = fragranceMetadata(item);
    const profile = [formatLabel(item), fields.Longevity,
      fields.Projection ? fields.Projection + ' projection' : '', fields['Scent family'],
      item.scent_rating ? 'Community ' + item.scent_rating + '/10' : '',
      rating(item) ? 'My rating ' + rating(item).toFixed(1) + '/5' : ''].filter(Boolean).join(' · ');
    return '<article class="collection-card"><button type="button" class="collection-detail" data-details="' + e(item.id) +
      '" aria-haspopup="dialog" aria-label="' + e('Details for ' + fragranceLabel(item)) + '">' + artwork(item) +
      '<span class="eyebrow">' + e(item.house) + '</span><span class="collection-name">' + e(displayName(item)) +
      '</span><span class="tag">' + e(profile) + '</span><span class="reason">' + e(fields.Notes) + '</span><span class="tag">' +
      e([fields.Seasons, fields.Occasions].filter(Boolean).join(' · ')) + '</span></button>' +
      wearButton(item) + '</article>';
  }).join('') : hasFilters && owned().length ? '<div class="empty">' + (query ?
    '<p>No fragrance matches “' + e(filters.search.trim()) + '” — did you mean to describe your plans?</p>' +
    '<button type="button" class="button" data-collection-plan>Describe your plans</button>' : '<p>No vessels match these filters.</p>') + '</div>' :
    shelfMessage('No owned vessels on this shelf.');
}

function openModal(heading, content) {
  modalContent.innerHTML = '<div class="modal-head"><h2 id="modal-title">' + e(heading) +
    '</h2><button class="icon-button" data-close aria-label="Close">×</button></div>' + content;
  if (!modal.open) modal.showModal();
}

function settings() {
  openModal('Settings', '<div class="stack">' +
    '<section><h3>Collection</h3><p class="muted">Load your collection JSON on this device.</p>' +
    '<div class="actions"><button class="button" data-import>Import collection</button></div></section>' +
    '<section class="settings-block"><h3>Backup</h3><p class="muted">Save or restore this device’s shelf, settings, wear log and skip history.</p>' +
    '<div id="backup-status" aria-live="polite">' + backupStatus() + '</div>' +
    '<div class="actions"><button class="button" data-export>Export JSON</button>' +
    '<button class="button" data-restore>Import backup</button></div></section></div>');
}

function backupStatus() {
  const label = state.lastBackup ? formatDate(state.lastBackup) : 'No export recorded';
  const nudge = state.lastBackup ? 'It’s been more than 30 days. Export a fresh copy of your wear log.' :
    'Export a copy of your wear log to keep it recoverable.';
  return '<p><strong>Last backed up</strong> · ' + e(label) + '</p>' +
    (backupNeedsAttention() ? '<p class="backup-nudge">' + e(nudge) + '</p>' : '');
}

function backupNeedsAttention() {
  return (Boolean(state.lastBackup) || state.wears.length > 0 || state.skips.length > 0 || state.collection !== null) && backupIsDue(state.lastBackup);
}

function updateBackupIndicator() {
  const button = document.querySelector('#settings-button');
  const status = modalContent.querySelector('#backup-status');
  const due = backupNeedsAttention();
  button.classList.toggle('backup-due', due);
  button.setAttribute('aria-label', due ? 'Settings · Backup due' : 'Settings');
  if (modal.open && status) status.innerHTML = backupStatus();
}

function locationPicker() {
  openModal('Forecast location', '<div class="stack"><p>Current forecast for <strong>' +
    e(state.settings.city.label) + '</strong></p><div class="actions">' +
    '<button class="button primary" data-current-location>Use my current location</button>' +
    '<button class="button" data-default-city>Reset to Sherwood Park</button></div>' +
    '<form id="city-form" class="inline-form"><label>City<input type="search" name="city" maxlength="100" required ' +
    'placeholder="e.g. Edmonton, Alberta"></label><button class="button">Search cities</button></form>' +
    '<div id="city-results" aria-live="polite"></div>' +
    '<p class="muted">Weather by <a class="text-button" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a></p></div>');
}

async function setForecastCity(city) {
  if (!await persist(current => ({ ...current, settings: { ...current.settings, city } }))) return false;
  locationRequest += 1;
  modal.close();
  shown = [];
  forecast = null;
  forecastStatus = 'Loading forecast…';
  render();
  refreshWeather();
  view.querySelector('[data-location]')?.focus({ preventScroll: true });
  toast('Forecast location updated.');
  return true;
}

function useCurrentLocation(button) {
  const request = ++locationRequest;
  const result = modalContent.querySelector('#city-results');
  const isActive = () => request === locationRequest && modal.open && button.isConnected;
  if (!navigator.geolocation) {
    result.textContent = 'Location is unavailable here. Search for your city instead.';
    return;
  }
  button.disabled = true;
  result.textContent = 'Finding your location…';
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    if (!isActive()) return;
    result.textContent = 'Looking up your city…';
    try {
      const city = await reverseGeocodeCity(coords);
      if (isActive() && !await setForecastCity(city)) result.textContent = 'Your location could not be saved.';
    } catch {
      if (isActive()) result.textContent = 'Could not find a city for your location. Try again or search by name.';
    } finally {
      if (isActive()) button.disabled = false;
    }
  }, error => {
    if (!isActive()) return;
    button.disabled = false;
    result.textContent = error.code === 1 ? 'Location access was denied. You can search for a city instead.' :
      'Could not get your location. Try again or search for a city.';
  }, { timeout: 10000, maximumAge: 120000 });
}

function importDialog(backup = false) {
  openModal(backup ? 'Import backup' : 'Import collection',
    '<form class="stack" id="import-form" data-backup="' + backup + '">' +
    '<p class="muted">' + (backup ? 'This replaces your current wear log, skip history, city and imported shelf.' :
      'This replaces the shelf on this device. Your wear log and skip history are kept.') + '</p>' +
    '<label>JSON file<input type="file" name="file" accept=".json,application/json" required></label>' +
    '<p class="form-status" role="status"></p><div class="actions"><button class="button primary">' +
    (backup ? 'Restore backup' : 'Replace collection') + '</button><button type="button" class="button" data-close>Cancel</button></div></form>');
}

async function importFile(form) {
  const output = form.querySelector('.form-status');
  const submit = form.querySelector('button[type="submit"], button.primary');
  submit.disabled = true;
  output.textContent = '';
  try {
    const file = form.elements.file.files[0];
    if (!file) return;
    const raw = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    if (!modal.open || !form.isConnected) return;
    const backup = form.dataset.backup === 'true';
    const imported = backup ? normalizeBackup(raw) : normalizeCollection(raw);
    if (!await persist(current => backup ? imported : { ...current, collection: imported })) return;
    Object.keys(filters).forEach(key => { filters[key] = ''; });
    resetPicks();
    modal.close();
    if (backup) {
      instruction = null;
      draft = '';
      dismissedIntents.clear();
      clearedSkips = null;
    }
    render();
    if (backup) refreshWeather();
    toast(backup ? 'Backup restored.' : 'Imported ' + shelfCount(imported) + '.');
  } catch (error) {
    output.textContent = error instanceof SyntaxError ? 'This file is not valid JSON.' : error.message;
  } finally {
    submit.disabled = false;
  }
}

async function exportBackup(button) {
  const latest = loadState();
  const current = latest.warning ? state : latest.state;
  const exported = today();
  const backup = { ...current, lastBackup: exported, collection: current.collection ?? (bundledStatus === 'ready' ? bundled : null) };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'scent-of-the-day-' + exported + '.backup.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  button.disabled = true;
  try {
    await persist(latest => ({ ...latest, lastBackup: exported }));
  } finally {
    button.disabled = false;
  }
}

async function searchCities(form) {
  const result = modalContent.querySelector('#city-results');
  const request = ++locationRequest;
  modalContent.querySelector('[data-current-location]').disabled = false;
  result.textContent = 'Searching…';
  const query = form.elements.city.value.trim();
  try {
    const cities = await findCities(query);
    if (request !== locationRequest || !modal.open || !form.isConnected) return;
    result.textContent = cities.length ? '' : 'No matching cities. Try the city name by itself.';
    for (const city of cities) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button search-result';
      button.textContent = city.label;
      button.addEventListener('click', () => setForecastCity(city));
      result.append(button);
    }
  } catch (error) {
    if (request === locationRequest && modal.open && form.isConnected) result.textContent = error.message;
  }
}

function renderLog() {
  const days = groupWearsByDate(state.wears);
  const count = state.wears.length;
  view.innerHTML = pageHead('Wear log', 'What you wore and how it felt.') +
    '<div class="section-head"><p class="muted">' + count + (count === 1 ? ' wear' : ' wears') +
    '</p><button class="button primary" data-search-wear>＋ Log a wear</button></div>' +
    (days.length ? days.map(([day, entries]) =>
      '<section class="wear-day"><h2><time datetime="' + e(day) + '">' + e(formatDate(day)) +
      '</time></h2>' + entries.map(wearEntry).join('') + '</section>').join('') :
      '<p class="empty">Your wear log is empty. Log a wear from here or from Today’s picks.</p>');
}

function wearEntry(entry) {
  const sprays = Number.isSafeInteger(entry.sprays) ? entry.sprays + (entry.sprays === 1 ? ' spray' : ' sprays') : '';
  const compliments = entry.compliments == null ? '' : entry.compliments + (entry.compliments === 1 ? ' compliment' : ' compliments');
  const details = [entry.occasion, sprays, entry.rating ? '★ ' + entry.rating + '/5' : '', compliments].filter(Boolean).join(' · ');
  return '<article class="entry"><div><h3>' + e(displayName(entry)) + '</h3><p class="muted">' +
    e(entry.house + ' · ' + formatLabel(entry)) + '</p><p class="muted">' + e(details) +
    '</p>' + (entry.complimentContext ? '<p class="muted">' + e(entry.complimentContext) + '</p>' : '') +
    wearNote(entry.note) + '</div><div class="actions">' +
    '<button class="button" data-edit="' + e(entry.id) + '">Edit</button>' +
    '<button class="button" data-delete="' + e(entry.id) + '">Delete</button></div></article>';
}

function wearNote(note) {
  if (!note) return '';
  if (note.length <= 110 && note.split('\n').length < 3) return '<p>' + e(note) + '</p>';
  const preview = note.replace(/\s+/g, ' ').slice(0, 104).trim();
  return '<details class="wear-note"><summary><span class="wear-note-preview">' + e(preview) + '… </span>' +
    '<span class="wear-note-more">Read full note</span><span class="wear-note-less">Hide full note</span></summary>' +
    '<p>' + e(note) + '</p></details>';
}

function wearDefaults() {
  const { occasion, occasionIsExplicit } = state.settings;
  const context = interpretInstruction(instruction, occasion, occasionIsExplicit, { collection: owned(), dismissed: dismissedIntents });
  return { date: today(), occasion: context.occasion, sprays: null, rating: null, note: '' };
}

async function logWear(button) {
  const fragrance = owned().find(item => item.id === button.dataset.wear);
  if (!fragrance || button.disabled) return;
  button.disabled = true;
  try {
    await addWear(fragrance, wearDefaults(), true);
  } finally {
    button.disabled = false;
  }
}

async function addWear(fragrance, fields, quick = false) {
  const entry = {
    id: Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, '0')).join(''),
    fragranceId: fragrance.id, name: fragrance.name, house: fragrance.house, format: fragranceFormat(fragrance),
    ...(quick ? { quickLoggedAt: Date.now() } : {}),
    ...fields,
  };
  if (!await persist(current => appendWear(current, entry))) return;
  if (modal.open) modal.close();
  refreshWearView(fragrance.id);
  toast('Logged ' + fragranceLabel(fragrance) + '.', quick ? entry.id : undefined);
}

function refreshWearView(fragranceId) {
  const target = Array.from(view.querySelectorAll('[data-wear]')).find(button => button.dataset.wear === fragranceId);
  const fragrance = owned().find(item => item.id === fragranceId);
  if (!target || !fragrance) {
    render();
    return;
  }
  target.outerHTML = wearButton(fragrance);
  Array.from(view.querySelectorAll('[data-wear]')).find(button => button.dataset.wear === fragranceId)?.focus();
}

function searchWear() {
  openModal('Log a wear', '<div class="stack"><label>Search your collection<input type="search" id="wear-search" ' +
    'placeholder="Fragrance or house"></label><div id="wear-search-results" aria-live="polite"></div></div>');
  modalContent.querySelector('#wear-search').focus();
  renderWearSearch('');
}

function renderWearSearch(value) {
  const query = value.trim().toLowerCase();
  const order = new Map();
  const recentIDs = new Set();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 13);
  const firstRecentDay = dateKey(cutoff);
  const lastRecentDay = today();
  for (const [day, entries] of groupWearsByDate(state.wears)) {
    for (const { fragranceId } of entries) {
      if (!order.has(fragranceId)) order.set(fragranceId, order.size);
      if (day >= firstRecentDay && day <= lastRecentDay) recentIDs.add(fragranceId);
    }
  }
  const rank = item => order.get(item.id) ?? order.size;
  const results = owned().filter(item => [title(item), item.name, fragranceLabel(item)]
    .some(text => text.toLowerCase().includes(query)))
    .sort((first, second) => rank(first) - rank(second)).slice(0, 12);
  const rows = items => items.map(item =>
    '<button type="button" class="button search-result wear-search-result" data-new-wear="' + e(item.id) + '">' +
    '<span>' + e(fragranceLabel(item)) + '</span>' + (wornToday(item.id) ? '<span class="worn-badge">Worn today ✓</span>' : '') +
    '</button>').join('');
  const recent = results.filter(item => recentIDs.has(item.id));
  const other = results.filter(item => !recentIDs.has(item.id));
  modalContent.querySelector('#wear-search-results').innerHTML = results.length ?
    (recent.length ? '<h3 class="search-group-title">Recently used</h3>' + rows(recent) : '') +
    (recent.length && other.length ? '<h3 class="search-group-title">Other matches</h3>' : '') + rows(other) :
    shelfMessage('No owned fragrances match.');
}

function editWear(id) {
  const entry = state.wears.find(item => item.id === id);
  if (entry) openWearForm(entry, entry);
}

function startWear(id) {
  const fragrance = owned().find(item => item.id === id);
  if (fragrance) openWearForm(fragrance);
}

function openWearForm(fragrance, entry) {
  const fields = entry ?? wearDefaults();
  const target = entry ? 'data-id' : 'data-fragrance';
  const id = entry ? entry.id : fragrance.id;
  const legacySprays = fields.sprays != null && !validSprays(fields.sprays) ? fields.sprays : null;
  openModal(entry ? 'Edit wear' : 'Log a wear', '<form class="stack" id="wear-form" ' + target + '="' + e(id) + '"><p>' +
    e(fragranceLabel(fragrance)) + '</p><label>Date<input type="date" name="date" required max="' +
    today() + '" value="' + e(fields.date) + '"></label><label>Occasion<select name="occasion">' +
    options(OCCASIONS, fields.occasion) + '</select></label>' +
    '<label>Sprays<input type="number" name="sprays" aria-describedby="sprays-error" min="' + MIN_SPRAYS + '" max="' + MAX_SPRAYS +
    '" step="1" inputmode="numeric" placeholder="Optional" value="' + e(legacySprays === null ? fields.sprays ?? '' : '') + '"></label>' +
    '<p id="sprays-error" class="form-status" aria-live="polite" hidden></p>' +
    (legacySprays === null ? '' : '<p class="muted">Previously logged ' + legacySprays + ' sprays. Enter 1–20 to update that count.</p>') +
    '<label>Rating<select name="rating">' +
    options(['1', '2', '3', '4', '5'], fields.rating ? String(fields.rating) : '', 'No rating') +
    '</select></label><label>Compliments<input type="number" name="compliments" min="0" max="' + MAX_COMPLIMENTS +
    '" step="1" inputmode="numeric" placeholder="Optional" value="' + e(fields.compliments ?? '') + '"></label>' +
    '<label>Who or context <span class="muted">(optional)</span><input name="complimentContext" maxlength="200" value="' +
    e(fields.complimentContext ?? '') + '"></label><label>Notes<textarea name="note" maxlength="400" rows="3">' + e(fields.note) +
    '</textarea></label><p class="form-status" role="status"></p><div class="actions">' +
    '<button class="button primary" type="submit">Save wear</button>' + (entry ?
      '<button type="button" class="button" data-delete="' + e(entry.id) + '">Delete</button>' :
      '<button type="button" class="button" data-search-wear>Back to search</button>') + '</div></form>');
  modalContent.querySelector('input[name="date"]').focus();
}

async function saveWear(form) {
  const { date, occasion, sprays, rating, note, compliments, complimentContext } = form.elements;
  const status = form.querySelector('.form-status');
  if (!dateIsValid(date.value) || date.value > today()) {
    status.textContent = 'Choose today or a past date.';
    return;
  }
  const count = sprays.value === '' ? null : sprays.valueAsNumber;
  if (showSpraysError(sprays)) {
    sprays.focus();
    return;
  }
  const complimentCount = compliments.value === '' ? null : compliments.valueAsNumber;
  if (complimentCount !== null && !validCompliments(complimentCount)) {
    status.textContent = 'Enter 0–99 compliments or leave it blank.';
    return;
  }
  const fields = { date: date.value, occasion: occasion.value, sprays: count, rating: Number(rating.value) || null,
    note: note.value.trim(), compliments: complimentCount, complimentContext: complimentContext.value.trim() };
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    if (form.dataset.fragrance) {
      const fragrance = owned().find(item => item.id === form.dataset.fragrance);
      if (fragrance) await addWear(fragrance, fields);
      else status.textContent = 'This fragrance is no longer on your shelf.';
      return;
    }
    const id = form.dataset.id;
    let entry;
    const saved = await persist(current => {
      entry = current.wears.find(item => item.id === id);
      if (!entry) return null;
      const sprays = fields.sprays === null && !validSprays(entry.sprays) ? entry.sprays : fields.sprays;
      return { ...current, wears: current.wears.map(item => item.id === id ? { ...item, ...fields, sprays } : item) };
    });
    if (!saved) {
      if (!entry) status.textContent = 'This wear is no longer in your log.';
      return;
    }
    modal.close();
    refreshWearView(entry.fragranceId);
    toast('Wear updated.');
  } finally {
    submit.disabled = false;
  }
}

function showSpraysError(field) {
  const invalid = field.validity.badInput || (field.value !== '' && !validSprays(field.valueAsNumber));
  const error = field.form.querySelector('#sprays-error');
  error.hidden = !invalid;
  error.textContent = invalid ? 'Enter a whole number from 1 to 20, or leave sprays blank.' : '';
  field.setAttribute('aria-invalid', String(invalid));
  return invalid;
}

function confirmDelete(id) {
  const entry = state.wears.find(item => item.id === id);
  if (!entry) return;
  openModal('Delete wear?', '<div class="stack"><p>' + e(fragranceLabel(entry) + ' · ' + formatDate(entry.date)) +
    '</p><div class="actions"><button class="button" data-edit="' + e(id) + '">Cancel</button>' +
    '<button class="button primary" data-confirm-delete="' + e(id) + '">Delete wear</button></div></div>');
}

async function removeWear(id, undo = false) {
  const entry = state.wears.find(item => item.id === id);
  if (!entry || !await persist(current => ({ ...current, wears: current.wears.filter(item => item.id !== id) }))) return;
  if (!undo && modal.open) modal.close();
  refreshWearView(entry.fragranceId);
  toast(undo ? 'Wear undone.' : 'Wear deleted.');
}

function statsList(items, empty) {
  return items.length ? '<ul class="stat-list">' + items.map(([name, detail]) =>
    '<li><strong>' + e(name) + '</strong><span>' + e(detail) + '</span></li>').join('') + '</ul>' :
    '<p class="muted">' + e(empty) + '</p>';
}

async function clearSkipHistory(button) {
  button.disabled = true;
  let removed;
  const saved = await persist(current => {
    if (!current.skips.length) return null;
    removed = current.skips;
    return { ...current, skips: [] };
  });
  button.disabled = false;
  if (!saved) return;
  clearedSkips = mergeSkips(removed, clearedSkips ?? []);
  resetPicks();
  render();
  view.querySelector('[data-undo-skips]')?.focus();
}

async function undoSkipHistory(button) {
  if (!clearedSkips) return;
  const earlier = clearedSkips;
  clearedSkips = null;
  button.disabled = true;
  const saved = await persist(current => ({ ...current, skips: mergeSkips(current.skips, earlier) }));
  button.disabled = false;
  if (!saved) {
    clearedSkips = earlier;
    return;
  }
  resetPicks();
  render();
  view.querySelector('[data-clear-skips]')?.focus();
}

function shelfSuggestions(items) {
  return items.length ? '<ul class="stat-list neglected-list">' + items.map(({ days, formats }) => {
    const fragrance = formats[0];
    return '<li><div class="neglected-heading"><strong>' + e(displayName(fragrance) + ' · ' + fragrance.house) +
      '</strong>' + (days === undefined ? '' : '<span>' + days + ' days</span>') + '</div>' + formats.map(format =>
      '<div class="neglected-format"><span>' + e(formatLabel(format)) + '</span><button type="button" class="button" data-details="' +
      e(format.id) + '" aria-haspopup="dialog" aria-label="' + e('Details for ' + fragranceLabel(format)) + '">Details' +
      '</button><button type="button" class="button" data-new-wear="' + e(format.id) + '" aria-label="' +
      e('Log a wear of ' + fragranceLabel(format)) + '">Log wear</button></div>').join('') + '</li>';
  }).join('') + '</ul>' : '<p class="muted">No fragrances are overdue.</p>';
}

function renderInsights() {
  const collection = owned();
  const stats = summarizeWears(collection, state.wears, today());
  const formatsByProfile = new Map();
  for (const fragrance of collection) {
    const profile = fragranceKey(fragrance);
    const formats = formatsByProfile.get(profile) ?? new Set();
    formats.add(formatLabel(fragrance));
    formatsByProfile.set(profile, formats);
  }
  const skipped = [...state.skips].sort((a, b) => b.count - a.count || title(a).localeCompare(title(b)));
  const days = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const calendar = '<div class="calendar" aria-label="Four-week wear calendar">' +
    days.map(day => '<span class="muted">' + day + '</span>').join('') +
    stats.calendar.map(day => day.future ? '<span aria-hidden="true"></span>' :
      '<span class="day' + (day.logged ? ' logged' : '') + (day.today ? ' today' : '') + '" title="' +
      e(formatDate(day.date) + (day.logged ? ' · Wore a fragrance' : ' · No wear logged')) + '"' +
      (day.today ? ' aria-current="date"' : '') + '>' + Number(day.date.slice(-2)) + '</span>').join('') + '</div>';
  view.innerHTML = pageHead('Insights', stats.totalWears + (stats.totalWears === 1 ? ' total wear' : ' total wears') + ' · ' + shelfCount(collection)) +
    '<div class="insight-grid"><section class="panel"><h2>Wear calendar</h2><p class="muted">' + stats.streak +
    (stats.streak === 1 ? ' day in your current streak' : ' days in your current streak') + '</p>' + calendar +
    '<p class="shelf-caption">Gold dates have a logged wear.</p></section>' +
    '<section class="panel"><h2>Most worn</h2>' +
    statsList(stats.mostWorn.slice(0, 10).map(item => [item.name, item.count + (item.count === 1 ? ' wear' : ' wears')]),
      'Log a wear to start tracking favorites.') + '</section>' +
    '<section class="panel"><h2>Wears by occasion</h2>' +
    statsList(stats.byOccasion.map(([occasion, count]) => [occasion, String(count)]), '') + '</section>' +
    '<section class="panel"><h2>Compliments</h2><p>' + stats.totalCompliments +
    (stats.totalCompliments === 1 ? ' compliment recorded' : ' compliments recorded') + '</p>' +
    statsList(stats.mostComplimented.slice(0, 5).map(({ name, count }) => [name, String(count)]), 'Add compliments to a wear to see them here.') + '</section>' +
    '<section class="panel"><h2>Neglected shelf</h2><p class="muted">Last worn 60 or more days ago.</p>' +
    shelfSuggestions(stats.neglected) +
    (stats.never.length ? '<details><summary>Never logged · ' + shelfCount(stats.never.flatMap(item => item.formats)) + '</summary>' +
      shelfSuggestions(stats.never) + '</details>' : '') + '</section>' +
    '<section class="panel"><h2>Skipped picks</h2>' +
    (skipped.length ? '<button type="button" class="button skip-history-action" data-clear-skips>Clear skip history</button>' : '') +
    (clearedSkips ? '<button type="button" class="button skip-history-action" data-undo-skips>Undo clear</button>' : '') +
    statsList(skipped.map(entry => {
      const formats = new Set(formatsByProfile.get(entry.fragranceId));
      if (entry.format) formats.add(formatLabel(entry));
      return [fragranceLabel(entry, formats.size ? formats : undefined),
        entry.count + (entry.count === 1 ? ' skip' : ' skips') + (entry.count >= 3 ? ' · Lower priority' : '')];
    }), 'Use Not this one to track skips.') + '</section></div>';
}

function render() {
  page = location.hash.slice(1);
  if (!['today', 'log', 'insights', 'collection'].includes(page)) page = 'today';
  updateBackupIndicator();
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (page === 'today') renderToday();
  if (page === 'collection') renderCollection();
  if (page === 'log') renderLog();
  if (page === 'insights') renderInsights();
}

document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.id === 'settings-button') settings();
  if (button.hasAttribute('data-location')) locationPicker();
  if (button.hasAttribute('data-current-location')) useCurrentLocation(button);
  if (button.hasAttribute('data-default-city')) setForecastCity(DEFAULT_CITY);
  if (button.hasAttribute('data-close')) modal.close();
  if (button.hasAttribute('data-shuffle')) renderPicks({ shuffle: true });
  if (button.hasAttribute('data-skip')) skipPick(button);
  if (button.hasAttribute('data-dismiss-intent')) {
    dismissedIntents.add(button.dataset.dismissIntent);
    resetPicks();
    renderPicks();
    (view.querySelector('[data-dismiss-intent]') ?? view.querySelector('#picks-title')).focus({ preventScroll: true });
  }
  if (button.hasAttribute('data-details')) fragranceDetails(button.dataset.details);
  if (button.hasAttribute('data-clear-filters')) {
    Object.keys(filters).forEach(key => { filters[key] = ''; });
    collectionSort = collectionSorts[0];
    renderCollection();
    view.querySelector('[data-filter="search"]').focus();
  }
  if (button.hasAttribute('data-collection-plan')) {
    draft = filters.search.trim().slice(0, 400);
    instruction = null;
    focusPlanSearch = true;
    dismissedIntents.clear();
    resetPicks();
    location.hash = 'today';
  }
  if (button.hasAttribute('data-retry-shelf')) loadShelf();
  if (button.hasAttribute('data-import')) importDialog();
  if (button.hasAttribute('data-restore')) importDialog(true);
  if (button.hasAttribute('data-export')) exportBackup(button);
  if (button.hasAttribute('data-search-wear')) searchWear();
  if (button.hasAttribute('data-new-wear')) startWear(button.dataset.newWear);
  if (button.hasAttribute('data-edit')) editWear(button.dataset.edit);
  if (button.hasAttribute('data-add-details')) {
    clearTimeout(toastTimer);
    document.querySelector('#toast').textContent = '';
    editWear(button.dataset.addDetails);
  }
  if (button.hasAttribute('data-undo-wear')) removeWear(button.dataset.undoWear, true);
  if (button.hasAttribute('data-delete')) confirmDelete(button.dataset.delete);
  if (button.hasAttribute('data-confirm-delete')) removeWear(button.dataset.confirmDelete);
  if (button.hasAttribute('data-wear')) logWear(button);
  if (button.hasAttribute('data-clear-skips')) clearSkipHistory(button);
  if (button.hasAttribute('data-undo-skips')) undoSkipHistory(button);
  if (button.hasAttribute('data-occasion')) {
    const occasion = button.dataset.occasion;
    if (!await persist(current => ({ ...current, settings: { ...current.settings, occasion, occasionIsExplicit: true } }))) return;
    instruction = null;
    draft = '';
    dismissedIntents.clear();
    const input = view.querySelector('input[name="instruction"]');
    if (input) input.value = '';
    resetPicks();
    renderPicks();
  }
});

document.addEventListener('submit', event => {
  const form = event.target;
  event.preventDefault();
  if (form.id === 'instruction-form') {
    instruction = draft = form.elements.instruction.value.trim();
    dismissedIntents.clear();
    resetPicks();
    renderPicks();
  }
  if (form.id === 'city-form') searchCities(form);
  if (form.id === 'import-form') importFile(form);
  if (form.id === 'wear-form') saveWear(form);
});

document.addEventListener('load', async event => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.parentElement?.matches('.scent-icon')) return;
  try {
    if (image.decode) await image.decode();
    if (image.naturalWidth) image.parentElement?.classList.add('has-photo');
  } catch {
    image.remove();
  }
}, true);
document.addEventListener('error', event => {
  if (event.target instanceof HTMLImageElement && event.target.parentElement?.matches('.scent-icon')) event.target.remove();
}, true);

document.addEventListener('input', event => {
  const field = event.target;
  if (field.name === 'instruction') draft = field.value;
  if (field.id === 'wear-search') renderWearSearch(field.value);
  if (field.name === 'sprays' && field.form?.id === 'wear-form') showSpraysError(field);
  if (field.dataset.filter) {
    filters[field.dataset.filter] = field.value;
    renderCollectionResults();
  }
});

document.addEventListener('change', event => {
  const field = event.target;
  if (!field.hasAttribute('data-collection-sort')) return;
  collectionSort = field.value;
  renderCollectionResults();
});

document.addEventListener('invalid', event => {
  const field = event.target;
  if (field.name !== 'sprays' || field.form?.id !== 'wear-form') return;
  event.preventDefault();
  if (showSpraysError(field)) field.focus();
}, true);

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
  const target = focusPlanSearch && page === 'today' ? view.querySelector('input[name="instruction"]') : view;
  focusPlanSearch = false;
  target.focus({ preventScroll: true });
});
window.addEventListener('storage', event => {
  if (event.storageArea !== localStorage || event.key !== STORAGE_KEY) return;
  const latest = loadState();
  if (latest.warning) return;
  const previousCity = state.settings.city;
  const city = latest.state.settings.city;
  const cityChanged = previousCity.label !== city.label || previousCity.latitude !== city.latitude ||
    previousCity.longitude !== city.longitude;
  state = latest.state;
  state.wears = backfillWearFormats(state.wears, owned(), bundled);
  if (cityChanged) {
    forecast = null;
    forecastStatus = 'Loading forecast…';
  }
  resetPicks();
  renderShelfState();
  if (cityChanged) refreshWeather();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && forecastDay !== today()) {
    resetPicks();
    render();
    refreshWeather();
  }
});

function renderShelfState() {
  render();
  const search = modalContent.querySelector('#wear-search');
  if (modal.open && search) renderWearSearch(search.value);
}

async function loadShelf() {
  bundledStatus = 'loading';
  renderShelfState();
  try {
    const shelfURL = new URL('./data/collection.json', document.baseURI);
    const release = /\/releases\/([0-9a-f]{16})\/app\.js$/.exec(new URL(import.meta.url).pathname);
    if (release) shelfURL.searchParams.set('v', release[1]);
    bundled = normalizeCollection(await fetchJSON(shelfURL, 'Could not load your shelf.'));
    bundledStatus = 'ready';
    state.wears = backfillWearFormats(state.wears, owned(), bundled);
  } catch {
    bundledStatus = 'failed';
  }
  renderShelfState();
}

loadShelf();
refreshWeather();
if (warning) toast(warning);
