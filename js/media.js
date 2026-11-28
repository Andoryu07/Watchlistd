// Creating and updating movie / show records.

import * as db from './db.js';
import { uid } from './utils.js';
import { getMovieDetails, getShowDetails } from './api.js';

const blankEpisode = (e) => ({
  number: e.number,
  title: e.title || '',
  airdate: e.airdate || '',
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
      return prev ? { ...prev, title: e.title || prev.title, airdate: e.airdate || prev.airdate } : blankEpisode(e);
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

/** Re-download details for a stored show and merge new episodes. */
export async function refreshShow(show) {
  const details = await getShowDetails(show.sourceId);
  const { seasons, ...meta } = details;
  Object.assign(show, meta);
  const added = mergeEpisodes(show, seasons);
  await db.put('shows', show);
  return added;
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
  const record = result.type === 'movie'
    ? newMovie(await getMovieDetails(result.sourceId))
    : newShow(await getShowDetails(result.sourceId));
  Object.assign(record, extra);
  return db.put(store, record);
}

/** Generate an empty episode list from counts like [10, 8, 12]. */
export function seasonsFromCounts(counts) {
  return counts.map((count, i) => ({
    number: i + 1,
    episodes: Array.from({ length: count }, (_, j) => ({ number: j + 1, title: '', airdate: '' })),
  }));
}

export const isWatched = (item) => Boolean(item.watched || item.rating !== null);
