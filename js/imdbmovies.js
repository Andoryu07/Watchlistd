// Movies TMDB doesn't have. A daily job indexes the movies in IMDb's official
// datasets that aren't linked to TMDB (scripts/imdb-movies.mjs); searching
// downloads one small file of that index. IMDb's datasets have no posters or
// plots, only the title, year, runtime, genres, directors and rating. Movies still in the
// making are listed too, often without a year.

import { plain, indexWords, bucketOf, pad3 } from './imdbindex.js';

const BASE = 'https://raw.githubusercontent.com/Andoryu07/Watchlistd/imdb-ratings/';
const cache = new Map();

function load(path) {
  if (!cache.has(path)) {
    const p = fetch(`${BASE}${path}`).then((r) => { if (!r.ok) throw new Error(`IMDb index unavailable (${r.status})`); return r.json(); });
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return cache.get(path);
}

export const idOf = (n) => `tt${String(n).padStart(7, '0')}`;

/** The IMDb id in a pasted link or "tt0816692", else null. */
export const imdbIdIn = (text) => /\btt\d{6,9}\b/.exec(text || '')?.[0] || null;

/**
 * Movies matching a query, best first, as search results: up to `limit`, and
 * half as many still in the making (no votes yet), which would never make it otherwise.
 */
export async function searchImdbMovies(query, limit = 8) {
  const words = plain(query).split(' ').filter(Boolean);
  const usable = indexWords(query).filter((w) => w.length >= 3 || w !== words.at(-1) || words.length === 1);
  if (!usable.length || plain(query).length < 2) return [];
  const longest = usable.reduce((a, b) => (b.length > a.length ? b : a));
  const rows = await load(`m/${pad3(bucketOf(longest))}.json`);
  const q = words.join(' ');
  const hits = [];
  for (const [n, title, year, votes, original] of rows) {
    const names = [title, original].filter(Boolean).map(plain);
    const all = names.join(' ').split(' ');
    if (!words.every((w) => all.some((x) => x.startsWith(w)))) continue;
    const rank = names.includes(q) ? 2 : names.some((x) => x.startsWith(q)) ? 1 : 0;
    hits.push({ rank, votes, n, r: { type: 'movie', sourceId: `imdb:${idOf(n)}`, title, year, poster: null, overview: [original ? `Original title: ${original}` : '', year ? '' : 'No release date on IMDb yet'].filter(Boolean).join(' · '), publicScore: null } });
  }
  // Without votes: the ones added to IMDb last are likelier to be made
  hits.sort((a, b) => b.rank - a.rank || b.votes - a.votes || b.n - a.n);
  return [...hits.filter((h) => h.votes).slice(0, limit), ...hits.filter((h) => !h.votes).slice(0, Math.ceil(limit / 2))].map((h) => h.r);
}

/**
 * Drop the ones already among `results`: same title and about the same year,
 * or one of the two has no year yet and the other isn't out before this year.
 */
export function notAmong(results, movies) {
  const now = new Date().getFullYear();
  const same = (a, b) => (a && b ? Math.abs(a - b) <= 1 : (a || b || now) >= now);
  return movies.filter((m) => !results.some((r) => plain(r.title) === plain(m.title) && same(r.year, m.year)));
}

/** Details of one indexed movie in the app's own shape, or null. */
export async function imdbMovieDetails(imdbId) {
  const n = Number(imdbId.slice(2));
  const row = (await load(`mi/${pad3(n % 1000)}.json`))[n];
  if (!row) return null;
  const [title, year, minutes, genres, directors, original] = row;
  return {
    sourceId: `imdb:${imdbId}`,
    imdbId,
    title,
    originalTitle: original || '',
    year,
    releaseDate: '',
    poster: null,
    backdrop: null,
    overview: '',
    runtime: minutes,
    genres: genres ? genres.split(',').map((g) => (g === 'Sci-Fi' ? 'Science Fiction' : g)) : [],
    directors: directors ? directors.split(', ') : [],
    publicRating: null,
    cast: [],
    recommendations: [],
    detailsFetchedAt: new Date().toISOString(),
  };
}
