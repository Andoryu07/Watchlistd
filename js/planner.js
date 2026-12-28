// The cinema planner: movies you want to see in the cinema and seasons you
// want to catch, in order of date.
//
// What's planned is stored on the title itself, so it syncs like the rest:
//   plan = {
//     since,
//     season,              shows: which season
//     again,               you had already seen it when you planned it
//     info,                movies: { title, date, collection } (Czech title and premiere, TMDB series)
//     series, seriesAt,    earlier movies of the series
//     add, hide,           "see before": titles you added, ids you took out
//     wasOn,               it was already at your cinemas when you planned it
//     showing,             the showing you picked (see cinema.js), or { at, name } you typed in
//   }

import * as db from './db.js';
import { getCinemaInfo, getCollection, hasTmdb } from './api.js';
import { todayISO } from './utils.js';
import { isUnreleased, hasMoreToCome, upcomingEpisodes } from './notify.js';

const SERIES_MS = 14 * 864e5;
const RECENT_DAYS = 35; // how long after it came out something can still be planned
const storeOf = (item) => (item.type === 'movie' ? 'movies' : 'shows');
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const epSeen = (e) => e.watched || e.rating !== null;

// Movies that are out elsewhere but come to Czech cinemas later: id -> true / false, once looked up
const czechLater = new Map();

/** A movie that came out more than about a month ago. */
function longOut(movie) {
  const date = movie.releaseDate || movie.date || '';
  return date ? date < daysAgo(RECENT_DAYS) : Boolean(movie.year) && movie.year < new Date().getFullYear();
}

/** Can it go on the planner? Movies to come or out for a month at most, shows with more to come. */
export function canPlan(item) {
  if (item.plan) return true;
  if (!item.sourceId) return false;
  if (item.type === 'show') return !item.seasons || hasMoreToCome(item);
  return !longOut(item) || czechLater.get(item.sourceId) === true;
}

/** Same, but first looks up when a movie that's out elsewhere comes to Czech cinemas. */
export async function checkCanPlan(item) {
  if (canPlan(item) || item.type !== 'movie' || czechLater.has(item.sourceId)) return canPlan(item);
  const date = item.releaseDate || item.date || '';
  if (date < daysAgo(400) || !item.sourceId?.startsWith('tmdb:') || !hasTmdb()) return false;
  try { czechLater.set(item.sourceId, (await getCinemaInfo(item.sourceId)).date >= daysAgo(RECENT_DAYS)); } catch { /* offline */ }
  return canPlan(item);
}

/** Seasons you can plan, to come or out for a month at most: [{ number, date }]; the next one even if nothing is announced yet. */
export function plannableSeasons(show) {
  const out = (show.seasons || []).map((s) => {
    const dates = s.episodes.map((e) => e.airdate).filter(Boolean).sort();
    return { number: s.number, date: dates[0] || '', last: dates.at(-1) || '', seen: s.episodes.length > 0 && s.episodes.every(epSeen) };
  }).filter((s) => !s.seen && (!s.last || s.last >= daysAgo(RECENT_DAYS)));
  if (!upcomingEpisodes(show).length && hasMoreToCome(show)) out.push({ number: Math.max(0, ...(show.seasons || []).map((s) => s.number)) + 1, date: '' });
  return out;
}

export async function addPlan(item, { season = null } = {}) {
  item.plan = { since: new Date().toISOString(), ...(season ? { season } : {}), ...(item.watched && item.type === 'movie' ? { again: true } : {}) };
  await db.put(storeOf(item), item);
  if (item.type === 'movie') enrich(item).catch(() => { /* offline: the planner page tries again */ });
  return item;
}

export async function removePlan(item) {
  delete item.plan;
  await db.put(storeOf(item), item);
}

/** Change a plan (`null` clears a field). */
export async function updatePlan(item, change) {
  for (const [k, v] of Object.entries(change)) {
    if (v === null) delete item.plan[k];
    else item.plan[k] = v;
  }
  await db.put(storeOf(item), item);
}

/** Czech title and premiere, and the earlier movies of its series. True when something was added. */
export async function enrich(movie) {
  const { plan } = movie;
  if (!plan || !movie.sourceId?.startsWith('tmdb:') || !hasTmdb()) return false;
  const old = plan.infoAt && Date.now() - Date.parse(plan.infoAt) > SERIES_MS / (isUnreleased(movie) ? 7 : 1);
  if (plan.infoAt && !old) return false;
  const info = await getCinemaInfo(movie.sourceId);
  const series = info.collection ? (await getCollection(info.collection.id)).items.map(({ type, sourceId, title, year, date, poster }) => ({ type, sourceId, title, year, date, poster })) : [];
  // It may have been changed while this was downloading
  const now = await db.get('movies', movie.id);
  if (!now?.plan) return false;
  const found = { info, series, infoAt: new Date().toISOString() };
  Object.assign(plan, found);
  Object.assign(now.plan, found);
  await db.putRaw('movies', now); // downloaded, not an edit of yours
  return true;
}

// ---------- See before ----------

/**
 * What to see before it: [{ title, …, own, seen, added, season }]. For movies
 * the earlier ones of the series, for a season the seasons before it, and
 * whatever you added; without the ones you took out.
 */
export function seeBefore(item, library) {
  const { plan } = item;
  const hidden = new Set(plan.hide || []);
  const withOwn = (x, extra = {}) => {
    const own = library.get(x.sourceId) || null;
    return { ...x, ...extra, poster: x.poster || own?.poster || null, own, seen: Boolean(own && (own.watched || own.rating !== null || (own.seasons?.length && own.seasons.every((s) => s.episodes.every(epSeen))))) };
  };
  const added = (plan.add || []).map((x) => withOwn(x, { added: true }));
  if (item.type === 'show') {
    const seasons = (item.seasons || []).filter((s) => s.number < plan.season && s.episodes.length && !hidden.has(`s${s.number}`)).map((s) => {
      const seen = s.episodes.filter(epSeen).length;
      return { id: `s${s.number}`, season: s.number, type: 'show', title: `Season ${s.number}`, poster: item.poster, own: item, note: `${seen}/${s.episodes.length} episodes`, seen: seen === s.episodes.length };
    });
    return [...seasons, ...added];
  }
  const date = item.releaseDate || plan.info?.date || '9999';
  const have = new Set((plan.add || []).map((x) => x.sourceId));
  const series = (plan.series || [])
    .filter((x) => x.sourceId !== item.sourceId && x.date && x.date < date && !hidden.has(x.sourceId) && !have.has(x.sourceId))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => withOwn(x));
  return [...series, ...added].map((x) => ({ ...x, id: x.sourceId }));
}

/** Titles you took out that can be put back. */
export const hiddenCount = (item) => (item.plan.hide || []).length;

// ---------- Order ----------

/** When it's happening: { date: 'YYYY-MM-DD' | '', time, kind: 'showing' | 'premiere' | 'release' | 'season' | 'none' }. */
export function whenOf(item) {
  const { plan } = item;
  if (plan.showing) return { date: plan.showing.at.slice(0, 10), time: plan.showing.at.slice(11, 16), kind: 'showing' };
  if (item.type === 'show') {
    const eps = (item.seasons || []).find((s) => s.number === plan.season)?.episodes || [];
    const first = eps.map((e) => e.airdate).filter(Boolean).sort()[0] || '';
    return { date: first, time: '', kind: first ? 'season' : 'none' };
  }
  if (plan.info?.date) return { date: plan.info.date, time: '', kind: 'premiere' };
  return { date: item.releaseDate || '', time: '', kind: item.releaseDate ? 'release' : 'none' };
}

/** Seen since you planned it. */
export function isDone(item, diary = []) {
  if (item.type === 'show') {
    const eps = (item.seasons || []).find((s) => s.number === item.plan.season)?.episodes || [];
    return eps.length > 0 && eps.every(epSeen);
  }
  if (!item.plan.again) return Boolean(item.watched || item.rating !== null);
  return diary.some((e) => e.mediaId === item.id && (e.addedAt || e.date) > item.plan.since);
}

/** Everything planned: { next: [...] by date with undated ones last, done: [...] newest first }. */
export async function planned() {
  const [movies, shows, diary] = await Promise.all([db.getAll('movies'), db.getAll('shows'), db.getAll('diary')]);
  const all = [...movies, ...shows].filter((x) => x.plan);
  const key = (x) => { const w = whenOf(x); return `${w.date || '9999'}T${w.time || '99'}${x.title}`; };
  const order = (a, b) => key(a).localeCompare(key(b));
  return {
    next: all.filter((x) => !isDone(x, diary)).sort(order),
    done: all.filter((x) => isDone(x, diary)).sort((a, b) => order(b, a)),
    library: new Map([...movies, ...shows].filter((x) => x.sourceId).map((x) => [x.sourceId, x])),
  };
}

/** "today", "tomorrow", "in 12 days", "3 days ago"; '' without a date. */
export function countdown(date) {
  if (!date) return '';
  const days = Math.round((Date.parse(date) - Date.parse(todayISO())) / 864e5);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}
