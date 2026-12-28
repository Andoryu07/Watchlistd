// Watch statistics: turns the library + diary into dated "watch events" and
// aggregates them per period (month, year or all time).
//
// - Movies count once per diary entry (rewatches included) on the logged date.
//   Movies marked watched without a diary entry have no date and only show up
//   in "All time".
// - Episodes count on the date they were marked watched.
// - Diary entries for TV shows aren't counted, so episodes aren't doubled.

import { average } from './utils.js';

export function collectWatches({ movies, shows, diary }) {
  const byId = new Map(movies.map((m) => [m.id, m]));
  const events = [];
  const logged = new Set();

  for (const e of diary) {
    const m = e.mediaType === 'movie' && byId.get(e.mediaId);
    if (!m) continue;
    logged.add(m.id);
    events.push({ kind: 'movie', date: e.date, minutes: m.runtime || null, item: m, rating: e.rating ?? m.rating });
  }
  for (const m of movies) {
    if ((m.watched || m.rating !== null) && !logged.has(m.id)) {
      events.push({ kind: 'movie', date: null, minutes: m.runtime || null, item: m, rating: m.rating });
    }
  }
  for (const s of shows) {
    for (const season of s.seasons || []) {
      for (const ep of season.episodes) {
        if (!ep.watched && ep.rating === null) continue;
        events.push({
          kind: 'episode',
          date: ep.watchedAt || null,
          minutes: ep.runtime || s.runtime || null,
          item: s,
          ep,
          season: season.number,
          rating: ep.rating,
        });
      }
    }
  }
  return events;
}

/** period: { mode: 'month', key: 'YYYY-MM' } | { mode: 'year', key: 'YYYY' } | { mode: 'all' } */
export function inPeriod(ev, period) {
  if (period.mode === 'all') return true;
  return Boolean(ev.date && ev.date.startsWith(period.key));
}

export function summarize(events) {
  const movies = events.filter((e) => e.kind === 'movie');
  const episodes = events.filter((e) => e.kind === 'episode');
  const sum = (list) => list.reduce((n, e) => n + (e.minutes || 0), 0);
  return {
    movieMinutes: sum(movies),
    tvMinutes: sum(episodes),
    totalMinutes: sum(events),
    movieCount: movies.length,
    episodeCount: episodes.length,
    showCount: new Set(episodes.map((e) => e.item.id)).size,
    activeDays: new Set(events.filter((e) => e.date).map((e) => e.date)).size,
    unknownRuntime: events.filter((e) => !e.minutes).length,
    avgMovieRating: average(movies.map((e) => e.rating ?? null)),
    avgEpisodeRating: average(episodes.map((e) => e.rating ?? null)),
  };
}

const pad = (n) => String(n).padStart(2, '0');

/** Chart buckets for a period, each with minutes per kind. */
export function buckets(events, period, today = new Date()) {
  let list;
  if (period.mode === 'month') {
    const [y, m] = period.key.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    list = Array.from({ length: days }, (_, i) => ({
      key: `${period.key}-${pad(i + 1)}`,
      label: new Date(y, m - 1, i + 1).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }),
      short: String(i + 1),
    }));
  } else if (period.mode === 'year') {
    list = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(Number(period.key), i, 1);
      return {
        key: `${period.key}-${pad(i + 1)}`,
        label: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
        short: d.toLocaleDateString(undefined, { month: 'narrow' }),
      };
    });
  } else {
    const years = events.filter((e) => e.date).map((e) => Number(e.date.slice(0, 4)));
    const last = today.getFullYear();
    const first = years.length ? Math.min(...years, last) : last;
    list = Array.from({ length: last - first + 1 }, (_, i) => ({
      key: String(first + i), label: String(first + i), short: String(first + i),
    }));
  }
  const index = new Map(list.map((b) => [b.key, b]));
  list.forEach((b) => { b.movie = 0; b.tv = 0; });
  for (const e of events) {
    if (!e.date || !e.minutes) continue;
    const key = period.mode === 'month' ? e.date : period.mode === 'year' ? e.date.slice(0, 7) : e.date.slice(0, 4);
    const b = index.get(key);
    if (b) b[e.kind === 'movie' ? 'movie' : 'tv'] += e.minutes;
  }
  return list;
}

/** Minutes per genre, highest first. */
export function topGenres(events, limit = 6) {
  const totals = new Map();
  for (const e of events) {
    const w = e.minutes || 0;
    if (!w) continue;
    for (const g of e.item.genres || []) totals.set(g, (totals.get(g) || 0) + w);
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([genre, minutes]) => ({ genre, minutes }));
}

/** Shows with the most episodes watched in the events. */
export function topShows(events, limit = 5) {
  const map = new Map();
  for (const e of events) {
    if (e.kind !== 'episode') continue;
    const cur = map.get(e.item.id) || { item: e.item, episodes: 0, minutes: 0 };
    cur.episodes++;
    cur.minutes += e.minutes || 0;
    map.set(e.item.id, cur);
  }
  return [...map.values()].sort((a, b) => b.episodes - a.episodes).slice(0, limit);
}

/** Highest-rated movies watched in the events (each movie once). */
export function topMovies(events, limit = 5) {
  const map = new Map();
  for (const e of events) {
    if (e.kind !== 'movie' || e.rating === null || e.rating === undefined) continue;
    const cur = map.get(e.item.id);
    if (!cur || e.rating > cur.rating) map.set(e.item.id, { item: e.item, rating: e.rating });
  }
  return [...map.values()].sort((a, b) => b.rating - a.rating).slice(0, limit);
}

/**
 * Highest-rated shows in the events: by your score for the show or, if you
 * only rate episodes, their average (from three on). `also` adds rated shows
 * without watched episodes in the events.
 */
export function topRatedShows(events, also = [], limit = 5) {
  const map = new Map(also.map((item) => [item.id, { item, ratings: [] }]));
  for (const e of events) {
    if (e.kind !== 'episode') continue;
    if (!map.has(e.item.id)) map.set(e.item.id, { item: e.item, ratings: [] });
    if (e.rating !== null && e.rating !== undefined) map.get(e.item.id).ratings.push(e.rating);
  }
  return [...map.values()]
    .map(({ item, ratings }) => ({ item, rating: item.rating ?? (ratings.length >= 3 ? average(ratings) : null), episodes: item.rating === null ? ratings.length : 0 }))
    .filter((x) => x.rating !== null)
    .sort((a, b) => b.rating - a.rating || a.item.title.localeCompare(b.item.title))
    .slice(0, limit);
}

/** Count of ratings per whole star (1–10). */
export function ratingDistribution(events) {
  const counts = Array(10).fill(0);
  for (const e of events) {
    if (e.rating === null || e.rating === undefined) continue;
    counts[Math.min(9, Math.max(0, Math.floor(e.rating) - 1))]++;
  }
  return counts;
}

/**
 * How long a show takes to watch: { total, left, about } in minutes, for the
 * episodes that have aired. Episodes of unknown length count as the show's
 * usual length (`about` is true then). Null when no length is known at all.
 */
export function showTime(show, today = new Date().toISOString().slice(0, 10)) {
  const aired = (show.seasons || []).flatMap((s) => s.episodes).filter((e) => !e.airdate || e.airdate <= today);
  const usual = average(aired.map((e) => e.runtime || null)) ?? show.runtime ?? null;
  if (!aired.length || !usual) return null;
  const sum = (list) => Math.round(list.reduce((n, e) => n + (e.runtime || usual), 0));
  return { total: sum(aired), left: sum(aired.filter((e) => !e.watched && e.rating === null)), about: aired.some((e) => !e.runtime) };
}

export function formatMinutes(min) {
  const m = Math.round(min);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

// ---------- Deeper stats ----------

/** Distinct titles in the events, each with your rating (the title's own, or the best logged one). */
function titlesOf(events) {
  const map = new Map();
  for (const e of events) {
    const cur = map.get(e.item.id) || { item: e.item, watches: 0 };
    cur.watches++;
    map.set(e.item.id, cur);
  }
  return [...map.values()];
}

/** Actors and directors (or creators) across the titles you watched, most titles first. */
export function topPeople(events, limit = 5) {
  const actors = new Map();
  const directors = new Map();
  const add = (map, key, person, item) => {
    const cur = map.get(key) || { ...person, titles: [], ratings: [] };
    if (cur.titles.includes(item.title)) return;
    cur.titles.push(item.title);
    if (item.rating !== null && item.rating !== undefined) cur.ratings.push(item.rating);
    if (!cur.photo && person.photo) cur.photo = person.photo;
    map.set(key, cur);
  };
  for (const { item } of titlesOf(events)) {
    for (const c of (item.cast || []).slice(0, 10)) if (c.name) add(actors, c.pid || c.name, { name: c.name, pid: c.pid || null, photo: c.photo || null }, item);
    const crew = item.crewRefs?.length ? item.crewRefs : (item.directors || item.createdBy || []).map((name) => ({ name, pid: null }));
    for (const c of crew) if (c.name) add(directors, c.pid || c.name, { name: c.name, pid: c.pid || null, photo: null }, item);
  }
  const rank = (map) => [...map.values()]
    .filter((p) => p.titles.length >= 2)
    .map((p) => ({ ...p, avg: average(p.ratings) }))
    .sort((a, b) => b.titles.length - a.titles.length || (b.avg ?? 0) - (a.avg ?? 0))
    .slice(0, limit);
  return { actors: rank(actors), directors: rank(directors) };
}

/** Titles where your rating differs most from the public one (IMDb, else TMDB). */
export function hotTakes(events, limit = 3) {
  const rows = [];
  for (const { item } of titlesOf(events)) {
    if (item.rating === null || item.rating === undefined) continue;
    const pub = item.imdbRating?.value ?? item.publicRating?.value ?? null;
    if (pub === null || pub === undefined) continue;
    rows.push({ item, mine: item.rating, pub, source: item.imdbRating?.value != null ? 'IMDb' : (item.publicRating?.source || 'TMDB'), diff: Math.round((item.rating - pub) * 10) / 10 });
  }
  const avgDiff = average(rows.map((r) => r.diff));
  return {
    count: rows.length,
    avgDiff,
    higher: rows.filter((r) => r.diff >= 1).sort((a, b) => b.diff - a.diff).slice(0, limit),
    lower: rows.filter((r) => r.diff <= -1).sort((a, b) => a.diff - b.diff).slice(0, limit),
  };
}

/** Watches per weekday (Monday first) and movies per release decade. */
export function habits(events) {
  const weekdays = Array(7).fill(0);
  for (const e of events) if (e.date) weekdays[(new Date(`${e.date}T12:00:00`).getDay() + 6) % 7]++;
  const decades = new Map();
  for (const { item } of titlesOf(events.filter((e) => e.kind === 'movie'))) {
    if (!item.year) continue;
    const d = Math.floor(item.year / 10) * 10;
    decades.set(d, (decades.get(d) || 0) + 1);
  }
  return { weekdays, decades: [...decades.entries()].sort((a, b) => a[0] - b[0]).map(([decade, count]) => ({ decade, count })) };
}

/** Share of watch time per genre for each year (top genres overall, the rest as "Other"). */
export function genresByYear(events, top = 5) {
  const dated = events.filter((e) => e.date && e.minutes);
  const overall = topGenres(dated, top).map((g) => g.genre);
  const years = new Map();
  for (const e of dated) {
    const y = e.date.slice(0, 4);
    if (!years.has(y)) years.set(y, new Map());
    const m = years.get(y);
    const gs = (e.item.genres || []).length ? e.item.genres : ['Other'];
    const share = e.minutes / gs.length;
    for (const g of gs) {
      const k = overall.includes(g) ? g : 'Other';
      m.set(k, (m.get(k) || 0) + share);
    }
  }
  return {
    genres: [...overall, 'Other'],
    years: [...years.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([year, m]) => {
      const total = [...m.values()].reduce((n, v) => n + v, 0) || 1;
      return { year, total, shares: Object.fromEntries([...m.entries()].map(([g, v]) => [g, v / total])) };
    }),
  };
}
