// "Showtimes are out": tells you once when a movie on your planner first
// appears on the programme of your cinemas.
//
// The app looks when it opens and hourly while it's open, and puts it in the
// inbox behind the bell. On Android a background job looks every few hours
// too, also while the app is closed, and sends a phone notification
// (android/.../CinemaWatchJob.java); what it found is put in the inbox here.
//
// You aren't told about movies that were already on when you planned them, or
// when you turned this on or changed your cinemas.

import { myCinemas, showingsOf, bareTitle } from './cinema.js';
import { plannerPrefs } from './lists.js';
import { planned, updatePlan, enrich } from './planner.js';
import { addToInbox } from './notify.js';
import { formatDate } from './utils.js';

const KEY = 'cinema-watch'; // { cinemas: 'cc-1,cs-a', told: [movie ids], waiting: [movie ids] }
const JUST_PLANNED_MS = 3600e3;

const cap = typeof window !== 'undefined' ? window.Capacitor : null;
const isNative = Boolean(cap?.isNativePlatform?.());
const call = (method, options = {}) => cap.nativePromise('CinemaWatch', method, options);
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const write = (state) => { try { state ? localStorage.setItem(KEY, JSON.stringify(state)) : localStorage.removeItem(KEY); } catch { /* full */ } };

export const alertsOn = () => plannerPrefs().alerts !== false;

function describe(showings) {
  const [first] = showings;
  const more = new Set(showings.map((s) => s.cinema)).size - 1;
  return `Showtimes are out at ${first.chain} ${first.name}${more ? ` and ${more} more cinema${more === 1 ? '' : 's'}` : ''}. First one: ${formatDate(first.at.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short' })}, ${first.at.slice(11)}`;
}
const entry = (movie, text, at = new Date().toISOString()) => ({ key: `${movie.id}:showtimes:${movie.plan.since}`, at, title: movie.title, text, href: `#/planner/${movie.id}`, poster: movie.poster || null, type: 'movie' });

/** The titles to look for, in the form the programmes list them. */
const namesOf = (m) => [...new Set([m.title, m.originalTitle, m.plan.info?.title].filter(Boolean).map(bareTitle))];

async function run() {
  const cinemas = myCinemas();
  const movies = (await planned()).next.filter((x) => x.type === 'movie');
  if (!cinemas.length || !alertsOn()) {
    write(null);
    if (isNative) await call('watch', { cinemas: [], movies: [] });
    return 0;
  }
  const sig = cinemas.map((c) => c.id).sort().join();
  const before = read();
  const start = before?.cinemas !== sig; // first time, or other cinemas: whatever is on now isn't news
  const told = new Set(start ? [] : before.told);
  const waiting = new Set(start ? [] : before.waiting);
  let added = 0;

  if (isNative) {
    for (const f of (await call('take')).found || []) {
      const movie = movies.find((m) => m.id === f.id);
      if (movie && !told.has(f.id) && addToInbox(entry(movie, f.text, f.at))) added++;
      told.add(f.id);
    }
  }
  for (const m of movies) {
    if (told.has(m.id)) continue;
    if (m.plan.showing || m.plan.wasOn) { told.add(m.id); continue; }
    // Its Czech title may be the only one that matches
    await enrich(m).catch(() => { /* offline */ });
    const { showings, failed } = await showingsOf(m, cinemas);
    if (showings.length) {
      told.add(m.id);
      if (start) continue;
      if (!waiting.has(m.id) && Date.now() - Date.parse(m.plan.since) < JUST_PLANNED_MS) {
        await updatePlan(m, { wasOn: true }); // so your other devices don't call it news either
        continue;
      }
      if (addToInbox(entry(m, describe(showings)))) added++;
    } else if (!failed) waiting.add(m.id);
    else if (start) return added; // can't tell what's on already: start another time
  }
  const planned_ = new Set(movies.map((m) => m.id));
  const left = movies.filter((m) => waiting.has(m.id) && !told.has(m.id));
  write({ cinemas: sig, told: [...told].filter((id) => planned_.has(id)), waiting: left.map((m) => m.id) });
  if (isNative) {
    await call('watch', {
      cinemas: cinemas.map((c) => ({ id: c.id, name: `${c.chain} ${c.name}` })),
      movies: left.map((m) => ({ id: m.id, title: m.title, names: namesOf(m), date: m.plan.info?.date || m.releaseDate || '' })),
    });
  }
  return added;
}

let running = null;
let again = false;
/** Look now. Resolves the number of new inbox entries. */
export function checkShowtimes() {
  if (running) { again = true; return running; }
  running = run().catch((err) => { console.warn('Checking showtimes failed', err); return 0; }).finally(() => {
    running = null;
    if (again) { again = false; checkShowtimes(); }
  });
  return running;
}

export function startCinemaWatch() {
  let timer = 0;
  const soon = (ms) => { clearTimeout(timer); timer = setTimeout(checkShowtimes, ms); };
  soon(4000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(1500); });
  window.addEventListener('online', () => soon(2000));
  setInterval(checkShowtimes, 3600e3);
  // A title planned or a cinema picked, here or on another device
  for (const e of ['db-changed', 'sync-pulled']) window.addEventListener(e, () => soon(4000));
}
