// Metadata lookup. Only used to search titles and fetch details/episode lists;
// once an item is added, everything is stored locally and works offline.
//
// - TMDB (themoviedb.org): movies + TV, needs a free personal API key.
// - TVmaze (tvmaze.com): TV only, no key needed. Used for TV when no TMDB key.

import { imdbMovieDetails } from './imdbmovies.js';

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
    const err = new Error('Network error. Are you offline?');
    err.offline = true;
    throw err;
  }
  if (!res.ok) {
    const err = new Error(res.status === 401 ? 'TMDB rejected the API key. Check it in Settings.'
      : res.status === 404 ? 'Not found.' : `Request failed (${res.status}).`);
    err.status = res.status;
    throw err;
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

/** Top-billed cast as [{ pid, name, role, photo }]; pid links to the person page. */
const castOf = (list, roleOf) => (list || []).slice(0, 15).map((c) => ({
  pid: `tmdb:${c.id}`,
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
  date: r.release_date || r.first_air_date || '',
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
    date: m.release_date || '',
    poster: tmdbImg(m.poster_path),
    overview: m.overview || '',
    publicScore: m.vote_count > 0 ? round1(m.vote_average) : null,
    raw: m,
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
      publicScore: s.vote_count > 0 ? round1(s.vote_average) : null,
      raw: s,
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
    publicScore: show.rating?.average ? round1(show.rating.average) : null,
  }));
}

// ---------- Details ----------

/** What TMDB has for an IMDb id: { type, sourceId, ... } as a search result, or null. */
export async function findByImdb(imdbId) {
  const d = await tmdb(`/find/${imdbId}`, { external_source: 'imdb_id' });
  const m = d.movie_results?.[0];
  const s = d.tv_results?.[0];
  if (m) return { ...listItemOf('movie')(m), overview: m.overview || '' };
  return s ? { ...listItemOf('show')(s), overview: s.overview || '' } : null;
}

export async function getMovieDetails(sourceId) {
  const [source, id] = sourceId.split(':');
  if (source === 'imdb') {
    // From the IMDb index, unless TMDB has it after all (poster, cast, plot).
    const hit = hasTmdb() ? await findByImdb(id).catch(() => null) : null;
    if (hit?.type === 'movie') return getMovieDetails(hit.sourceId);
    const details = await imdbMovieDetails(id);
    if (!details) throw new Error('This movie is no longer in the IMDb index.');
    return details;
  }
  const m = await tmdb(`/movie/${id}`, { append_to_response: 'credits,videos,recommendations' });
  const directorList = (m.credits?.crew || []).filter((c) => c.job === 'Director');
  const directors = directorList.map((c) => c.name);
  return {
    sourceId,
    imdbId: m.imdb_id || null,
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
    crewRefs: directorList.map((c) => ({ pid: `tmdb:${c.id}`, name: c.name, job: 'Director' })),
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
  const s = await tmdb(`/tv/${id}`, { append_to_response: 'aggregate_credits,videos,recommendations,external_ids' });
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
    imdbId: s.external_ids?.imdb_id || null,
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
    crewRefs: (s.created_by || []).map((c) => ({ pid: `tmdb:${c.id}`, name: c.name, job: 'Creator' })),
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
    imdbId: s.externals?.imdb || null,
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
      pid: c.person?.id ? `tvmaze:${c.person.id}` : null,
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

/** Just the IMDb id of a title ("tt0816692"), or null. Cheap: used to fill in older library items. */
export async function getImdbId(type, sourceId) {
  const [src, id] = sourceId.split(':');
  if (src === 'imdb') return id;
  if (src === 'tvmaze') return (await getJSON(`${TVMAZE_API}/shows/${id}`)).externals?.imdb || null;
  return (await tmdb(`/${type === 'movie' ? 'movie' : 'tv'}/${id}/external_ids`)).imdb_id || null;
}

/**
 * For the cinema planner: { title, date, collection } — the Czech title, the
 * day it comes to Czech cinemas ('' if not announced) and the series it
 * belongs to ({ id, name } or null).
 */
export async function getCinemaInfo(sourceId) {
  const m = await tmdb(`/movie/${sourceId.split(':')[1]}`, { language: 'cs-CZ', append_to_response: 'release_dates' });
  const czech = (m.release_dates?.results || []).find((r) => r.iso_3166_1 === 'CZ')?.release_dates || [];
  const on = (type) => czech.filter((r) => r.type === type).map((r) => r.release_date.slice(0, 10)).sort()[0];
  return {
    title: m.title || '',
    date: on(3) || on(2) || '', // 3 = in cinemas, 2 = in a few cinemas
    collection: m.belongs_to_collection ? { id: m.belongs_to_collection.id, name: m.belongs_to_collection.name } : null,
  };
}

/** Movies coming to Czech cinemas soon, or there now. */
export async function upcomingMovies() {
  const pages = await Promise.all([1, 2].map((page) => tmdb('/movie/upcoming', { region: 'CZ', page })));
  const seen = new Set();
  return pages.flatMap((p) => p.results || []).filter((m) => !seen.has(m.id) && seen.add(m.id)).map(listItemOf('movie'));
}

// ---------- Trending ----------

/** This week's trending movies or shows (TMDB, needs a key). */
export async function trending(type) {
  const data = await tmdb(`/trending/${type === 'movie' ? 'movie' : 'tv'}/week`);
  return recsOf(data, type === 'movie' ? 'movie' : 'show', 20);
}

// ---------- People ----------

const SELF = /^(self|himself|herself|themselves|themself)\b/i;
const TALK_NEWS = [10767, 10763]; // TMDB TV genres: Talk, News

/**
 * A person with their full filmography.
 * credits: [{ key, type, sourceId, title, year, date, poster, dept, role,
 *             episodes, episodeList, creditId, publicScore, popularity, self }]
 */
export async function getPerson(pid) {
  const [source, id] = pid.split(':');
  if (source === 'tmdb') return tmdbPerson(id, pid);
  // TVmaze only knows TV. With a TMDB key, look the person up there by name
  // so their movies show up too; fall back to TVmaze if that fails.
  if (hasTmdb()) {
    try {
      const tv = await getJSON(`${TVMAZE_API}/people/${id}`);
      const found = await tmdb('/search/person', { query: tv.name });
      const match = (found.results || []).find((r) => r.name.toLowerCase() === tv.name.toLowerCase());
      if (match) return tmdbPerson(match.id, pid);
    } catch { /* fall back */ }
  }
  return tvmazePerson(id, pid);
}

async function tmdbPerson(id, pid) {
  const p = await tmdb(`/person/${id}`, { append_to_response: 'combined_credits' });
  const map = new Map();
  const add = (c, dept, role) => {
    const type = c.media_type === 'movie' ? 'movie' : 'show';
    const key = `${dept}|${type}|${c.id}`;
    const date = c.release_date || c.first_air_date || '';
    const prev = map.get(key);
    if (prev) {
      if (role && !prev.role.split(' / ').includes(role)) prev.role = prev.role ? `${prev.role} / ${role}` : role;
      prev.episodes = Math.max(prev.episodes || 0, c.episode_count || 0) || null;
      return;
    }
    map.set(key, {
      key,
      type,
      sourceId: `tmdb:${c.id}`,
      title: c.title || c.name || '',
      year: yearOf(date),
      date,
      poster: tmdbImg(c.poster_path),
      dept,
      role: role || '',
      episodes: c.episode_count || null,
      creditId: c.credit_id,
      publicScore: c.vote_count > 0 && c.vote_average > 0 ? round1(c.vote_average) : null,
      votes: c.vote_count || 0,
      popularity: c.popularity || 0,
      self: SELF.test(c.character || '') || (type === 'show' && (c.genre_ids || []).some((g) => TALK_NEWS.includes(g))),
    });
  };
  for (const c of p.combined_credits?.cast || []) add(c, 'Acting', c.character);
  for (const c of p.combined_credits?.crew || []) add(c, c.department || 'Crew', c.job);
  return {
    pid,
    name: p.name,
    photo: tmdbImg(p.profile_path, 'h632'),
    bio: p.biography || '',
    birthday: p.birthday || '',
    deathday: p.deathday || '',
    place: p.place_of_birth || '',
    knownFor: p.known_for_department || '',
    credits: [...map.values()],
  };
}

/** Episodes a TMDB credit covers (mostly filled in for guest roles). */
export async function getCreditEpisodes(creditId) {
  const c = await tmdb(`/credit/${creditId}`);
  const eps = (c.media?.episodes || []).map((e) => ({
    season: e.season_number,
    number: e.episode_number,
    title: e.name || '',
    airdate: e.air_date || '',
  }));
  const seasons = (c.media?.seasons || []).map((x) => x.season_number).filter((n) => n > 0);
  return { episodes: eps, seasons };
}

async function tvmazePerson(id, pid) {
  const [p, cast, guest] = await Promise.all([
    getJSON(`${TVMAZE_API}/people/${id}`),
    getJSON(`${TVMAZE_API}/people/${id}/castcredits?embed[]=show&embed[]=character`).catch(() => []),
    getJSON(`${TVMAZE_API}/people/${id}/guestcastcredits?embed=episode`).catch(() => []),
  ]);
  const credits = new Map();
  const showCredit = (show, role) => ({
    key: `Acting|show|${show.id}`,
    type: 'show',
    sourceId: `tvmaze:${show.id}`,
    title: show.name,
    year: yearOf(show.premiered),
    date: show.premiered || '',
    poster: show.image ? show.image.medium : null,
    dept: 'Acting',
    role: role || '',
    episodes: null,
    episodeList: null,
    publicScore: show.rating?.average ? round1(show.rating.average) : null,
    popularity: show.weight || 0,
    self: SELF.test(role || '') || ['Talk Show', 'News'].includes(show.type),
  });
  for (const c of cast) {
    const show = c._embedded?.show;
    if (show) credits.set(show.id, showCredit(show, c._embedded?.character?.name));
  }
  // Guest roles: group episodes by show, then fetch the shows we don't know yet.
  const byShow = new Map();
  for (const g of guest) {
    const e = g._embedded?.episode;
    const showId = Number((e?._links?.show?.href || '').split('/').pop());
    if (!e || !showId) continue;
    if (!byShow.has(showId)) byShow.set(showId, []);
    byShow.get(showId).push({ season: e.season, number: e.number, title: e.name || '', airdate: e.airdate || '' });
  }
  const missing = [...byShow.keys()].filter((sid) => !credits.has(sid)).slice(0, 25);
  const shows = await Promise.all(missing.map((sid) => getJSON(`${TVMAZE_API}/shows/${sid}`).catch(() => null)));
  shows.filter(Boolean).forEach((show) => credits.set(show.id, { ...showCredit(show, ''), guest: true }));
  for (const [sid, eps] of byShow) {
    const c = credits.get(sid);
    if (!c) continue;
    c.episodeList = eps.sort((a, b) => a.season - b.season || a.number - b.number);
    c.episodes = eps.length;
  }
  return {
    pid,
    name: p.name,
    photo: p.image ? p.image.original || p.image.medium : null,
    bio: '',
    birthday: p.birthday || '',
    deathday: p.deathday || '',
    place: p.country?.name || '',
    knownFor: 'Acting',
    credits: [...credits.values()],
  };
}

// ---------- Genres ----------

const GENRE_CACHE = 'tmdb-genres';
export const normGenre = (name) => (name || '').toLowerCase().replace(/[^a-z]/g, '');
// Movie and TV genre names differ on TMDB (and TVmaze); map between them.
const GENRE_ALIASES = {
  movie: { scififantasy: ['sciencefiction', 'fantasy'], actionadventure: ['action', 'adventure'], warpolitics: ['war'] },
  show: { sciencefiction: ['scififantasy'], fantasy: ['scififantasy'], action: ['actionadventure'], adventure: ['actionadventure'], war: ['warpolitics'] },
};

/** Names a genre may go by for a given type, e.g. "Science-Fiction" → ["sciencefiction", "scififantasy"]. */
export function genreKeys(name, type) {
  const n = normGenre(name);
  const other = type === 'movie' ? 'show' : 'movie';
  return [...new Set([n, ...(GENRE_ALIASES[type][n] || []), ...(GENRE_ALIASES[other][n] || [])])];
}

/** TMDB genre lists, cached for a week: { movie: [{id, name}], show: [...] } */
export async function genreLists() {
  try {
    const c = JSON.parse(localStorage.getItem(GENRE_CACHE));
    if (c && Date.now() - c.at < 7 * 864e5) return c.lists;
  } catch { /* ignore */ }
  const [m, t] = await Promise.all([tmdb('/genre/movie/list'), tmdb('/genre/tv/list')]);
  const lists = { movie: m.genres || [], show: t.genres || [] };
  try { localStorage.setItem(GENRE_CACHE, JSON.stringify({ at: Date.now(), lists })); } catch { /* ignore */ }
  return lists;
}

/** TMDB genre id for a genre name and type, or null if that type has no such genre. */
export async function genreIdFor(name, type) {
  const lists = await genreLists();
  const keys = genreKeys(name, type);
  const hit = lists[type].find((g) => normGenre(g.name) === keys[0]) || lists[type].find((g) => keys.includes(normGenre(g.name)));
  return hit ? hit.id : null;
}

/** Browse a genre: sort is 'popular' | 'top' | 'new'. */
export async function discover(type, genreId, sort = 'popular', page = 1) {
  const today = new Date().toISOString().slice(0, 10);
  const params = { with_genres: genreId, page, include_adult: 'false' };
  if (sort === 'popular') params.sort_by = 'popularity.desc';
  if (sort === 'top') Object.assign(params, { sort_by: 'vote_average.desc', 'vote_count.gte': type === 'movie' ? 1000 : 300 });
  if (sort === 'new') {
    Object.assign(params, { sort_by: type === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc', 'vote_count.gte': 20 });
    params[type === 'movie' ? 'primary_release_date.lte' : 'first_air_date.lte'] = today;
  }
  const data = await tmdb(`/discover/${type === 'movie' ? 'movie' : 'tv'}`, params);
  return { results: recsOf(data, type, 20), totalPages: Math.min(data.total_pages || 1, 500) };
}

/**
 * One raw page of TMDB discover results, used to download the offline
 * catalog: titles with at least `minVotes` votes, most voted first,
 * optionally limited to a release date range ('YYYY-MM-DD').
 */
export function discoverRaw(type, { minVotes, from, to, page = 1 }) {
  const field = type === 'movie' ? 'primary_release_date' : 'first_air_date';
  const params = { sort_by: 'vote_count.desc', 'vote_count.gte': minVotes, include_adult: 'false', page };
  if (from) params[`${field}.gte`] = from;
  if (to) params[`${field}.lte`] = to;
  return tmdb(`/discover/${type === 'movie' ? 'movie' : 'tv'}`, params);
}

/** TMDB image URL for a stored path (the catalog keeps bare paths to save space). */
export { tmdbImg };

// ---------- Lists: collections, studios, keywords, people ----------

/** A TMDB movie/tv object as a compact list item. */
const listItemOf = (type) => (r) => ({
  type,
  sourceId: `tmdb:${r.id}`,
  title: r.title || r.name || '',
  year: yearOf(r.release_date || r.first_air_date),
  date: r.release_date || r.first_air_date || '',
  poster: tmdbImg(r.poster_path),
  publicScore: r.vote_count > 0 && r.vote_average > 0 ? round1(r.vote_average) : null,
  votes: r.vote_count || 0,
});

/** One specific title by name (and year), as a list item; null if not found. */
export async function findTitle(type, query, year) {
  const d = await tmdb(`/search/${type === 'movie' ? 'movie' : 'tv'}`, { query, include_adult: 'false' });
  const norm = (t) => (t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const results = d.results || [];
  const hit = results.find((r) => norm(r.title || r.name) === norm(query) && (!year || yearOf(r.release_date || r.first_air_date) === year))
    || results.find((r) => norm(r.title || r.name).includes(norm(query)) && (!year || yearOf(r.release_date || r.first_air_date) === year));
  return hit ? listItemOf(type)(hit) : null;
}

export async function searchCollections(query) {
  const d = await tmdb('/search/collection', { query });
  return (d.results || []).map((c) => ({ id: c.id, name: c.name, poster: tmdbImg(c.poster_path, 'w185') }));
}

/** A TMDB collection ("Despicable Me Collection") as list items. */
export async function getCollection(id) {
  const c = await tmdb(`/collection/${id}`);
  return { name: c.name, overview: c.overview || '', items: (c.parts || []).map(listItemOf('movie')) };
}

export async function searchCompanies(query) {
  const d = await tmdb('/search/company', { query });
  return (d.results || []).map((c) => ({ id: c.id, name: c.name, logo: tmdbImg(c.logo_path, 'w185'), country: c.origin_country || '' }));
}

export async function searchKeywords(query) {
  const d = await tmdb('/search/keyword', { query });
  return (d.results || []).map((k) => ({ id: k.id, name: k.name }));
}

/** People, for lists of everything someone acted in or directed. */
export async function searchPeople(query) {
  const d = await tmdb('/search/person', { query, include_adult: 'false' });
  return (d.results || []).map((p) => ({
    pid: `tmdb:${p.id}`,
    name: p.name,
    photo: tmdbImg(p.profile_path, 'w185'),
    dept: p.known_for_department || '',
    knownFor: (p.known_for || []).map((k) => k.title || k.name).filter(Boolean).slice(0, 3),
  }));
}

/**
 * Every title matching a discover filter ({ with_keywords } or
 * { with_companies }), oldest first. Stops after `maxPages` pages of 20.
 */
export async function discoverAllOf(type, filter, { maxPages = 8, minVotes = 0 } = {}) {
  const path = `/discover/${type === 'movie' ? 'movie' : 'tv'}`;
  const sort = type === 'movie' ? 'primary_release_date.asc' : 'first_air_date.asc';
  const params = { ...filter, sort_by: sort, include_adult: 'false', ...(minVotes ? { 'vote_count.gte': minVotes } : {}) };
  const first = await tmdb(path, { ...params, page: 1 });
  const pages = Math.min(first.total_pages || 1, maxPages);
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => tmdb(path, { ...params, page: i + 2 })));
  return [first, ...rest].flatMap((d) => d.results || []).map(listItemOf(type));
}

// ---------- Matching titles from other apps ----------

/**
 * Match a title + year from another app (e.g. Letterboxd) to TMDB.
 * Resolves { type: 'movie'|'show', id, certain, reason } or null.
 *  - certain: exactly one title match in that release year
 *  - otherwise `reason` says why it should be checked: several titles share
 *    the name and year, the year is off by one, the title differs, or it was
 *    only found as a TV series (Letterboxd lists some miniseries as films).
 */
export async function matchTitle(name, year) {
  const norm = (t) => (t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and').replace(/^(the|a|an) /, '').replace(/[^a-z0-9]+/g, '');
  const n = norm(name);
  const same = (r) => norm(r.title || r.name) === n || norm(r.original_title || r.original_name) === n;
  const yr = (r) => yearOf(r.release_date || r.first_air_date);

  const decide = (results, type, yearOk, loose) => {
    const inYear = results.filter((r) => !year || yearOk(yr(r)));
    const exact = inYear.filter(same);
    if (exact.length === 1 && !loose) return { type, id: exact[0].id, certain: true };
    if (exact.length) {
      return { type, id: exact[0].id, certain: false, reason: exact.length > 1 ? `${exact.length} titles called “${name}” from ${year || 'that year'}` : 'release year differs by one' };
    }
    if (inYear.length && !loose) return { type, id: inYear[0].id, certain: false, reason: `matched as “${inYear[0].title || inYear[0].name}”` };
    return null;
  };

  const movie = (params) => tmdb('/search/movie', { query: name, include_adult: 'false', ...params }).then((d) => d.results || []);
  if (year) {
    const hit = decide(await movie({ primary_release_year: year }), 'movie', (y) => y === year, false)
      || decide(await movie({ year }), 'movie', (y) => y === year, false)
      || decide(await movie({}), 'movie', (y) => y && Math.abs(y - year) <= 1, true);
    if (hit) return hit;
  } else {
    const hit = decide(await movie({}), 'movie', () => true, false);
    if (hit) return hit;
  }
  // Not a movie on TMDB: try TV (miniseries, TV films listed as series).
  const tv = await tmdb('/search/tv', { query: name, ...(year ? { first_air_date_year: year } : {}) })
    .then((d) => d.results || []).catch(() => []);
  const show = decide(tv, 'show', (y) => !year || y === year, false);
  if (show) return { ...show, certain: false, reason: 'found as a TV series' };
  return null;
}
