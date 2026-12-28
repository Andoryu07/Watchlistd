// Bits that only run inside the Android app (Capacitor). The native bridge
// injects `window.Capacitor`; plugins are called through it directly, so the
// web app keeps working without a bundler. Everything here is a no-op in a
// normal browser.

const cap = typeof window !== 'undefined' ? window.Capacitor : null;
export const isNative = Boolean(cap?.isNativePlatform?.());

const call = (plugin, method, options = {}) => cap.nativePromise(plugin, method, options);

if (isNative) document.documentElement.classList.add('native');

/** Dark status/navigation bar icons on light themes, light icons on dark ones. */
export function syncSystemBars(dark) {
  if (!isNative) return;
  call('SystemBars', 'setStyle', { style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
}

/**
 * Hardware back button: close an open sheet first, then go back a page,
 * then return to the library, and only leave the app from there.
 */
export function setupBackButton({ home = '#/library' } = {}) {
  if (!isNative) return;
  cap.addListener('App', 'backButton', () => {
    if (document.querySelector('.sheet-backdrop')) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return;
    }
    const back = document.getElementById('back-btn');
    if (back && !back.hidden) back.click();
    else if (location.hash !== home) location.hash = home;
    else call('App', 'minimizeApp').catch(() => {});
  });
}

/**
 * Android's WebView can't "download" a file, so it's written to the app's
 * cache and handed to the share sheet (save to Files, Drive, email, ...).
 */
export async function shareFile(name, text, title = name) {
  const { uri } = await call('Filesystem', 'writeFile', {
    path: name, data: text, directory: 'CACHE', encoding: 'utf8',
  });
  try {
    await call('Share', 'share', { title, files: [uri], dialogTitle: title });
  } catch (err) {
    // Closing the share sheet without picking anything isn't an error.
    if (/cancel/i.test(err?.message || '')) {
      const abort = new Error('Share cancelled');
      abort.name = 'AbortError';
      throw abort;
    }
    throw err;
  }
}

const BACKUP_DIR = 'Watchlistd';
const KEEP_FILES = 14;

/**
 * Silent daily backup: write the file to Documents/Watchlistd on the phone
 * and keep the newest two weeks of them. Throws if storage isn't writable
 * (the caller then falls back to a reminder).
 */
export async function saveToDocuments(name, text) {
  await call('Filesystem', 'writeFile', {
    path: `${BACKUP_DIR}/${name}`, data: text, directory: 'DOCUMENTS', encoding: 'utf8', recursive: true,
  });
  try {
    const { files } = await call('Filesystem', 'readdir', { path: BACKUP_DIR, directory: 'DOCUMENTS' });
    const backups = files.map((f) => (typeof f === 'string' ? f : f.name))
      .filter((n) => /^(watchlistd|movies-tv)-backup-.*\.json$/.test(n)).sort().reverse();
    for (const old of backups.slice(KEEP_FILES)) {
      await call('Filesystem', 'deleteFile', { path: `${BACKUP_DIR}/${old}`, directory: 'DOCUMENTS' }).catch(() => {});
    }
  } catch { /* pruning is best-effort */ }
}


// ---------- Home screen shortcuts ----------

const SHORTCUT_PAGES = ['search', 'diary', 'watchlist', 'library', 'settings', 'planner'];

/** "watchlistd://open/search" -> "#/search" (or null for anything else). */
export function shortcutTarget(url) {
  const m = /^watchlistd:\/\/open\/(\w+)(?:\/([\w-]+))?/.exec(url || '');
  if (!m || !SHORTCUT_PAGES.includes(m[1])) return null;
  return m[1] === 'planner' && m[2] ? `#/planner/${m[2]}` : `#/${m[1]}`; // from a notification: that movie in front
}

function openShortcut(url) {
  const hash = shortcutTarget(url);
  if (!hash) return;
  if (location.hash !== hash) location.hash = hash;
  // Search: put the cursor in the box so the keyboard comes up.
  if (hash === '#/search') {
    let tries = 0;
    const focus = () => {
      const q = document.getElementById('q');
      if (q) { q.focus(); q.select?.(); } else if (tries++ < 20) setTimeout(focus, 100);
    };
    setTimeout(focus, 250);
  }
}

/**
 * Long-press shortcuts on the app icon (Search, Diary, Watchlist) open the
 * app with watchlistd://open/<page>: when the app was closed it's the launch
 * link, when it's already open Android sends it as an "appUrlOpen" event.
 */
export function setupShortcuts() {
  if (!isNative) return;
  call('App', 'getLaunchUrl').then((r) => openShortcut(r?.url)).catch(() => {});
  cap.addListener('App', 'appUrlOpen', (e) => openShortcut(e?.url));
}
