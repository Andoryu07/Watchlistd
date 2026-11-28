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

/** Count of ratings per whole star (1–10). */
export function ratingDistribution(events) {
  const counts = Array(10).fill(0);
  for (const e of events) {
    if (e.rating === null || e.rating === undefined) continue;
    counts[Math.min(9, Math.max(0, Math.floor(e.rating) - 1))]++;
  }
  return counts;
}

export function formatMinutes(min) {
  const m = Math.round(min);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}
