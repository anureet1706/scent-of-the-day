import { normalizeCity } from './data.js';

async function fetchJSON(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw new Error('Open-Meteo is unavailable right now.');
  return response.json();
}

export async function findCities(query) {
  const [name, ...parts] = query.split(',').map(part => part.trim());
  if (name.length < 2) throw new Error('Enter at least two characters for a city.');
  const params = new URLSearchParams({ name, count: '20', language: 'en', format: 'json' });
  const { results = [] } = await fetchJSON('https://geocoding-api.open-meteo.com/v1/search?' + params);
  const qualifiers = parts.filter(Boolean).map(part => part.toLowerCase());
  return results.filter(place => qualifiers.every(part =>
    [place.admin1, place.country, place.country_code].some(value => value?.toLowerCase() === part)))
    .map(place => normalizeCity({
      label: [...new Set([place.name, place.admin1, place.country].filter(Boolean))].join(', '),
      latitude: place.latitude,
      longitude: place.longitude,
    })).filter(Boolean).slice(0, 8);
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
