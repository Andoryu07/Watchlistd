// Year in review ("Wrapped"): everything the story slides show, computed
// from the same watch events as the Stats page.

import * as db from './db.js';
import { collectWatches, inPeriod, summarize, buckets, topGenres, topShows, topMovies, ratingDistribution } from './stats.js';
import { average } from './utils.js';

const DAY = 864e5;
const dayNum = (iso) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY);

async function allEvents() {
  const [movies, shows, diary] = await Promise.all([db.getAll('movies'), db.getAll('shows'), db.getAll('diary')]);
  return { events: collectWatches({ movies, shows, diary }), diary, movies };
}

/** Years with enough watches for a recap, newest first. */
export async function wrappedYears(min = 5) {
  const { events } = await allEvents();
  const count = new Map();
  for (const e of events) if (e.date) count.set(e.date.slice(0, 4), (count.get(e.date.slice(0, 4)) || 0) + 1);
  return [...count.entries()].filter(([, n]) => n >= min).map(([y]) => y).sort().reverse();
}

/** The year to show by default: this year from December, else last year early in the year. */
export function defaultYear(years, today = new Date()) {
  const y = String(today.getFullYear());
  const prev = String(today.getFullYear() - 1);
  if (today.getMonth() <= 1 && years.includes(prev)) return prev;
  return years.includes(y) ? y : years[0] || y;
}

function countBy(list, key) {
  const m = new Map();
  for (const x of list) { const k = key(x); if (k) m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

/** People who show up most across the titles you watched (each title counts once). */
function topPeople(events) {
  const titles = new Map();
  for (const e of events) titles.set(e.item.id, e.item);
  const actors = new Map();
  const directors = new Map();
  for (const item of titles.values()) {
    for (const c of (item.cast || []).slice(0, 8)) {
      if (!c.name) continue;
      const cur = actors.get(c.name) || { name: c.name, photo: c.photo || null, pid: c.pid || null, titles: [] };
      cur.titles.push(item.title);
      actors.set(c.name, cur);
    }
    for (const name of item.directors || []) {
      const cur = directors.get(name) || { name, titles: [] };
      cur.titles.push(item.title);
      directors.set(name, cur);
    }
  }
  const best = (m) => [...m.values()].filter((x) => x.titles.length >= 2).sort((a, b) => b.titles.length - a.titles.length)[0] || null;
  return { actor: best(actors), director: best(directors) };
}

function longestStreak(dates) {
  const days = [...new Set(dates)].map(dayNum).sort((a, b) => a - b);
  let best = { length: 0 };
  let start = 0;
  for (let i = 0; i < days.length; i++) {
    if (i > 0 && days[i] !== days[i - 1] + 1) start = i;
    const length = i - start + 1;
    if (length > best.length) best = { length, from: days[start], to: days[i] };
  }
  const iso = (n) => (n === undefined ? null : new Date(n * DAY).toISOString().slice(0, 10));
  return { length: best.length, from: iso(best.from), to: iso(best.to) };
}

function biggestBinge(events) {
  const m = new Map();
  for (const e of events) {
    if (e.kind !== 'episode' || !e.date) continue;
    const k = `${e.date}|${e.item.id}`;
    const cur = m.get(k) || { date: e.date, item: e.item, episodes: 0, minutes: 0 };
    cur.episodes++;
    cur.minutes += e.minutes || 0;
    m.set(k, cur);
  }
  return [...m.values()].sort((a, b) => b.episodes - a.episodes)[0] || null;
}

/** Card linking to a year's Wrapped (Stats page, and the Diary around new year). */
export const wrappedCardHTML = (year, line = 'Your year in movies & TV, as a story') => `
  <a class="wrapped-card" href="#/wrapped/${year}">
    <span class="wc-year">${year}</span>
    <span><b>Wrapped</b><span>${line}</span></span>
    <svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
  </a>`;

/** True from December to February: when the recap is worth showing off. */
export const wrappedSeason = (today = new Date()) => today.getMonth() === 11 || today.getMonth() <= 1;

/** What kind of critic you are, from your average rating. */
export function personality(avg) {
  if (avg === null || avg === undefined) return { name: 'The Quiet Watcher', line: 'You watch a lot and rate little. Mysterious.' };
  if (avg >= 8.4) return { name: 'The Enthusiast', line: 'You love what you watch, and you\'re not shy about it.' };
  if (avg >= 7.4) return { name: 'The Fair Critic', line: 'Generous when it\'s earned, honest when it isn\'t.' };
  if (avg >= 6.2) return { name: 'The Tough Critic', line: 'A high score from you really means something.' };
  return { name: 'The Hard-to-Please', line: 'Few titles survive your scrutiny.' };
}

/** The whole recap for a year ("2026"). */
export async function buildWrapped(year) {
  const { events: all, diary } = await allEvents();
  const events = all.filter((e) => inPeriod(e, { mode: 'year', key: year }));
  const prevEvents = all.filter((e) => inPeriod(e, { mode: 'year', key: String(Number(year) - 1) }));
  const sum = summarize(events);
  const prev = summarize(prevEvents);
  const months = buckets(events, { mode: 'year', key: year }).map((b) => ({ ...b, minutes: b.movie + b.tv }));
  const topMonth = months.reduce((a, b) => (b.minutes > a.minutes ? b : a), months[0]);
  const ratings = events.map((e) => e.rating).filter((r) => r !== null && r !== undefined);
  const movieRatings = events.filter((e) => e.kind === 'movie').map((e) => e.rating).filter((r) => r !== null && r !== undefined);
  const avg = average(movieRatings.length >= 3 ? movieRatings : ratings);
  const dated = events.filter((e) => e.date).sort((a, b) => a.date.localeCompare(b.date));
  const weekdays = countBy(dated, (e) => new Date(`${e.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' }));
  const genres = topGenres(events, 5);
  const genreTotal = topGenres(events, 999).reduce((n, g) => n + g.minutes, 0) || 1;
  return {
    year,
    count: events.length,
    ...sum,
    hours: Math.round(sum.totalMinutes / 60),
    prevHours: Math.round(prev.totalMinutes / 60),
    months,
    topMonth: topMonth && topMonth.minutes ? topMonth : null,
    topWeekday: weekdays[0] ? weekdays[0][0] : null,
    first: dated[0] || null,
    movies: topMovies(events, 5),
    shows: topShows(events, 5),
    genres: genres.map((g) => ({ ...g, share: Math.round((g.minutes / genreTotal) * 100) })),
    people: topPeople(events),
    binge: biggestBinge(events),
    streak: longestStreak(dated.map((e) => e.date)),
    avg,
    distribution: ratingDistribution(events),
    personality: personality(avg),
    tenOutOfTen: events.filter((e) => e.rating === 10).length,
    rewatches: diary.filter((d) => d.rewatch && d.date?.startsWith(year)).length,
    tvShare: sum.totalMinutes ? Math.round((sum.tvMinutes / sum.totalMinutes) * 100) : 0,
  };
}
