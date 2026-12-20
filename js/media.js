// Creating and updating movie / show records.

import * as db from './db.js';
import { uid } from './utils.js';
import { getMovieDetails, getShowDetails, MissingKeyError } from './api.js';
import * as catalog from './catalog.js';
import { withImdb } from './imdb.js';

/**
 * Full details from the database, or, when that can't be reached, the offline
 * catalog's copy (flagged `pendingSync`; the rest is fetched once online).
 */
async function fetchDetails(type, sourceId) {
  try {
    return await withImdb(type === 'movie' ? await getMovieDetails(sourceId) : await getShowDetails(sourceId));
  } catch (err) {
    if (err.offline || !navigator.onLine) {
      const offline = await catalog.details(type, sourceId);
      if (offline) return offline;
    }
    throw err;
  }
}

// Episode fields that come from the metadata source (refreshed on update).
const EPISODE_META = ['overview', 'still', 'runtime', 'public', 'publicVotes', 'imdb', 'imdbVotes'];
const metaOf = (e) => Object.fromEntries(EPISODE_META.map((k) => [k, e[k] ?? null]));

const blankEpisode = (e) => ({
  number: e.number,
  title: e.title || '',
  airdate: e.airdate || '',
  ...metaOf(e),
  rating: null,
  watched: false,
  watchedAt: null,
});

export function newMovie(details = {}) {
  return {
    id: uid(),
    type: 'movie',
    sourceId: null,
    title: 'Untitled',
    year: null,
    poster: null,
    backdrop: null,
    overview: '',
    runtime: null,
    genres: [],
    directors: [],
    ...details,
    rating: null,
    review: '',
    favorite: false,
    watchlist: false,
    watched: false,
  };
}

export function newShow(details = {}) {
  return {
    id: uid(),
    type: 'show',
    sourceId: null,
    title: 'Untitled',
    year: null,
    endYear: null,
    status: '',
    poster: null,
    backdrop: null,
    overview: '',
    genres: [],
    network: '',
    ...details,
    seasons: (details.seasons || []).map((s) => ({ number: s.number, episodes: s.episodes.map(blankEpisode) })),
    rating: null,
    review: '',
    favorite: false,
    watchlist: false,
    watched: false,
  };
}

/**
 * Merge a freshly fetched episode list into a stored show, keeping the
 * user's ratings and watched state. Returns the number of new episodes.
 */
export function mergeEpisodes(show, freshSeasons) {
  const old = new Map();
  for (const s of show.seasons) for (const e of s.episodes) old.set(`${s.number}x${e.number}`, e);
  let added = 0;
  const seasons = freshSeasons.map((s) => ({
    number: s.number,
    episodes: s.episodes.map((e) => {
      const prev = old.get(`${s.number}x${e.number}`);
      old.delete(`${s.number}x${e.number}`);
      if (!prev) added++;
      return prev
        ? {
          ...prev, title: e.title || prev.title, airdate: e.airdate || prev.airdate, ...metaOf(e),
          // An IMDb lookup that failed this time leaves the stored ratings alone.
          ...(e.imdb === undefined ? { imdb: prev.imdb ?? null, imdbVotes: prev.imdbVotes ?? null } : {}),
        }
        : blankEpisode(e);
    }),
  }));
  // Keep episodes that disappeared upstream if the user already tracked them.
  for (const [key, e] of old) {
    if (e.rating === null && !e.watched) continue;
    const num = Number(key.split('x')[0]);
    let season = seasons.find((s) => s.number === num);
    if (!season) seasons.push((season = { number: num, episodes: [] }));
    season.episodes.push(e);
  }
  seasons.sort((a, b) => a.number - b.number);
  seasons.forEach((s) => s.episodes.sort((a, b) => a.number - b.number));
  show.seasons = seasons;
  return added;
}

/**
 * Re-download details for a stored show and merge new episodes.
 * Saved without bumping `updatedAt`: fresh metadata isn't a user edit.
 */
/** Copy fresh metadata onto an item, skipping fields the user edited by hand. */
function applyMeta(item, meta) {
  const locked = new Set(item.locked || []);
  locked.delete('title'); // titles always follow the database
  for (const [k, v] of Object.entries(meta)) if (!locked.has(k)) item[k] = v;
}

export async function refreshShow(show) {
  const details = await withImdb(await getShowDetails(show.sourceId));
  const { seasons, ...meta } = details;
  applyMeta(show, meta);
  delete show.pendingSync;
  const added = mergeEpisodes(show, seasons);
  await db.putRaw('shows', show);
  return added;
}

/** Re-download details (public rating, runtime, ...) for a stored movie. */
export async function refreshMovie(movie) {
  applyMeta(movie, await withImdb(await getMovieDetails(movie.sourceId)));
  delete movie.pendingSync;
  await db.putRaw('movies', movie);
}

const STALE_MS = 3 * 24 * 60 * 60 * 1000;

/** True when an item from a database hasn't had its details refreshed lately. */
export function isStale(item) {
  if (!item.sourceId) return false;
  if (item.pendingSync) return true; // added offline from the catalog
  if (item.imdbId === undefined && !item.manual) return true; // saved before IMDb ratings
  if (item.imdbId && !item.imdbCheckedAt) return true; // IMDb rating never looked up
  if (item.type === 'show' && item.imdbId && item.seasons?.[0]?.episodes?.[0] && item.seasons[0].episodes[0].imdb === undefined) return true; // before IMDb episode ratings
  if (item.cast === undefined) return true; // added before cast & recommendations existed
  if (item.cast?.length && item.cast[0].pid === undefined) return true; // cast saved before person links
  return !item.detailsFetchedAt || Date.now() - new Date(item.detailsFetchedAt).getTime() > STALE_MS;
}

/**
 * Quietly refresh an item's details if they are stale and we're online.
 * Resolves true when the item was updated. Never throws.
 */
export async function refreshIfStale(item) {
  if (!isStale(item) || !navigator.onLine || item.preview) return false;
  try {
    if (item.type === 'movie') await refreshMovie(item);
    else await refreshShow(item);
    return true;
  } catch (err) {
    if (!(err instanceof MissingKeyError)) console.warn('Background refresh failed', err);
    return false;
  }
}

// ---------- Previews ----------

const previews = new Map();

/**
 * Load a title for its detail page. `ref` is a library id, or a database id
 * like "tmdb:603" for titles you haven't saved: those open as an unsaved
 * preview (`preview: true`) and only join the library once you rate, log,
 * favorite or watchlist them (any db.put saves them).
 */
export async function loadTitle(type, ref) {
  const store = type === 'movie' ? 'movies' : 'shows';
  if (!ref.includes(':')) return db.get(store, ref);
  const own = await db.findBySource(store, ref);
  if (own) return own;
  if (hasPreview(ref)) return previews.get(ref);
  const details = await fetchDetails(type, ref);
  const record = type === 'movie' ? newMovie(details) : newShow(details);
  record.preview = true;
  previews.set(ref, record);
  return record;
}

/** Link to a title's page: the library copy if there is one, else a preview. */
// Offline previews (from the catalog) are replaced by the full version once online.
export const hasPreview = (ref) => previews.has(ref) && !(previews.get(ref).pendingSync && navigator.onLine);

export function titleHref(result, own) {
  return `#/${result.type}/${own ? own.id : result.sourceId}`;
}

/** Is this item really part of the library (vs. an opened-but-untouched record)? */
export function inLibrary(x) {
  return Boolean(
    x.watched || x.rating !== null || x.favorite || x.watchlist || (x.review || '').trim()
    || (x.seasons || []).some((s) => s.episodes.some((e) => e.watched || e.rating !== null)),
  );
}

/**
 * Add a search result to the library (or return the existing copy).
 * `extra` lets callers set flags such as { watchlist: true }.
 */
export async function addFromSearch(result, extra = {}) {
  const store = result.type === 'movie' ? 'movies' : 'shows';
  const existing = await db.findBySource(store, result.sourceId);
  if (existing) {
    if (Object.keys(extra).length) {
      Object.assign(existing, extra);
      await db.put(store, existing);
    }
    return existing;
  }
  const details = await fetchDetails(result.type, result.sourceId);
  const record = result.type === 'movie' ? newMovie(details) : newShow(details);
  Object.assign(record, extra);
  return db.put(store, record);
}

/**
 * Fetch the full details of titles added while offline. Runs at start-up and
 * whenever the connection comes back. Resolves the number of titles updated.
 */
let syncing = null;
export function syncPending() {
  if (syncing || !navigator.onLine) return syncing || Promise.resolve(0);
  syncing = (async () => {
    const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
    let updated = 0;
    for (const item of [...movies, ...shows].filter((x) => x.pendingSync && x.sourceId)) {
      try {
        if (item.type === 'movie') await refreshMovie(item);
        else await refreshShow(item);
        updated++;
      } catch (err) {
        if (err instanceof MissingKeyError || err.offline) break;
        console.warn('Sync failed for', item.title, err);
      }
    }
    if (updated) window.dispatchEvent(new CustomEvent('library-synced', { detail: { updated } }));
    return updated;
  })().finally(() => { syncing = null; });
  return syncing;
}

/** Generate an empty episode list from counts like [10, 8, 12]. */
export function seasonsFromCounts(counts) {
  return counts.map((count, i) => ({
    number: i + 1,
    episodes: Array.from({ length: count }, (_, j) => ({ number: j + 1, title: '', airdate: '' })),
  }));
}

export const isWatched = (item) => Boolean(item.watched || item.rating !== null);
