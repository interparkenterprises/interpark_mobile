/*
|--------------------------------------------------------------------------
| Location utilities
|--------------------------------------------------------------------------
| Single source of truth for everything location-related: county list,
| Kenya bounds, coordinate validation, county matching and display labels.
| Used by AddProperty, GuestMode, LocationPickerModal and MapPlace.
|
| Keep KENYA_COUNTIES in sync with validators/property.validator.js on the
| server.
*/

export const KENYA_COUNTIES = [
  'Baringo', 'Bomet', 'Bungoma', 'Busia', 'Elgeyo-Marakwet', 'Embu', 'Garissa',
  'Homa Bay', 'Isiolo', 'Kajiado', 'Kakamega', 'Kericho', 'Kiambu', 'Kilifi',
  'Kirinyaga', 'Kisii', 'Kisumu', 'Kitui', 'Kwale', 'Laikipia', 'Lamu',
  'Machakos', 'Makueni', 'Mandera', 'Marsabit', 'Meru', 'Migori', 'Mombasa',
  "Murang'a", 'Nairobi', 'Nakuru', 'Nandi', 'Narok', 'Nyamira', 'Nyandarua',
  'Nyeri', 'Samburu', 'Siaya', 'Taita-Taveta', 'Tana River', 'Tharaka-Nithi',
  'Trans Nzoia', 'Turkana', 'Uasin Gishu', 'Vihiga', 'Wajir', 'West Pokot',
];

// Rough bounding box of Kenya. Listings outside it are refused.
export const KENYA_BOUNDS = { minLat: -4.9, maxLat: 5.2, minLng: 33.8, maxLng: 42.0 };

// Whole of Kenya, shown until a pin or county is available.
export const KENYA_CENTER = { lat: -0.0236, lng: 37.9062, zoom: 6 };

export const safeText = (value) => (value === null || value === undefined ? '' : String(value));

/** Accepts numbers or numeric strings; returns a finite number or null. */
export const toCoord = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'string' ? parseFloat(value) : Number(value);
  return Number.isFinite(n) ? n : null;
};

export const isValidCoords = (lat, lng) =>
  lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** Returns { latitude, longitude } for a listing, or null if it has no valid pin. */
export const getListingCoords = (item) => {
  const latitude = toCoord(item?.latitude);
  const longitude = toCoord(item?.longitude);
  return isValidCoords(latitude, longitude) ? { latitude, longitude } : null;
};

export const isInKenya = ({ latitude, longitude }) =>
  latitude >= KENYA_BOUNDS.minLat &&
  latitude <= KENYA_BOUNDS.maxLat &&
  longitude >= KENYA_BOUNDS.minLng &&
  longitude <= KENYA_BOUNDS.maxLng;

export const formatCoords = ({ latitude, longitude }) =>
  `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

const normName = (s) =>
  safeText(s)
    .toLowerCase()
    .replace(/\bcounty\b/g, '')
    .replace(/[^a-z]/g, '');

/** "Kiambu County" -> "Kiambu", "Nairobi City" -> "Nairobi". Returns '' if none match. */
export const matchCounty = (raw, counties = KENYA_COUNTIES) => {
  const n = normName(raw);
  if (!n) return '';
  return (
    counties.find((c) => normName(c) === n) ||
    counties.find((c) => n.startsWith(normName(c))) ||
    ''
  );
};

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * "Ruiru, Kiambu" + county "Kiambu" must not become "Ruiru, Kiambu, Kiambu".
 * Returns '' when either part is missing.
 */
export const buildLocation = (area, county) => {
  const cleanArea = safeText(area).trim().replace(/\s+/g, ' ');
  const cleanCounty = safeText(county).trim();
  if (!cleanArea || !cleanCounty) return cleanArea || cleanCounty;

  const withoutCounty = cleanArea
    .replace(new RegExp(`[,\\s]*${escapeRegExp(cleanCounty)}(\\s+county)?$`, 'i'), '')
    .replace(/[,\s]+$/, '');
  return withoutCounty ? `${withoutCounty}, ${cleanCounty}` : cleanCounty;
};

/**
 * Fits an address into a character limit by dropping the least specific parts
 * (the end) first, so "Gwa Kairo Road, Gwa Kairo, Ruiru" shortens to
 * "Gwa Kairo Road, Gwa Kairo" rather than being cut mid-word.
 */
export const fitAddress = (address, max) => {
  const parts = safeText(address).split(',').map((p) => p.trim()).filter(Boolean);
  while (parts.length > 1 && parts.join(', ').length > max) parts.pop();
  const joined = parts.join(', ');
  return joined.length > max ? joined.slice(0, max).trim() : joined;
};

/**
 * Display label for a listing. Prefers the structured fields, falls back to the
 * legacy free-text `location` string saved on older listings.
 */
export const getLocationLabel = (item) => {
  const structured = buildLocation(item?.neighbourhood, item?.county);
  return structured || safeText(item?.location).trim();
};

/** JSON that is safe to place inside an inline <script>. */
export const scriptSafe = (value) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');