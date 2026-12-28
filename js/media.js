// Creating and updating movie / show records.

import * as db from './db.js';
import { uid } from './utils.js';
import { getMovieDetails, getShowDetails, MissingKeyError } from './api.js';
import * as catalog from './catalog.js';
import { withImdb, lookupEpisodes, forgetFiles, applyEpisodes, EPISODES_VERSION } from './imdb.js';
import { srcOf, positions, movedBetween } from './seasons.js';

/**
 * Full details from the database, or, when that can't be reached, the offline
 * catalog's copy (flagged `pendingSync`; the rest is fetched once online).
 */
async function fetchDetails(type, sourceId) {
  try {
    const { aligned, ...details } = await withImdb(type === 'movie' ? await getMovieDetails(sourceId) : await getShowDetails(sourceId));
    return details;
  } catch (err) {
    if (err.offline || !navigator.onLine) {
      const offline = await catalog.details(type, sourceId);
      if (offline) return offline;
    }
    throw err;
  }
}

// Episode fields that come from the metadata source (refreshed on update).
const EPISODE_META = ['overview', 'still', 'runtime', 'public', 'publicVotes', 'imdb', 'imdbVotes', 'imdbId'];
const metaOf = (e) => Object.fromEntries(EPISODE_META.map((k) => [k, e[k] ?? null]));

const blankEpisode = (e) => ({
  number: e.number,
  title: e.title || '',
  airdate: e.airdate || '',
  ...(e.src ? { src: e.src } : {}), // its number in the database, when IMDb's split is used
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
 * user's ratings and watched state. Episodes are matched by their place in
 * the database, as their season can differ (see seasons.js). Without
 * `aligned` (IMDb couldn't be asked) known episodes stay in their season.
 * Returns the number of new episodes.
 */
export function mergeEpisodes(show, freshSeasons, { aligned = true } = {}) {
  const isTracked = (e) => e.rating !== null || e.watched || Boolean(e.note);
  const old = new Map();
  for (const s of show.seasons) {
    for (const e of s.episodes) {
      const key = srcOf(s, e).join('x');
      if (!old.has(key) || (isTracked(e) && !isTracked(old.get(key).e))) old.set(key, { e, season: s.number });
    }
  }
  const split = !aligned && show.seasons.some((s) => s.episodes.some((e) => e.src));
  let added = 0;
  const bySeason = new Map();
  const place = (n, e) => { if (!bySeason.has(n)) bySeason.set(n, []); bySeason.get(n).push(e); };
  for (const s of freshSeasons) {
    for (const e of s.episodes) {
      const key = srcOf(s, e).join('x');
      const prev = old.get(key);
      old.delete(key);
      if (!prev) {
        added++;
        const last = split ? show.seasons.at(-1) : null;
        const n = last ? Math.max(...last.episodes.map((x) => x.number), ...(bySeason.get(last.number) || []).map((x) => x.number)) + 1 : e.number;
        place(last ? last.number : s.number, blankEpisode(last ? { ...e, number: n, src: [s.number, e.number] } : e));
        continue;
      }
      // Updated in place: an open episode sheet holds on to this very object,
      // and a rating entered there must not end up on a discarded copy.
      const kept = prev.e;
      if (!split) {
        kept.number = e.number;
        if (e.src) kept.src = e.src;
        else delete kept.src;
      }
      const { imdb = null, imdbVotes = null, imdbId = null } = kept;
      Object.assign(kept, { title: e.title || kept.title, airdate: e.airdate || kept.airdate }, metaOf(e));
      // An IMDb lookup that failed this time leaves the stored ratings alone.
      if (e.imdb === undefined) Object.assign(kept, { imdb, imdbVotes, imdbId });
      place(split ? prev.season : s.number, kept);
    }
  }
  // Keep episodes that disappeared upstream if the user already tracked them.
  for (const { e, season } of old.values()) if (isTracked(e)) place(season, e);
  show.seasons = [...bySeason.entries()].sort((a, b) => a[0] - b[0])
    .map(([number, episodes]) => ({ number, episodes: episodes.sort((a, b) => a.number - b.number) }));
  return added;
}

/**
 * Run `change` (which may regroup a show's seasons), then move what refers to
 * episodes by number along: picked / muted notifications and diary entries
 * logged for a season.
 */
export async function carryOver(show, change) {
  const before = positions(show.seasons);
  const result = await change();
  const moved = movedBetween(before, positions(show.seasons));
  if (!moved.size) return result;
  if (show.notify) {
    for (const k of ['picked', 'muted']) if (show.notify[k]) show.notify[k] = show.notify[k].map((x) => moved.get(x) || x);
  }
  // An old season's entries go to the season its first episode is in now.
  const seasonOf = new Map();
  for (const at of before.values()) {
    const [s, e] = at.split('x').map(Number);
    if (!seasonOf.has(s) || e < seasonOf.get(s).e) seasonOf.set(s, { e, to: Number((moved.get(at) || at).split('x')[0]) });
  }
  if (show.plan?.season) show.plan.season = seasonOf.get(show.plan.season)?.to || show.plan.season;
  for (const entry of await db.getByIndex('diary', 'mediaId', show.id)) {
    const to = seasonOf.get(entry.season)?.to;
    if (entry.season && to && to !== entry.season) await db.put('diary', { ...entry, season: to });
  }
  return result;
}

/** Switch a show between IMDb's season split and its database's own. */
export async function setSeasonSplit(show, own) {
  const data = await lookupEpisodes(show.imdbId);
  if (own) show.seasonSplit = 'source';
  else delete show.seasonSplit;
  await carryOver(show, () => applyEpisodes(show, data));
  await db.put('shows', show);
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

/**
 * Downloading details takes a while, and the title may have been edited
 * elsewhere (another page, sync) in the meantime: pick those edits up, so
 * saving the fresh details doesn't undo them. False when it was deleted.
 */
async function catchUp(store, item) {
  const stored = await db.get(store, item.id);
  if (!stored && !item.preview) return false;
  if (stored && (stored.updatedAt || '') > (item.updatedAt || '')) {
    for (const k of Object.keys(item)) if (!(k in stored)) delete item[k];
    Object.assign(item, stored);
  }
  return true;
}

export async function refreshShow(show) {
  const { seasons, aligned, ...meta } = await withImdb(await getShowDetails(show.sourceId), { seasonSplit: show.seasonSplit });
  if (!(await catchUp('shows', show))) return 0;
  applyMeta(show, meta);
  delete show.pendingSync;
  const added = await carryOver(show, () => mergeEpisodes(show, seasons, { aligned: Boolean(aligned) }));
  await db.putRaw('shows', show);
  return added;
}

/** Re-download details (public rating, runtime, ...) for a stored movie. */
export async function refreshMovie(movie) {
  const meta = await withImdb(await getMovieDetails(movie.sourceId));
  if (!(await catchUp('movies', movie))) return;
  // An IMDb-only movie that TMDB has by now moves over, unless you have that one too.
  if (meta.sourceId !== movie.sourceId && await db.findBySource('movies', meta.sourceId)) meta.sourceId = movie.sourceId;
  applyMeta(movie, meta);
  delete movie.pendingSync;
  await db.putRaw('movies', movie);
}

const HOUR = 3600e3;
const STALE_MS = 12 * HOUR; // a title you open...
const STALE_ACTIVE_MS = HOUR; // ...or a new or running one: TMDB and TVmaze count votes live
const ACTIVE_MS = 20 * HOUR; // in the background: new and running titles about daily...
const SETTLED_MS = 14 * 24 * HOUR; // ...the rest every two weeks, their scores hardly move
const RECENT_DAYS = 120;

/** New releases, upcoming titles and running shows: their scores still change daily. */
export function isActive(item) {
  const since = new Date(Date.now() - RECENT_DAYS * 24 * HOUR).toISOString().slice(0, 10);
  if (item.type === 'movie') return item.releaseDate ? item.releaseDate >= since : !item.year || item.year >= new Date().getFullYear();
  return !/^(ended|canceled|cancelled)$/i.test(item.status || '') || (item.lastAired || '') >= since;
}

const age = (iso) => (iso ? Date.now() - Date.parse(iso) : Infinity);

let refreshing = null;
/**
 * Keep the TMDB / TVmaze details and scores of the whole library fresh, a
 * batch at a time, those waiting longest first. Resolves the number updated.
 */
export function refreshLibrary({ limit = 60, pause = 500 } = {}) {
  if (refreshing) return refreshing;
  if (!navigator.onLine) return Promise.resolve(0);
  refreshing = (async () => {
    const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
    const due = [...movies, ...shows]
      .filter((x) => x.sourceId && !x.manual && age(x.detailsFetchedAt) > (isActive(x) ? ACTIVE_MS : SETTLED_MS))
      .sort((a, b) => (a.detailsFetchedAt || '').localeCompare(b.detailsFetchedAt || ''));
    let updated = 0;
    let noKey = false;
    for (const item of due) {
      if (updated >= limit || !navigator.onLine) break;
      if (noKey && item.sourceId.startsWith('tmdb:')) continue;
      try {
        if (item.type === 'movie') await refreshMovie(item);
        else await refreshShow(item);
        updated++;
      } catch (err) {
        if (err instanceof MissingKeyError) noKey = true;
        else if (err.offline || err.status === 429 || err.status === 401) break; // try again next time
        continue; // this one can't be found right now, carry on
      }
      await new Promise((r) => setTimeout(r, pause)); // the databases limit requests per second
    }
    return updated;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

/** True when an item from a database hasn't had its details refreshed lately. */
export function isStale(item) {
  if (!item.sourceId) return false;
  if (item.pendingSync) return true; // added offline from the catalog
  if (item.imdbId === undefined && !item.manual) return true; // saved before IMDb ratings
  if (item.imdbId && !item.imdbCheckedAt) return true; // IMDb rating never looked up
  if (item.type === 'show' && item.imdbId && item.seasons?.length && item.epsVersion !== EPISODES_VERSION) return true; // before IMDb's seasons and episode ids
  if (item.cast === undefined) return true; // added before cast & recommendations existed
  if (item.cast?.length && item.cast[0].pid === undefined) return true; // cast saved before person links
  return !item.detailsFetchedAt || age(item.detailsFetchedAt) > (isActive(item) ? STALE_ACTIVE_MS : STALE_MS);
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

/** Asked for by hand: everything anew, IMDb's files too. Resolves the number of new episodes. */
export async function updateNow(item) {
  forgetFiles();
  if (item.type === 'show') return refreshShow(item);
  await refreshMovie(item);
  return 0;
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
  if (details.sourceId !== ref) { // an IMDb movie TMDB turned out to have
    const same = await db.findBySource(store, details.sourceId);
    if (same) { previews.set(ref, same); return same; }
  }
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
  if (details.sourceId !== result.sourceId) {
    const same = await db.findBySource(store, details.sourceId);
    if (same) return Object.keys(extra).length ? db.put(store, Object.assign(same, extra)) : same;
  }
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
