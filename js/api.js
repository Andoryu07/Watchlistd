// Metadata lookup. Only used to search titles and fetch details/episode lists;
// once an item is added, everything is stored locally and works offline.
//
// - TMDB (themoviedb.org): movies + TV, needs a free personal API key.
// - TVmaze (tvmaze.com): TV only, no key needed. Used for TV when no TMDB key.

const TMDB_API = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p/';
const TVMAZE_API = 'https://api.tvmaze.com';
const KEY_STORAGE = 'tmdbKey';

export class MissingKeyError extends Error {
  constructor() {
    super('A TMDB API key is needed to search movies. Add one in Settings, or add the movie manually.');
    this.name = 'MissingKeyError';
  }
}

export function getTmdbKey() {
  try { return localStorage.getItem(KEY_STORAGE) || ''; } catch { return ''; }
}

export function setTmdbKey(key) {
  const k = (key || '').trim();
  if (k) localStorage.setItem(KEY_STORAGE, k);
  else localStorage.removeItem(KEY_STORAGE);
}

export const hasTmdb = () => Boolean(getTmdbKey());

async function getJSON(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error('Network error. Are you offline?');
  }
  if (!res.ok) {
    if (res.status === 401) throw new Error('TMDB rejected the API key. Check it in Settings.');
    if (res.status === 404) throw new Error('Not found.');
    throw new Error(`Request failed (${res.status}).`);
  }
  return res.json();
}

function tmdb(path, params = {}, key = getTmdbKey()) {
  if (!key) throw new MissingKeyError();
  const url = new URL(TMDB_API + path);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const headers = { Accept: 'application/json' };
  // v4 "read access tokens" are JWTs; v3 keys go in the query string.
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  else url.searchParams.set('api_key', key);
  return getJSON(url, { headers });
}

const tmdbImg = (path, size = 'w342') => (path ? TMDB_IMG + size + path : null);
const round1 = (n) => Math.round(n * 10) / 10;

/** Pick the best YouTube trailer from a TMDB `videos` block. */
function trailerOf(videos) {
  const yt = (videos?.results || []).filter((v) => v.site === 'YouTube');
  const pick = yt.find((v) => v.type === 'Trailer' && v.official) || yt.find((v) => v.type === 'Trailer') || yt.find((v) => v.type === 'Teaser');
  return pick ? pick.key : null;
}

/** Top-billed cast as [{ name, role, photo }]. */
const castOf = (list, roleOf) => (list || []).slice(0, 15).map((c) => ({
  name: c.name,
  role: roleOf(c) || '',
  photo: tmdbImg(c.profile_path, 'w185'),
}));

/** TMDB recommendations as compact search-result-like objects. */
const recsOf = (recs, type, limit = 12) => (recs?.results || []).slice(0, limit).map((r) => ({
  type,
  sourceId: `tmdb:${r.id}`,
  title: r.title || r.name,
  year: yearOf(r.release_date || r.first_air_date),
  poster: tmdbImg(r.poster_path),
  overview: r.overview || '',
  publicScore: r.vote_count > 0 ? round1(r.vote_average) : null,
}));

const LANG = typeof Intl !== 'undefined' && Intl.DisplayNames ? new Intl.DisplayNames(undefined, { type: 'language' }) : null;
const languageName = (code) => { try { return code && LANG ? LANG.of(code) : code || ''; } catch { return code || ''; } };
/** Public score from TMDB vote data; null when nobody has voted yet. */
const tmdbPublic = (avg, votes) => (votes > 0 && avg > 0 ? { value: round1(avg), votes, source: 'TMDB' } : null);
const yearOf = (date) => (date ? Number(String(date).slice(0, 4)) || null : null);
const stripHtml = (s) => (s ? s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() : '');

/** Check that a key works. Resolves true/false. */
export async function testTmdbKey(key) {
  try {
    await tmdb('/configuration', {}, key.trim());
    return true;
  } catch {
    return false;
  }
}

// ---------- Search ----------

export async function searchMovies(query) {
  const data = await tmdb('/search/movie', { query, include_adult: 'false' });
  return data.results.map((m) => ({
    type: 'movie',
    sourceId: `tmdb:${m.id}`,
    title: m.title,
    year: yearOf(m.release_date),
    poster: tmdbImg(m.poster_path),
    overview: m.overview || '',
  }));
}

export async function searchShows(query) {
  if (hasTmdb()) {
    const data = await tmdb('/search/tv', { query });
    return data.results.map((s) => ({
      type: 'show',
      sourceId: `tmdb:${s.id}`,
      title: s.name,
      year: yearOf(s.first_air_date),
      poster: tmdbImg(s.poster_path),
      overview: s.overview || '',
    }));
  }
  const data = await getJSON(`${TVMAZE_API}/search/shows?q=${encodeURIComponent(query)}`);
  return data.map(({ show }) => ({
    type: 'show',
    sourceId: `tvmaze:${show.id}`,
    title: show.name,
    year: yearOf(show.premiered),
    poster: show.image ? show.image.medium : null,
    overview: stripHtml(show.summary),
  }));
}

// ---------- Details ----------

export async function getMovieDetails(sourceId) {
  const id = sourceId.split(':')[1];
  const m = await tmdb(`/movie/${id}`, { append_to_response: 'credits,videos,recommendations' });
  const directors = (m.credits?.crew || []).filter((c) => c.job === 'Director').map((c) => c.name);
  return {
    sourceId,
    title: m.title,
    originalTitle: m.original_title !== m.title ? m.original_title : '',
    year: yearOf(m.release_date),
    releaseDate: m.release_date || '',
    poster: tmdbImg(m.poster_path),
    backdrop: tmdbImg(m.backdrop_path, 'w780'),
    overview: m.overview || '',
    runtime: m.runtime || null,
    genres: (m.genres || []).map((g) => g.name),
    directors,
    publicRating: tmdbPublic(m.vote_average, m.vote_count),
    tagline: m.tagline || '',
    language: languageName(m.original_language),
    countries: (m.production_countries || []).map((c) => c.name).slice(0, 3),
    budget: m.budget || null,
    revenue: m.revenue || null,
    cast: castOf(m.credits?.cast, (c) => c.character),
    trailer: trailerOf(m.videos),
    recommendations: recsOf(m.recommendations, 'movie'),
    detailsFetchedAt: new Date().toISOString(),
  };
}

/**
 * Show details including the full episode list:
 * seasons: [{ number, episodes: [{ number, title, airdate }] }]
 * Specials (season 0) are left out.
 */
export async function getShowDetails(sourceId) {
  const [source, id] = sourceId.split(':');
  return source === 'tmdb' ? tmdbShow(id, sourceId) : tvmazeShow(id, sourceId);
}

async function tmdbShow(id, sourceId) {
  const s = await tmdb(`/tv/${id}`, { append_to_response: 'aggregate_credits,videos,recommendations' });
  const numbers = (s.seasons || []).map((x) => x.season_number).filter((n) => n > 0);
  const seasons = [];
  // TMDB allows appending up to 20 sub-requests per call.
  for (let i = 0; i < numbers.length; i += 20) {
    const chunk = numbers.slice(i, i + 20);
    const data = await tmdb(`/tv/${id}`, { append_to_response: chunk.map((n) => `season/${n}`).join(',') });
    for (const n of chunk) {
      const season = data[`season/${n}`];
      if (!season) continue;
      seasons.push({
        number: n,
        episodes: (season.episodes || []).map((e) => ({
          number: e.episode_number,
          title: e.name || '',
          airdate: e.air_date || '',
          overview: e.overview || '',
          still: tmdbImg(e.still_path, 'w300'),
          runtime: e.runtime || null,
          public: e.vote_count > 0 && e.vote_average > 0 ? round1(e.vote_average) : null,
          publicVotes: e.vote_count || 0,
        })),
      });
    }
  }
  return {
    sourceId,
    title: s.name,
    year: yearOf(s.first_air_date),
    endYear: s.status === 'Ended' || s.status === 'Canceled' ? yearOf(s.last_air_date) : null,
    status: s.status || '',
    poster: tmdbImg(s.poster_path),
    backdrop: tmdbImg(s.backdrop_path, 'w780'),
    overview: s.overview || '',
    genres: (s.genres || []).map((g) => g.name),
    network: (s.networks || []).map((n) => n.name).join(', '),
    runtime: (s.episode_run_time || [])[0] || null,
    publicRating: tmdbPublic(s.vote_average, s.vote_count),
    tagline: s.tagline || '',
    language: languageName(s.original_language),
    createdBy: (s.created_by || []).map((c) => c.name),
    firstAired: s.first_air_date || '',
    lastAired: s.last_air_date || '',
    cast: castOf(s.aggregate_credits?.cast, (c) => (c.roles || []).map((r) => r.character).filter(Boolean)[0]),
    trailer: trailerOf(s.videos),
    recommendations: recsOf(s.recommendations, 'show'),
    detailsFetchedAt: new Date().toISOString(),
    seasons: seasons.filter((x) => x.episodes.length),
  };
}

async function tvmazeShow(id, sourceId) {
  const s = await getJSON(`${TVMAZE_API}/shows/${id}?embed[]=episodes&embed[]=cast`);
  const bySeason = new Map();
  for (const e of s._embedded?.episodes || []) {
    if (e.number === null || e.season < 1) continue; // specials
    if (!bySeason.has(e.season)) bySeason.set(e.season, []);
    bySeason.get(e.season).push({
      number: e.number,
      title: e.name || '',
      airdate: e.airdate || '',
      overview: stripHtml(e.summary),
      still: e.image ? e.image.medium : null,
      runtime: e.runtime || null,
      public: e.rating?.average ? round1(e.rating.average) : null,
      publicVotes: null,
    });
  }
  const seasons = [...bySeason.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([number, episodes]) => ({ number, episodes: episodes.sort((a, b) => a.number - b.number) }));
  return {
    sourceId,
    title: s.name,
    year: yearOf(s.premiered),
    endYear: s.status === 'Ended' ? yearOf(s.ended) : null,
    status: s.status || '',
    poster: s.image ? s.image.medium : null,
    backdrop: s.image ? s.image.original : null,
    overview: stripHtml(s.summary),
    genres: s.genres || [],
    network: (s.network || s.webChannel || {}).name || '',
    runtime: s.averageRuntime || s.runtime || null,
    publicRating: s.rating?.average ? { value: round1(s.rating.average), votes: null, source: 'TVmaze' } : null,
    language: s.language || '',
    firstAired: s.premiered || '',
    lastAired: s.ended || '',
    cast: (s._embedded?.cast || []).slice(0, 15).map((c) => ({
      name: c.person?.name || '',
      role: c.character?.name || '',
      photo: c.person?.image?.medium || null,
    })),
    trailer: null,
    recommendations: [],
    detailsFetchedAt: new Date().toISOString(),
    seasons,
  };
}

// ---------- Trending ----------

/** This week's trending movies or shows (TMDB, needs a key). */
export async function trending(type) {
  const data = await tmdb(`/trending/${type === 'movie' ? 'movie' : 'tv'}/week`);
  return recsOf(data, type === 'movie' ? 'movie' : 'show', 20);
}
