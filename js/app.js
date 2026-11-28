// App entry point: hash router and view lifecycle.

import { setTopbar, emptyState, icons, showBanner, toast } from './ui.js';
import { runDailyBackup, exportToFile, snoozeReminder } from './backup.js';
import { requestPersistence } from './db.js';

/**
 * Route table. Each entry maps a hash pattern to a lazily imported view
 * module exposing `render(root, params)`; `render` may return a cleanup fn.
 */
const routes = [
  { pattern: /^\/library$/, tab: 'library', load: () => import('./views/library.js') },
  { pattern: /^\/movie\/([\w-]+)$/, tab: 'library', load: () => import('./views/movie.js') },
  { pattern: /^\/show\/([\w-]+)$/, tab: 'library', load: () => import('./views/show.js') },
  { pattern: /^\/diary$/, tab: 'diary', load: () => import('./views/diary.js') },
  { pattern: /^\/search$/, tab: 'search', load: () => import('./views/search.js') },
  { pattern: /^\/watchlist$/, tab: 'watchlist', load: () => import('./views/watchlist.js') },
  { pattern: /^\/settings$/, tab: 'settings', load: () => import('./views/settings.js') },
];

const DEFAULT_ROUTE = '#/library';
const root = document.getElementById('view');
let cleanup = null;
let depth = 0; // in-app navigation depth, used by the back button
let renderToken = 0;

function placeholder(rootEl, tab) {
  setTopbar({ title: tab[0].toUpperCase() + tab.slice(1) });
  rootEl.innerHTML = emptyState({ icon: icons.film, title: 'Coming soon' });
}

async function router() {
  const path = location.hash.replace(/^#/, '') || '';
  const match = routes.map((r) => ({ r, m: path.match(r.pattern) })).find((x) => x.m);
  if (!match) {
    location.replace(DEFAULT_ROUTE);
    return;
  }

  const token = ++renderToken;
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;

  document.querySelectorAll('.tabbar a').forEach((a) => {
    a.classList.toggle('active', a.dataset.tab === match.r.tab);
  });

  window.scrollTo(0, 0);
  root.innerHTML = '';

  if (!match.r.load) {
    placeholder(root, match.r.tab);
    return;
  }

  try {
    const mod = await match.r.load();
    if (token !== renderToken) return; // a newer navigation happened meanwhile
    const params = match.m.slice(1).map(decodeURIComponent);
    cleanup = await mod.render(root, ...params);
    onScroll();
  } catch (err) {
    console.error(err);
    root.innerHTML = emptyState({ title: 'Something went wrong', text: String(err.message || err) });
  }
}

function onScroll() {
  const y = window.scrollY;
  document.body.classList.toggle('scrolled', y > 4);
  document.body.classList.toggle('scrolled-far', y > 170);
}
window.addEventListener('scroll', onScroll, { passive: true });

window.addEventListener('hashchange', () => { depth++; router(); });

document.getElementById('back-btn').addEventListener('click', () => {
  if (depth > 0) {
    depth -= 2; // the back navigation itself increments depth again
    history.back();
  } else {
    location.replace(DEFAULT_ROUTE);
  }
});

if (!location.hash) location.replace(DEFAULT_ROUTE);
router();
requestPersistence();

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
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW registration failed', err));
  });
}
