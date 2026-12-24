// App updates.
//
// Android app: looks for a newer release on GitHub, then either offers it in
// a window or, with automatic updates on, downloads it over Wi-Fi and lets it
// install once you've left the app (android/.../AppUpdatePlugin.java).
// Website: the browser fetches new versions by itself; what's left is loading
// them, after asking or (automatic) while the page is in the background.

import { openSheet, toast, icons } from './ui.js';
import { esc } from './utils.js';

const LATEST = 'https://api.github.com/repos/Andoryu07/Watchlistd/releases/latest';
export const RELEASES_PAGE = 'https://github.com/Andoryu07/Watchlistd/releases/latest';
const AUTO_KEY = 'updates-auto';
const CHECKED_KEY = 'updates-checked';
const LATER_KEY = 'updates-later';
const SEEN_KEY = 'updates-version';
const CHECK_MS = 6 * 3600e3;
const LATER_MS = 24 * 3600e3;

const cap = typeof window !== 'undefined' ? window.Capacitor : null;
const isNative = Boolean(cap?.isNativePlatform?.());
const call = (method, options = {}) => cap.nativePromise('AppUpdate', method, options);
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

export const autoUpdate = () => get(AUTO_KEY) === '1';
export function setAutoUpdate(on) {
  set(AUTO_KEY, on ? '1' : '0');
  if (!on) return;
  allowInstalls().then((ok) => { if (ok) return check(); return undefined; }).catch(() => {});
}

/** Android's one-time "Allow from this source" switch; opens it when it's still off. */
async function allowInstalls() {
  if (!isNative || (await call('info')).allowed) return true;
  toast('Switch on “Allow from this source” so Watchlistd can install its updates');
  await call('openSettings');
  return false;
}

/** Is version `a` ("1.0.33") newer than `b`? */
export function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => String(v || '').replace(/^v/, '').split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

/** The changes listed under "What's new" in a release's text. */
export function changesIn(body) {
  const part = (body || '').split(/^#+ *What's new.*$/im)[1] || '';
  return part.split(/^#/m)[0].split('\n').map((l) => /^[-*] +(.+)/.exec(l.trim())?.[1]).filter(Boolean);
}

/** The installed version, for Settings: "1.0.33" in the app, the website's build number otherwise. */
export async function currentVersion() {
  if (isNative) return (await call('info')).version;
  const name = 'caches' in window ? (await caches.keys()).find((k) => k.startsWith('app-v')) : null;
  return name ? `build ${name.slice(5)}` : '';
}

async function latestRelease() {
  const res = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
  if (!res.ok) throw new Error(`GitHub didn't answer (${res.status})`);
  const r = await res.json();
  const apk = r.assets?.find((a) => a.name.endsWith('.apk'));
  if (!apk) return null; // still being published
  return { version: r.tag_name.replace(/^v/, ''), url: apk.browser_download_url, sha256: (apk.digest || '').replace(/^sha256:/, ''), size: apk.size, changes: changesIn(r.body) };
}

// ---------- The window ----------

function updateWindow({ title, sub, changes = [], action }) {
  if (document.querySelector('.update-sheet')) return undefined;
  return openSheet((sheet, close) => {
    sheet.classList.add('update-sheet');
    sheet.insertAdjacentHTML('beforeend', `
      <h2>${esc(title)}</h2>
      <p class="sheet-sub">${esc(sub)}</p>
      ${changes.length ? `<p class="mono-label">What's new</p><ul class="update-changes">${changes.slice(0, 8).map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
      <label class="check"><input type="checkbox" id="up-auto" ${autoUpdate() ? 'checked' : ''}> Update automatically from now on</label>
      <div class="progress update-progress" id="up-progress" hidden><i></i></div>
      <p class="small update-note" id="up-note" hidden></p>
      <button class="btn btn-primary btn-block" id="up-go">${icons.download} Update now</button>
      <button class="btn btn-ghost btn-block" id="up-later">Later</button>`);
    const $ = (s) => sheet.querySelector(s);
    $('#up-auto').onchange = (e) => set(AUTO_KEY, e.target.checked ? '1' : '0');
    $('#up-later').onclick = () => close('later');
    $('#up-go').onclick = async () => {
      const note = (text) => { $('#up-note').hidden = !text; $('#up-note').textContent = text; };
      $('#up-go').disabled = true;
      try {
        await action({ note, progress: (p) => { $('#up-progress').hidden = false; $('#up-progress i').style.width = `${p}%`; } });
      } catch (err) {
        note(err.message);
        $('#up-progress').hidden = true;
      }
      $('#up-go').disabled = false;
    };
  });
}

// ---------- Android ----------

let onProgress = null;
let onFailed = null;

async function installFlow(release, { note, progress }) {
  if (!(await call('info')).allowed) {
    note('Android needs your OK first: switch on “Allow from this source” for Watchlistd, come back and tap Update now again.');
    await call('openSettings');
    return;
  }
  onProgress = progress;
  onFailed = (message) => note(message === 'cancelled' ? 'Not installed. Tap Update now to try again.' : `The update didn't install: ${message}`);
  note('Downloading…');
  progress(0);
  await call('download', { url: release.url, sha256: release.sha256 });
  note('Installing. Watchlistd closes when it\'s done: just open it again.');
  await call('install');
}

async function checkApp(manual) {
  const [info, release] = await Promise.all([call('info'), latestRelease()]);
  set(CHECKED_KEY, String(Date.now()));
  if (!release || !isNewer(release.version, info.version)) return 'current';
  if (autoUpdate() && !manual) {
    if (info.metered) return 'waiting'; // for Wi-Fi
    await call('download', { url: release.url, sha256: release.sha256 });
    if (info.silent) {
      await call('install', { whenIdle: true });
      return 'installing';
    }
  } else if (!manual) {
    const [version, at] = (get(LATER_KEY) || '').split('|');
    if (version === release.version && Date.now() - Number(at) < LATER_MS) return 'later';
  }
  updateWindow({
    title: 'New version available',
    sub: `Watchlistd ${release.version} · you have ${info.version} · ${(release.size / 1e6).toFixed(1)} MB`,
    changes: release.changes,
    action: (ui) => installFlow(release, ui),
  })?.then(() => set(LATER_KEY, `${release.version}|${Date.now()}`));
  return 'offered';
}

// ---------- Website ----------

let ready = false; // a new version is downloaded, this page still runs the old one
const busy = () => Boolean(document.querySelector('.sheet-backdrop') || document.activeElement?.matches('input, textarea, select'));

function offerReload() {
  updateWindow({ title: 'New version available', sub: 'It\'s downloaded already; updating only reloads the page.', action: () => location.reload() });
}

function webUpdateReady() {
  ready = true;
  if (!autoUpdate()) offerReload();
  else if (document.visibilityState === 'hidden' && !busy()) location.reload();
}

async function checkWeb(manual) {
  if (ready) { if (manual) offerReload(); return 'offered'; }
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) return 'current';
  await reg.update();
  set(CHECKED_KEY, String(Date.now()));
  return reg.installing || reg.waiting ? 'installing' : 'current';
}

// ---------- Both ----------

/** Look for an update. `manual`: asked for in Settings, so always show what's found. */
export const check = ({ manual = false } = {}) => (isNative ? checkApp(manual) : checkWeb(manual));

export function startUpdates() {
  if (isNative) {
    cap.addListener('AppUpdate', 'progress', (e) => onProgress?.(e.percent));
    cap.addListener('AppUpdate', 'failed', (e) => onFailed?.(e.message));
    currentVersion().then((v) => {
      const before = get(SEEN_KEY);
      if (before && before !== v) toast(`Updated to version ${v}`);
      set(SEEN_KEY, v);
    }).catch(() => {});
  } else if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) webUpdateReady(); });
    document.addEventListener('visibilitychange', () => {
      if (ready && autoUpdate() && document.visibilityState === 'hidden' && !busy()) location.reload();
    });
  }
  const due = () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - Number(get(CHECKED_KEY) || 0) < CHECK_MS) return;
    check().catch((err) => console.warn('Update check failed', err));
  };
  setTimeout(due, 4000);
  document.addEventListener('visibilitychange', due);
}
