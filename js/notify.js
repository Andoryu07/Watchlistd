// Release notifications.
//
// Follow an unreleased movie, or a show's new episodes (all of them, or only
// the ones you pick), and you get a notification on the day: in the inbox
// behind the bell on the Library page, and in the Android app also as a phone
// notification, scheduled ahead of time so it arrives even when the app is
// closed.
//
// What you follow is stored on the title itself (`notify`), so it syncs
// between devices. The inbox and what has been delivered stay per device.
//
//   movie.notify = { since }                        — on its release day
//   show.notify  = { mode: 'all',    muted: [...], since }  — every new episode but the muted ones
//   show.notify  = { mode: 'picked', picked: [...], since } — only these ("2x3" = S2E3)

import * as db from './db.js';
import { hasTmdb } from './api.js';
import { refreshMovie, refreshShow } from './media.js';
import { todayISO } from './utils.js';

const INBOX_KEY = 'notif-inbox';
const DELIVERED_KEY = 'notif-delivered';
const SCHEDULED_KEY = 'notif-scheduled';
const TIME_KEY = 'notif-time';
const CHANNEL = 'releases';
const SCHEDULE_DAYS = 120; // how far ahead phone notifications are scheduled
const REFRESH_MS = 20 * 3600e3; // followed titles re-check their dates about daily
const INBOX_MAX = 150;

const cap = typeof window !== 'undefined' ? window.Capacitor : null;
const isNative = Boolean(cap?.isNativePlatform?.());
const call = (plugin, method, options = {}) => cap.nativePromise(plugin, method, options);

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full */ } };
const changed = () => window.dispatchEvent(new Event('notifications-changed'));

export const epKey = (s, e) => `${s}x${e}`;
const ENDED = /^(ended|canceled|cancelled)$/i;

// ---------- Settings ----------

/** Time of day phone notifications arrive ("HH:MM"). */
export const notifyTime = () => { try { return localStorage.getItem(TIME_KEY) || '10:00'; } catch { return '10:00'; } };
export function setNotifyTime(t) {
  try { localStorage.setItem(TIME_KEY, t); } catch { /* ignore */ }
  check({ refresh: false });
}

// ---------- What can be followed ----------

const releaseOf = (x) => x.releaseDate || x.date || x.raw?.release_date || '';

/** A movie that isn't out yet (or has no date yet). */
export function isUnreleased(movie) {
  const d = releaseOf(movie);
  return d ? d > todayISO() : Boolean(movie.sourceId) && (!movie.year || movie.year > new Date().getFullYear());
}

/** Episodes still to air: [{ season, number, title, airdate }], earliest first. */
export function upcomingEpisodes(show, from = todayISO()) {
  const out = [];
  for (const s of show.seasons || []) {
    for (const e of s.episodes) if (e.airdate && e.airdate > from) out.push({ season: s.number, number: e.number, title: e.title, airdate: e.airdate });
  }
  return out.sort((a, b) => a.airdate.localeCompare(b.airdate) || a.season - b.season || a.number - b.number);
}

/** Can new episodes still come? (Upcoming ones known, or not ended.) */
export const hasMoreToCome = (show) => upcomingEpisodes(show).length > 0 || !ENDED.test(show.status || '');

/** Is this specific episode one you'll be notified about? */
export function episodeNotifies(show, s, e) {
  const n = show.notify;
  if (!n) return false;
  const k = epKey(s, e);
  return n.mode === 'picked' ? (n.picked || []).includes(k) : !(n.muted || []).includes(k);
}

/** Short description of what's followed, for buttons. */
export function followLabel(item) {
  const n = item.notify;
  if (!n) return '';
  if (item.type === 'movie') return 'On release day';
  if (n.mode === 'picked') {
    const left = (n.picked || []).filter((k) => upcomingEpisodes(item).some((x) => epKey(x.season, x.number) === k)).length;
    return left ? `${left} picked episode${left === 1 ? '' : 's'}` : 'Picked episodes';
  }
  return (n.muted || []).length ? 'New episodes (some muted)' : 'Every new episode';
}

// ---------- Following ----------

const storeOf = (item) => (item.type === 'movie' ? 'movies' : 'shows');

/** Follow a movie's release, or a show ('all' | 'picked'). Asks for phone permission the first time. */
export async function follow(item, mode = 'all', { picked = [] } = {}) {
  const since = new Date().toISOString();
  item.notify = item.type === 'movie' ? { since } : { mode, muted: [], picked, since };
  await db.put(storeOf(item), item);
  await ensurePermission();
  check({ refresh: false });
  return item;
}

export async function unfollow(item) {
  delete item.notify;
  await db.put(storeOf(item), item);
  check({ refresh: false });
  return item;
}

/** Turn one episode's notification on or off (switches an unfollowed show to 'picked'). */
export async function toggleEpisode(show, s, e) {
  const k = epKey(s, e);
  if (!show.notify) {
    show.notify = { mode: 'picked', picked: [k], muted: [], since: new Date().toISOString() };
    await ensurePermission();
  } else if (show.notify.mode === 'picked') {
    const set = new Set(show.notify.picked || []);
    set.has(k) ? set.delete(k) : set.add(k);
    show.notify.picked = [...set];
  } else {
    const set = new Set(show.notify.muted || []);
    set.has(k) ? set.delete(k) : set.add(k);
    show.notify.muted = [...set];
  }
  await db.put('shows', show);
  check({ refresh: false });
  return episodeNotifies(show, s, e);
}

// ---------- Events ----------

const atOf = (date) => new Date(`${date}T${notifyTime()}:00`);
const code = (s, e) => `S${s}E${e}`;

/**
 * Release events of a followed title: [{ key, itemId, type, date, at, title, text, href, poster }].
 * Episodes on the same day (a whole season dropping at once) are one event.
 */
export function eventsOf(item) {
  if (!item.notify) return [];
  const base = { itemId: item.id, type: item.type, title: item.title, poster: item.poster || null, href: `#/${item.type}/${item.id}` };
  if (item.type === 'movie') {
    const date = releaseOf(item);
    return date ? [{ ...base, key: `${item.id}:release:${date}`, date, at: atOf(date), text: 'Out today' }] : [];
  }
  const byDate = new Map();
  for (const s of item.seasons || []) {
    for (const e of s.episodes) {
      if (!e.airdate || !episodeNotifies(item, s.number, e.number)) continue;
      if (!byDate.has(e.airdate)) byDate.set(e.airdate, []);
      byDate.get(e.airdate).push({ season: s.number, number: e.number, title: e.title });
    }
  }
  return [...byDate.entries()].map(([date, eps]) => {
    eps.sort((a, b) => a.season - b.season || a.number - b.number);
    const first = eps[0];
    let text;
    if (eps.length > 1) {
      const whole = eps.every((x) => x.season === first.season);
      text = first.number === 1 && whole ? `Season ${first.season} is out: ${eps.length} episodes` : `${eps.length} new episodes: ${code(first.season, first.number)}–${code(eps.at(-1).season, eps.at(-1).number)}`;
    } else {
      text = `${first.number === 1 ? `Season ${first.season} premiere` : 'New episode'}: ${code(first.season, first.number)}${first.title && !/^episode \d+$/i.test(first.title) ? ` · ${first.title}` : ''}`;
    }
    return { ...base, key: `${item.id}:${date}:${eps.map((x) => epKey(x.season, x.number)).join(',')}`, date, at: atOf(date), text, episodes: eps.length };
  });
}

async function followed() {
  const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
  return [...movies, ...shows].filter((x) => x.notify);
}

/** Everything still to come for what you follow, soonest first, plus followed movies with no date yet. */
export async function upcoming() {
  const items = await followed();
  const now = Date.now();
  const events = items.flatMap(eventsOf).filter((e) => e.at.getTime() > now).sort((a, b) => a.at - b.at);
  const undated = items.filter((x) => x.type === 'movie' && !releaseOf(x)).map((x) => ({ itemId: x.id, type: 'movie', title: x.title, poster: x.poster, href: `#/movie/${x.id}`, date: '', text: 'Release date not announced yet' }));
  const waiting = items.filter((x) => x.type === 'show' && !eventsOf(x).some((e) => e.at.getTime() > now))
    .map((x) => ({ itemId: x.id, type: 'show', title: x.title, poster: x.poster, href: `#/show/${x.id}`, date: '', text: x.notify.mode === 'picked' ? 'No picked episodes left: tap a bell in its episode list' : 'No new episodes announced yet' }));
  return { events, waiting: [...undated, ...waiting] };
}

// ---------- Inbox ----------

export const inbox = () => read(INBOX_KEY, []);
export const unreadCount = () => inbox().filter((x) => !x.read).length;

/** Put something in the inbox, once per `key`. False if it's been there already. */
export function addToInbox(entry) {
  const delivered = read(DELIVERED_KEY, []);
  const box = inbox();
  if (delivered.includes(entry.key) || box.some((x) => x.key === entry.key)) return false;
  write(INBOX_KEY, [{ ...entry, read: false }, ...box].sort((a, b) => b.at.localeCompare(a.at)).slice(0, INBOX_MAX));
  write(DELIVERED_KEY, [...delivered, entry.key].slice(-2000));
  changed();
  return true;
}

export function markRead(key) {
  write(INBOX_KEY, inbox().map((x) => (!key || x.key === key ? { ...x, read: true } : x)));
  changed();
}

export function clearInbox() {
  write(INBOX_KEY, []);
  changed();
}

// ---------- Phone notifications (Android app) ----------

export async function permission() {
  if (!isNative) return 'unsupported';
  try { return (await call('LocalNotifications', 'checkPermissions')).display; } catch { return 'unsupported'; }
}

/** Ask once for permission to show notifications (Android 13+). Resolves the state. */
export async function ensurePermission() {
  if (!isNative) return 'unsupported';
  let state = await permission();
  if (state === 'prompt' || state === 'prompt-with-rationale') {
    try { state = (await call('LocalNotifications', 'requestPermissions')).display; } catch { /* ignore */ }
  }
  if (state === 'granted') await setupChannel();
  return state;
}

let channelReady = false;
async function setupChannel() {
  if (channelReady) return;
  try {
    await call('LocalNotifications', 'createChannel', {
      id: CHANNEL, name: 'New releases', description: 'Movies coming out and new episodes of shows you follow', importance: 4, visibility: 1, lights: true, vibration: true,
    });
    channelReady = true;
  } catch { /* older Android: no channels */ }
}

/** A stable 31-bit id for an event (Android needs ints). */
function idOf(key) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  return Math.abs(h) || 1;
}

async function schedulePhone(items) {
  if (!isNative || (await permission()) !== 'granted') return;
  await setupChannel();
  const now = Date.now();
  const until = now + SCHEDULE_DAYS * 864e5;
  const events = items.flatMap(eventsOf).filter((e) => e.at.getTime() > now + 60e3 && e.at.getTime() < until);
  const wanted = new Map(events.map((e) => [idOf(e.key), e]));
  const before = read(SCHEDULED_KEY, []);
  const stale = before.filter((id) => !wanted.has(id));
  try {
    if (stale.length) await call('LocalNotifications', 'cancel', { notifications: stale.map((id) => ({ id })) });
    const fresh = [...wanted.entries()].filter(([id]) => !before.includes(id));
    if (fresh.length) {
      await call('LocalNotifications', 'schedule', {
        notifications: fresh.map(([id, e]) => ({
          id,
          title: e.title,
          body: e.text,
          channelId: CHANNEL,
          smallIcon: 'ic_stat_notify',
          largeIcon: 'notif_logo',
          iconColor: '#7A9A00',
          autoCancel: true,
          group: 'releases',
          schedule: { at: e.at.toISOString(), allowWhileIdle: true, isExactNotification: false },
          extra: { href: e.href, key: e.key },
        })),
      });
    }
    write(SCHEDULED_KEY, [...wanted.keys()]);
  } catch (err) {
    console.warn('Scheduling notifications failed', err);
  }
}

/**
 * A test notification: an entry in the inbox and, in the Android app, a
 * real phone notification a few seconds later (time to close the app).
 * Resolves 'sent' | 'inbox-only' | 'denied'.
 */
export async function sendTest(delaySeconds = 5) {
  const key = `test:${Date.now()}`;
  const at = new Date(Date.now() + delaySeconds * 1000);
  const box = inbox();
  box.unshift({ key, at: new Date().toISOString(), title: 'Test notification', text: 'Release notifications work: new episodes and movies you follow show up like this.', href: '#/notifications', poster: null, type: 'movie', read: false });
  write(INBOX_KEY, box.slice(0, INBOX_MAX));
  changed();
  if (!isNative) return 'inbox-only';
  if ((await ensurePermission()) !== 'granted') return 'denied';
  await call('LocalNotifications', 'schedule', {
    notifications: [{
      id: idOf(key),
      title: 'Watchlistd',
      body: 'Test notification: release alerts work. New episodes and movies you follow arrive like this.',
      channelId: CHANNEL,
      smallIcon: 'ic_stat_notify',
      largeIcon: 'notif_logo',
      iconColor: '#7A9A00',
      autoCancel: true,
      schedule: { at: at.toISOString(), allowWhileIdle: true, isExactNotification: false },
      extra: { href: '#/notifications', key },
    }],
  });
  return 'sent';
}

/** Tapping a phone notification opens the title (and marks it read). */
export function setupNotificationTaps() {
  if (!isNative) return;
  cap.addListener('LocalNotifications', 'localNotificationActionPerformed', (e) => {
    const extra = e?.notification?.extra || {};
    check({ refresh: false }).then(() => { if (extra.key) markRead(extra.key); });
    if (extra.href) location.hash = extra.href;
  });
}

// ---------- The check ----------

let running = null;

/**
 * Re-check followed titles: refresh their dates when due (online), move
 * whatever came out into the inbox, and schedule upcoming phone
 * notifications. Runs at start-up, when the app comes back and after changes.
 * Resolves the number of new inbox entries.
 */
export function check({ refresh = true } = {}) {
  if (running) return running.then(() => (refresh ? 0 : check({ refresh })));
  running = (async () => {
    let items = await followed();
    if (refresh && navigator.onLine) {
      for (const item of items) {
        if (!item.sourceId || (!hasTmdb() && !item.sourceId.startsWith('tvmaze:')) || (item.detailsFetchedAt && Date.now() - Date.parse(item.detailsFetchedAt) < REFRESH_MS)) continue;
        try { item.type === 'movie' ? await refreshMovie(item) : await refreshShow(item); } catch { /* try again next time */ }
      }
      items = await followed();
    }
    const now = Date.now();
    const delivered = new Set(read(DELIVERED_KEY, []));
    // Same title and day: already told, even if its episodes were renumbered since.
    const told = new Set([...delivered].map((k) => k.split(':').slice(0, 2).join(':')));
    const box = inbox();
    let added = 0;
    for (const e of items.flatMap((item) => eventsOf(item).filter((ev) => ev.at.getTime() <= now && ev.at.getTime() >= Date.parse(item.notify.since) - 864e5 * 0.5))) {
      if (delivered.has(e.key) || (e.type === 'show' && told.has(`${e.itemId}:${e.date}`))) continue;
      // Don't flood the inbox with old releases (e.g. after a long time away).
      if (now - e.at.getTime() < 21 * 864e5) {
        box.unshift({ key: e.key, at: e.at.toISOString(), title: e.title, text: e.text, href: e.href, poster: e.poster, type: e.type, read: false });
        added++;
      }
      delivered.add(e.key);
    }
    if (added) write(INBOX_KEY, box.sort((a, b) => b.at.localeCompare(a.at)).slice(0, INBOX_MAX));
    write(DELIVERED_KEY, [...delivered].slice(-2000));
    await schedulePhone(items);
    changed();
    return added;
  })().finally(() => { running = null; });
  return running;
}

/** Start checking: now, when the app comes back to the front, and every few hours while open. */
export function startNotifications() {
  setupNotificationTaps();
  const run = () => check().catch((err) => console.warn('Notification check failed', err));
  setTimeout(run, 2500);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') run(); });
  window.addEventListener('online', run);
  setInterval(run, 3 * 3600e3);
  // Following changed on another device.
  window.addEventListener('sync-pulled', () => check({ refresh: false }));
}
