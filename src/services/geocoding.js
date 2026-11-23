import axios from 'axios';
import { GEOCODING_API_KEY as ENV_FILE_KEY } from '@env';

import { KENYA_COUNTIES, matchCounty, safeText } from '../utils/location';

/*
|--------------------------------------------------------------------------
| Geocoding service (OpenCage)
|--------------------------------------------------------------------------
| One place for every geocoding request: forward search, suggestions and
| reverse lookup. Results are cached for the session so reopening a listing
| or re-dragging a pin to the same spot does not spend another request.
|
| SECURITY NOTE: GEOCODING_API_KEY is bundled into the app. Restrict the key
| in the OpenCage dashboard and, before launch, move these calls behind your
| own backend (e.g. POST /geocode) so the key never ships in the client.
*/

// The key can come from either place, so one working setup is enough:
//   EXPO_PUBLIC_GEOCODING_API_KEY  inlined by Expo itself (no babel plugin needed), or
//   GEOCODING_API_KEY              read through react-native-dotenv's '@env'.
const GEOCODING_API_KEY = process.env.EXPO_PUBLIC_GEOCODING_API_KEY || ENV_FILE_KEY || '';

if (__DEV__ && !GEOCODING_API_KEY) {
  console.warn(
    'Geocoding: no API key found. Add EXPO_PUBLIC_GEOCODING_API_KEY=<key> (or GEOCODING_API_KEY) ' +
      'to .env in the project root, then restart with: npx expo start -c'
  );
}

const OPENCAGE_URL = 'https://api.opencagedata.com/geocode/v1/json';
const COUNTRY = 'ke';
const TIMEOUT_MS = 10000;
const CACHE_LIMIT = 200;

export const isGeocodingConfigured = () => !!GEOCODING_API_KEY;

export class GeocodeError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GeocodeError';
    this.code = code; // 'not_configured' | 'timeout' | 'rate_limited' | 'network' | 'failed'
  }
}

const cache = new Map();

const remember = (key, value) => {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, value);
  return value;
};

export const isCancelled = (err) =>
  axios.isCancel?.(err) || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED';

const request = async (params, signal) => {
  if (!GEOCODING_API_KEY) {
    throw new GeocodeError('not_configured', 'Map search is not configured.');
  }

  try {
    const response = await axios.get(OPENCAGE_URL, {
      params: { key: GEOCODING_API_KEY, no_annotations: 1, language: 'en', ...params },
      timeout: TIMEOUT_MS,
      signal,
    });
    return response.data?.results || [];
  } catch (err) {
    if (isCancelled(err)) throw err;
    if (err?.code === 'ECONNABORTED') {
      throw new GeocodeError('timeout', 'The map search timed out. Check your connection and try again.');
    }
    const status = err?.response?.status;
    if (status === 402 || status === 429) {
      throw new GeocodeError('rate_limited', 'Map search is busy right now. Please try again shortly.');
    }
    if (!err?.response) {
      throw new GeocodeError('network', 'No connection. Check your internet and try again.');
    }
    throw new GeocodeError('failed', 'Failed to look up this location. Please try again.');
  }
};

const sameText = (a, b) => safeText(a).trim().toLowerCase() === safeText(b).trim().toLowerCase();

const uniqueParts = (parts, county) => {
  const out = [];
  parts
    .map((p) => safeText(p).trim())
    .filter(Boolean)
    .forEach((p) => {
      if (county && (sameText(p, county) || sameText(p, `${county} County`))) return;
      if (!out.some((o) => sameText(o, p))) out.push(p);
    });
  return out;
};

/**
 * Full street-level address from OpenCage components, most specific first:
 * "Gwa Kairo Road, Gwa Kairo, Ruiru". The county, postcode and country are left out
 * because the county has its own field and buyers do not need the rest.
 */
const buildAddress = (c, county) => {
  const street = [c.house_number, c.road].map(safeText).filter(Boolean).join(' ');
  return uniqueParts(
    [
      c.building || c.amenity || c.shop || c.office,
      street,
      c.neighbourhood,
      c.suburb,
      c.quarter,
      c.city_district,
      c.hamlet,
      c.village,
      c.town,
      c.city,
    ],
    county
  ).join(', ');
};

// Fallback when no usable components came back: tidy the formatted string.
const cleanFormatted = (formatted, county) =>
  uniqueParts(
    safeText(formatted)
      .split(',')
      .filter((p) => !/^\s*\d+\s*$/.test(p) && !/^\s*kenya\s*$/i.test(p)),
    county
  ).join(', ');

const toPoint = (result) =>
  result?.geometry ? { latitude: result.geometry.lat, longitude: result.geometry.lng } : null;

/** First match for a free-text address. Tries Kenya first, then worldwide if allowed. */
export const geocodeForward = async (query, { signal, worldwideFallback = false } = {}) => {
  const q = safeText(query).trim();
  if (!q) return null;

  const key = `f:${q.toLowerCase()}:${worldwideFallback ? 'w' : 'k'}`;
  if (cache.has(key)) return cache.get(key);

  let point = toPoint((await request({ q, limit: 1, countrycode: COUNTRY }, signal))[0]);
  if (!point && worldwideFallback) {
    point = toPoint((await request({ q, limit: 1 }, signal))[0]);
  }
  return point ? remember(key, point) : null;
};

/** Up to five distinct places for the search dropdown. */
export const geocodeSuggest = async (query, { signal } = {}) => {
  const q = safeText(query).trim();
  if (!q) return [];

  const key = `s:${q.toLowerCase()}`;
  if (cache.has(key)) return cache.get(key);

  const results = await request({ q, limit: 5, countrycode: COUNTRY }, signal);

  const seen = new Set();
  const list = results
    .filter((r) => r?.geometry && r.formatted)
    .map((r) => ({
      id: `${r.geometry.lat},${r.geometry.lng}`,
      label: safeText(r.formatted),
      latitude: r.geometry.lat,
      longitude: r.geometry.lng,
    }))
    .filter((r) => {
      if (seen.has(r.label)) return false;
      seen.add(r.label);
      return true;
    });

  return remember(key, list);
};

/** Resolves coordinates to { county, neighbourhood, formatted }. */
export const geocodeReverse = async (
  latitude,
  longitude,
  { signal, counties = KENYA_COUNTIES } = {}
) => {
  // ~1 m precision is plenty and makes nearby drags share a cache entry.
  const key = `r:${latitude.toFixed(5)},${longitude.toFixed(5)}`;
  if (cache.has(key)) return cache.get(key);

  const result = (await request({ q: `${latitude},${longitude}`, limit: 1 }, signal))[0];
  if (!result) return null;

  const c = result.components || {};
  const county =
    matchCounty(c.county, counties) ||
    matchCounty(c.state, counties) ||
    matchCounty(c.state_district, counties) ||
    matchCounty(c.region, counties);

  const neighbourhood =
    c.suburb ||
    c.neighbourhood ||
    c.city_district ||
    c.quarter ||
    c.town ||
    c.village ||
    c.city ||
    c.hamlet ||
    c.road ||
    '';

  return remember(key, {
    county,
    neighbourhood: safeText(neighbourhood),
    address: buildAddress(c, county) || cleanFormatted(result.formatted, county),
    formatted: safeText(result.formatted),
  });
};