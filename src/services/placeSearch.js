/**
 * Pakistan-restricted place search, used only by the map picker screen.
 *
 * Deliberately self-contained, same spirit as locationApi.js: this talks to
 * OpenStreetMap's Nominatim search API directly (no backend involved - the
 * rest of the app's fetch wrappers all prefix BASE_URL and attach this app's
 * own JWT, which is the wrong shape for a third-party geocoding call), so it
 * can be dropped in without changing any existing service.
 *
 * The "Pakistan only" rule is enforced here, not in the UI:
 *   1. every request already asks Nominatim to restrict itself to Pakistan
 *      (countrycodes=pk + a Pakistan viewbox/bounded=1)
 *   2. the response is filtered again against that same rule before it is
 *      handed back, so a provider quirk can never leak a non-Pakistani place
 *      into the app's state
 *
 * On failure this throws an Error carrying:
 *   error.kind === 'network' -> the server could not be reached / timed out
 *   (anything else)          -> a non-OK response from Nominatim
 */

const SEARCH_URL = 'https://nominatim.openstreetmap.org/search';

// Nominatim's usage policy asks for a descriptive User-Agent identifying the
// app, since requests go straight from the client rather than through a
// backend that could set this centrally.
const USER_AGENT = 'TodoListFYP-Mobile/1.0 (student FYP project)';

// A fixed request timeout, since no existing fetch wrapper in this app
// provides one and a slow/unreachable geocoding host should never hang the
// search UI forever.
const REQUEST_TIMEOUT_MS = 8000;

// Pakistan's bounding box (west, south, east, north), padded slightly so
// border towns are not clipped. Used both as the Nominatim viewbox and as
// the client-side double-check below - a geographic constant needed to
// implement "Pakistan only", not a hardcoded search result or place.
export const PAKISTAN_BOUNDS = {
  minLon: 60.5,
  minLat: 23.5,
  maxLon: 77.9,
  maxLat: 37.2,
};

/** True only for a real, finite coordinate that falls inside Pakistan. */
export const isWithinPakistan = (latitude, longitude) => {
  const lat = Number(latitude);
  const lon = Number(longitude);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return false;
  }

  return (
    lat >= PAKISTAN_BOUNDS.minLat &&
    lat <= PAKISTAN_BOUNDS.maxLat &&
    lon >= PAKISTAN_BOUNDS.minLon &&
    lon <= PAKISTAN_BOUNDS.maxLon
  );
};

// Small bounded cache so retyping or re-selecting the same text in one
// session does not hit the network again. There is no backend here to
// throttle requests centrally, so keeping repeat lookups local matters.
const CACHE_LIMIT = 20;
const cache = new Map();

const cacheGet = key => cache.get(key);

const cacheSet = (key, value) => {
  if (cache.size >= CACHE_LIMIT) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }

  cache.set(key, value);
};

/**
 * Search for a place name, restricted to Pakistan.
 *
 * @param {string} query - free text typed by the user (city, area, street,
 *   landmark - anything Nominatim's Pakistan data can match, no predefined
 *   list involved).
 * @param {{ signal?: AbortSignal }} [options] - an external signal lets the
 *   caller cancel this lookup early (e.g. the user kept typing).
 * @returns {Promise<Array<{ id: string, label: string, latitude: number,
 *   longitude: number, type: string }>>}
 */
export const searchPlaces = async (query, { signal } = {}) => {
  const trimmed = (query || '').trim();

  if (!trimmed) {
    return [];
  }

  const cacheKey = trimmed.toLowerCase();
  const cached = cacheGet(cacheKey);

  if (cached) {
    return cached;
  }

  // Built by hand rather than with URLSearchParams, which not every RN/JS
  // engine setup polyfills - plain string building keeps this file working
  // everywhere plain fetch does.
  const viewbox = [
    PAKISTAN_BOUNDS.minLon,
    PAKISTAN_BOUNDS.maxLat,
    PAKISTAN_BOUNDS.maxLon,
    PAKISTAN_BOUNDS.minLat,
  ].join(',');

  const queryParams = [
    `q=${encodeURIComponent(trimmed)}`,
    'format=jsonv2',
    'addressdetails=1',
    'limit=10',
    'countrycodes=pk',
    'bounded=1',
    `viewbox=${encodeURIComponent(viewbox)}`,
    'accept-language=en',
  ].join('&');

  // Chain the caller's signal (debounce supersede) with our own timeout, so
  // whichever fires first aborts the request.
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(
    () => timeoutController.abort(),
    REQUEST_TIMEOUT_MS
  );

  const onExternalAbort = () => timeoutController.abort();

  if (signal) {
    if (signal.aborted) {
      timeoutController.abort();
    } else {
      signal.addEventListener('abort', onExternalAbort);
    }
  }

  let response;

  try {
    response = await fetch(`${SEARCH_URL}?${queryParams}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      signal: timeoutController.signal,
    });
  } catch (networkFailure) {
    if (signal?.aborted) {
      // The caller cancelled this (a newer keystroke), not a real failure.
      const abortError = new Error('Search cancelled.');
      abortError.kind = 'aborted';
      throw abortError;
    }

    const error = new Error(
      'Could not reach the search service. Check your internet connection.'
    );
    error.kind = 'network';
    throw error;
  } finally {
    clearTimeout(timeoutId);

    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }

  if (!response.ok) {
    const error = new Error(`Search failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }

  let data;

  try {
    data = await response.json();
  } catch (parseFailure) {
    const error = new Error('Could not read the search results.');
    throw error;
  }

  if (!Array.isArray(data)) {
    return [];
  }

  const results = data
    .filter(item => {
      const countryCode = item?.address?.country_code;
      const lat = Number(item?.lat);
      const lon = Number(item?.lon);

      return (
        countryCode &&
        countryCode.toLowerCase() === 'pk' &&
        isWithinPakistan(lat, lon)
      );
    })
    .map(item => ({
      id: String(item.place_id ?? `${item.lat},${item.lon}`),
      label: item.display_name,
      latitude: Number(item.lat),
      longitude: Number(item.lon),
      type: item.type || item.class || 'place',
    }));

  cacheSet(cacheKey, results);

  return results;
};
