// App entry point: hash router and view lifecycle.

import { setTopbar, emptyState, icons, showBanner, toast } from './ui.js';
import { runDailyBackup, exportToFile, snoozeReminder } from './backup.js';
import { requestPersistence } from './db.js';
import { syncPending, refreshLibrary } from './media.js';
import { refreshIfDue as refreshCatalog } from './catalog.js';
import { applyTheme } from './theme.js';
import { isNative, setupBackButton, setupShortcuts } from './native.js';
import { setupTabSwipes, slideIn } from './swipe.js';
import { withTransition, tagPoster, moveTabIndicator, markLoadedImages } from './motion.js';

/**
 * Route table. Each entry maps a hash pattern to a lazily imported view
 * module exposing `render(root, params)`; `render` may return a cleanup fn.
 */
const routes = [
  { pattern: /^\/library$/, tab: 'library', load: () => import('./views/library.js') },
  { pattern: /^\/notifications$/, tab: 'library', load: () => import('./views/notifications.js') },
  { pattern: /^\/movie\/([\w:-]+)$/, tab: 'library', load: () => import('./views/movie.js') },
  { pattern: /^\/show\/([\w:-]+)$/, tab: 'library', load: () => import('./views/show.js') },
  { pattern: /^\/diary$/, tab: 'diary', load: () => import('./views/diary.js') },
  { pattern: /^\/search$/, tab: 'search', load: () => import('./views/search.js') },
  { pattern: /^\/watchlist$/, tab: 'watchlist', load: () => import('./views/watchlist.js') },
  { pattern: /^\/planner\/([\w-]+)$/, tab: 'watchlist', load: () => import('./views/planner.js') },
  { pattern: /^\/planner$/, tab: 'watchlist', load: () => import('./views/planner.js') },
  { pattern: /^\/settings$/, tab: 'settings', load: () => import('./views/settings.js') },
  { pattern: /^\/settings\/(\w+)$/, tab: 'settings', load: () => import('./views/settings.js') },
  { pattern: /^\/stats$/, tab: null, load: () => import('./views/stats.js') },
  { pattern: /^\/person\/([\w:-]+)$/, tab: null, load: () => import('./views/person.js') },
  { pattern: /^\/genre\/(movie|show)\/([^/]+)$/, tab: null, load: () => import('./views/genre.js') },
  { pattern: /^\/achievements$/, tab: null, load: () => import('./views/achievements.js') },
  { pattern: /^\/wrapped$/, tab: null, load: () => import('./views/wrapped.js') },
  { pattern: /^\/wrapped\/(\d{4})$/, tab: null, load: () => import('./views/wrapped.js') },
  { pattern: /^\/lists$/, tab: 'diary', load: () => import('./views/lists.js') },
  { pattern: /^\/sync\/([A-Za-z0-9_-]+)$/, tab: 'settings', load: () => import('./views/syncsetup.js') },
  { pattern: /^\/list\/([\w:%-]+)$/, tab: 'diary', load: () => import('./views/list.js') },
  { pattern: /^\/import\/letterboxd$/, tab: 'settings', load: () => import('./views/import.js') },
];

const DEFAULT_ROUTE = '#/library';
const root = document.getElementById('view');
let cleanup = null;
let renderToken = 0;
const stack = []; // in-app history of hashes, used for direction + back button
const scrollPositions = new Map();
let currentHash = null;

function placeholder(rootEl, tab) {
  setTopbar({ title: tab[0].toUpperCase() + tab.slice(1) });
  rootEl.innerHTML = emptyState({ icon: icons.film, title: 'Coming soon' });
}

const depthOf = (h) => (/^#\/(movie\/|show\/|person\/|genre\/|import\/|stats|achievements|planner)/.test(h) ? 1 : 0);

let swipeFrom = 0; // set by a swipe between tabs: +1 = next tab comes in from the right

/** Work out how we got here: 'forward', 'back', 'tab' or 'none' (first load). */
function navDirection(hash) {
  const prev = stack.at(-1);
  if (swipeFrom) {
    const from = swipeFrom;
    swipeFrom = 0;
    stack.push(hash);
    return { direction: 'swipe', restore: false, from };
  }
  const returning = stack.length >= 2 && stack[stack.length - 2] === hash;
  if (returning) stack.pop();
  else stack.push(hash);
  if (!prev) return { direction: 'none', restore: false };
  const d = depthOf(hash) - depthOf(prev);
  // Between detail pages (title → actor → title…) slide forward, or back when returning.
  const sideways = depthOf(hash) > 0 ? (returning ? 'back' : 'forward') : 'tab';
  return { direction: d > 0 ? 'forward' : d < 0 ? 'back' : sideways, restore: returning };
}

/**
 * Render the current route. `refresh` re-renders the page you're on in
 * place (after a sync brought in changes), keeping the scroll position.
 */
async function router({ refresh = false } = {}) {
  const hash = location.hash || '';
  const path = hash.replace(/^#/, '');
  const match = routes.map((r) => ({ r, m: path.match(r.pattern) })).find((x) => x.m);
  if (!match) {
    location.replace(DEFAULT_ROUTE);
    return;
  }
  if (hash === currentHash && !refresh) return;

  if (currentHash) scrollPositions.set(currentHash, window.scrollY);
  const prevHash = refresh ? null : currentHash;
  currentHash = hash;
  const { direction, restore, from } = refresh ? { direction: 'refresh', restore: true } : navDirection(hash);
  const token = ++renderToken;

  const update = async () => {
    if (typeof cleanup === 'function') cleanup();
    cleanup = null;

    document.querySelectorAll('.tabbar a').forEach((a) => {
      a.classList.toggle('active', a.dataset.tab === match.r.tab);
    });
    moveTabIndicator();
    root.innerHTML = '';

    try {
      if (!match.r.load) {
        placeholder(root, match.r.tab);
      } else {
        const mod = await match.r.load();
        if (token !== renderToken) return; // a newer navigation happened meanwhile
        const params = match.m.slice(1).map(decodeURIComponent);
        cleanup = await mod.render(root, ...params);
      }
    } catch (err) {
      console.error(err);
      root.innerHTML = emptyState({ title: 'Something went wrong', text: String(err.message || err) });
    }

    const target = restore ? scrollPositions.get(hash) || 0 : 0;
    window.scrollTo(0, target);
    // Long lists render in batches: keep nudging until the old position fits.
    if (target) {
      let tries = 0;
      const again = () => {
        if (currentHash !== hash || Math.abs(window.scrollY - target) < 3 || tries++ > 25) return;
        window.scrollTo(0, target);
        setTimeout(again, 60);
      };
      setTimeout(again, 60);
    }
    markLoadedImages(root);
    root.classList.toggle('no-stagger', restore);

    // Coming back from a title: let its poster morph back into the list.
    const fromId = prevHash && prevHash.match(/^#\/(?:movie|show)\/([\w-]+)/)?.[1];
    if (direction === 'back' && fromId) {
      const target = root.querySelector(`[data-id="${fromId}"] .poster`);
      if (target && target.getBoundingClientRect().top < window.innerHeight) tagPoster(target);
    }
    onScroll();
  };

  if (direction === 'refresh') await update();
  else if (direction === 'swipe') {
    // The swipe already moved the old page out; render, then slide the new one in.
    await update();
    slideIn(root, from);
  }
  else await withTransition(update, direction === 'none' ? 'tab' : direction);
}

/**
 * Title pages show a see-through top bar over the backdrop. It turns solid
 * only once the backdrop has scrolled away under it, which depends on how
 * tall the backdrop is (much taller on desktop than on a phone).
 */
function solidAt() {
  const hero = document.querySelector('.hero');
  if (!document.body.classList.contains('overlay-top') || !hero) return 170;
  // offsetHeight ignores the parallax transform on the backdrop.
  const backdrop = hero.querySelector('.hero-backdrop');
  const top = hero.getBoundingClientRect().top + window.scrollY;
  const bar = document.getElementById('topbar')?.offsetHeight || 56;
  return Math.max(60, top + (backdrop?.offsetHeight || hero.offsetHeight) - bar);
}

function onScroll() {
  const y = window.scrollY;
  const solid = solidAt();
  document.body.classList.toggle('scrolled', y > 4);
  document.body.classList.toggle('scrolled-far', y > solid);
  // The backdrop scrolls slower than the page (parallax), so its dark bottom
  // edge used to linger under the top bar like a black strip before the bar
  // turned solid. It now fades out on the way, gone by the time the bar shows.
  if (document.body.classList.contains('overlay-top')) {
    document.documentElement.style.setProperty('--bd-fade', Math.max(0, Math.min(1, (solid - y) / 180)).toFixed(3));
  } else {
    // Don't carry the last page's fade over: the next backdrop would stay
    // invisible until you scroll.
    document.documentElement.style.removeProperty('--bd-fade');
  }
  document.documentElement.style.setProperty('--sy', String(Math.min(y, 600)));
}
window.addEventListener('scroll', onScroll, { passive: true });

// Typing into a search box that has slipped under the top bar brings it back.
document.addEventListener('input', (e) => {
  if (!e.target.matches?.('.view input[type="search"]')) return;
  const bar = document.getElementById('topbar').getBoundingClientRect().bottom;
  const top = e.target.closest('.search-box, .field')?.getBoundingClientRect().top ?? e.target.getBoundingClientRect().top;
  if (top < bar) window.scrollBy(0, top - bar - 12);
});

window.addEventListener('hashchange', () => router());

// "/" jumps to search from anywhere (when not typing in a field).
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.sheet-backdrop')) return;
  e.preventDefault();
  if (location.hash === '#/search') document.getElementById('q')?.focus();
  else {
    location.hash = '#/search';
    setTimeout(() => document.getElementById('q')?.focus(), 350);
  }
});

document.getElementById('back-btn').addEventListener('click', () => {
  if (stack.length >= 2) history.back();
  else location.replace(DEFAULT_ROUTE);
});

applyTheme();
setupBackButton({ home: DEFAULT_ROUTE });
setupTabSwipes(root, (hash, from) => {
  swipeFrom = from;
  location.hash = hash;
});
if (!location.hash) location.replace(DEFAULT_ROUTE);
router();
setupShortcuts();
requestPersistence();

// ---------- Sync between devices ----------
// Wrapped: once a year (from mid-December), say that the recap is ready.
if (new Date().getMonth() === 11 && new Date().getDate() >= 12 || new Date().getMonth() <= 1) {
  setTimeout(() => import('./wrapped.js').then(async (wr) => {
    const years = await wr.wrappedYears();
    const year = wr.defaultYear(years);
    const key = `wrapped-offered-${year}`;
    if (!years.includes(year) || localStorage.getItem(key) || location.hash.startsWith('#/wrapped')) return;
    localStorage.setItem(key, '1');
    showBanner({
      icon: icons.star,
      title: `Your ${year} Wrapped is ready`,
      text: 'Your year in movies & TV: hours, top titles, favourite faces and what kind of critic you are.',
      actions: [{ label: 'Later' }, { label: 'Show me', primary: true, run: () => { location.hash = `#/wrapped/${year}`; return true; } }],
    });
  }).catch(() => {}), 5000);
}

import('./updates.js').then((updates) => updates.startUpdates()).catch((err) => console.warn('Updates unavailable', err));

// Release notifications: check followed titles, fill the inbox, schedule phone notifications.
Promise.all([import('./notify.js'), import('./components/bell.js')]).then(([notify, bell]) => {
  notify.startNotifications();
  bell.updateBell();
}).catch((err) => console.warn('Notifications unavailable', err));

// Showtimes of planned movies at your cinemas
import('./cinemawatch.js').then((watch) => watch.startCinemaWatch()).catch((err) => console.warn('Showtime alerts unavailable', err));

import('./sync.js').then((sync) => {
  sync.startAutoSync();
  // Token about to expire (or expired): a reminder banner, at most once a day.
  const remind = () => {
    if (!sync.expiresSoon()) return;
    const today = new Date().toISOString().slice(0, 10);
    try { if (localStorage.getItem('sync-expiry-reminded') === today) return; } catch { /* ignore */ }
    const days = sync.daysLeft();
    showBanner({
      icon: icons.refresh,
      title: days < 0 ? 'Sync stopped: token expired' : 'Sync token expires soon',
      text: days < 0
        ? 'Your devices can\'t sync until you create a new GitHub token and replace the old one.'
        : `It expires ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}. Create a new one and replace it in Settings → Sync.`,
      actions: [
        { label: 'Later' },
        { label: 'Open Sync', primary: true, run: () => { location.hash = '#/settings/sync'; return true; } },
      ],
    });
    try { localStorage.setItem('sync-expiry-reminded', today); } catch { /* ignore */ }
  };
  window.addEventListener('sync-state', () => setTimeout(remind, 500));
  setTimeout(remind, 3000);
}).catch((err) => console.warn('Sync unavailable', err));
// Changes from another device: re-render the page in place, unless you're busy on it.
window.addEventListener('sync-pulled', (e) => {
  const busy = document.querySelector('.sheet-backdrop') || document.activeElement?.matches?.('input, textarea, select');
  if (!busy) router({ refresh: true });
  if (e.detail?.reason !== 'connect') toast(`Synced ${e.detail.pulled} change${e.detail.pulled === 1 ? '' : 's'} from your other devices`);
});

// ---------- Offline / back online ----------
function onConnectivity() {
  const offline = !navigator.onLine;
  document.body.classList.toggle('is-offline', offline);
  if (offline) return;
  // Titles added offline get their full details; the catalog gets new releases.
  syncPending().then((n) => { if (n) toast(`Updated ${n} title${n === 1 ? '' : 's'} added offline`); }).catch(() => {});
  refreshCatalog().catch(() => {});
  updateRatings();
}

// Scores from IMDb, TMDB and TVmaze for the whole library: when the app
// opens, comes back to the front (it can stay in memory for days) or hourly
// while it's open. Each run only takes the titles that are due.
let ratingsAt = 0;
async function updateRatings() {
  if (!navigator.onLine || Date.now() - ratingsAt < 3600e3) return;
  ratingsAt = Date.now();
  try {
    const { syncImdb } = await import('./imdb.js');
    const updated = await syncImdb() + await refreshLibrary();
    if (updated) window.dispatchEvent(new Event('ratings-updated')); // an open title page shows them
    // Show the new scores if you're looking at a list of titles
    const busy = document.querySelector('.sheet-backdrop') || document.activeElement?.matches?.('input, textarea, select');
    if (updated && !busy && /^#\/(library|watchlist|list\/|genre\/)/.test(location.hash)) router({ refresh: true });
  } catch (err) {
    console.warn('Updating ratings failed', err);
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') updateRatings(); });
setInterval(updateRatings, 15 * 60e3);
window.addEventListener('online', () => setTimeout(onConnectivity, 1500));
window.addEventListener('offline', onConnectivity);
document.body.classList.toggle('is-offline', !navigator.onLine);
setTimeout(onConnectivity, 4000);

// ---------- Achievement unlocks ----------
let achTimer = null;
async function checkAchievements() {
  try {
    const { checkNewUnlocks } = await import('./achievements.js');
    const fresh = await checkNewUnlocks();
    if (fresh.length) {
      const { showUnlock } = await import('./components/unlock.js');
      showUnlock(fresh);
    }
  } catch (err) {
    console.warn('Achievement check failed', err);
  }
}
// Re-check shortly after data changes (debounced: imports save thousands of records).
window.addEventListener('db-saved', () => {
  clearTimeout(achTimer);
  achTimer = setTimeout(checkAchievements, 1500);
});
setTimeout(checkAchievements, 2500);
window.addEventListener('achievements-check', () => setTimeout(checkAchievements, 300));

// ---------- Automatic daily backups ----------
function backupReminder() {
  showBanner({
    icon: icons.shield,
    title: 'Daily backup',
    text: 'Save today\'s backup file so your library is safe outside the browser.',
    actions: [
      { label: 'Later', run: () => snoozeReminder(12) },
      {
        label: 'Save file',
        primary: true,
        run: async () => {
          try {
            await exportToFile();
            toast('Backup saved');
          } catch (err) {
            if (err.name === 'AbortError') return false;
            toast(`Backup failed: ${err.message}`);
          }
          return true;
        },
      },
    ],
  });
}
const dailyBackup = () => runDailyBackup({ onReminder: backupReminder });
setTimeout(dailyBackup, 1500);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') dailyBackup(); });
setInterval(dailyBackup, 60 * 60 * 1000);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    // In the Android app the files ship inside the APK: the worker only caches images there.
    navigator.serviceWorker.register(isNative ? './sw.js?native=1' : './sw.js').catch((err) => console.warn('SW registration failed', err));
  });
}
