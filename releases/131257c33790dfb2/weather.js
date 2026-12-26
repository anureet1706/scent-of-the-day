import { normalizeCity } from './data.js';

export async function fetchJSON(url, unavailable = 'Open-Meteo is unavailable right now.') {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(unavailable);
    return await response.json();
  } finally {
    clearTimeout(deadline);
  }
}

export async function findCities(query) {
  const [name, ...parts] = query.split(',').map(part => part.trim());
  if (name.length < 2) throw new Error('Enter at least two characters for a city.');
  const params = new URLSearchParams({ name, count: '20', language: 'en', format: 'json' });
  const { results = [] } = await fetchJSON('https://geocoding-api.open-meteo.com/v1/search?' + params);
  const qualifiers = parts.filter(Boolean).map(part => part.toLowerCase());
  return results.filter(place => (!place.feature_code || place.feature_code.startsWith('PPL')) && qualifiers.every(part =>
    [place.admin1, place.country, place.country_code].some(value => value?.toLowerCase() === part)))
    .map(place => normalizeCity({
      label: [...new Set([place.name, place.admin1, place.country].filter(Boolean))].join(', '),
      latitude: place.latitude,
      longitude: place.longitude,
    })).filter(Boolean).slice(0, 8);
}

export async function reverseGeocodeCity({ latitude, longitude }) {
  const params = new URLSearchParams({ latitude, longitude, localityLanguage: 'en' });
  const place = await fetchJSON('https://api.bigdatacloud.net/data/reverse-geocode-client?' + params,
    'The city lookup service is unavailable right now.');
  const name = place.city?.trim() || place.locality?.trim();
  if (!name) throw new Error('No city or locality found.');
  const label = [...new Set([name, place.principalSubdivision?.trim()].filter(Boolean))].join(', ');
  const city = normalizeCity({
    label, latitude: Number(latitude.toFixed(3)), longitude: Number(longitude.toFixed(3)),
  });
  if (!city) throw new Error('Invalid device location.');
  return city;
}

function conditionLabel(code) {
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code <= 48) return 'Fog';
  if (code <= 57) return 'Drizzle';
  if (code <= 67 || (code >= 80 && code <= 82)) return 'Rain';
  if (code <= 86) return 'Snow';
  return 'Thunderstorms';
}

export async function getForecast(city) {
  const params = new URLSearchParams({
    latitude: city.latitude, longitude: city.longitude, timezone: 'auto', forecast_days: '1',
    daily: 'temperature_2m_max,temperature_2m_min,weather_code,wind_speed_10m_max',
  });
  const { daily } = await fetchJSON('https://api.open-meteo.com/v1/forecast?' + params);
  const high = daily?.temperature_2m_max?.[0];
  const low = daily?.temperature_2m_min?.[0];
  const code = daily?.weather_code?.[0];
  const wind = daily?.wind_speed_10m_max?.[0];
  if (![high, low, code, wind].every(Number.isFinite)) throw new Error('No forecast available.');
  return { high, low, wind, condition: conditionLabel(code) };
}
