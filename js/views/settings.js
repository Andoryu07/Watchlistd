import { setTopbar, toast, icons, openSheet, confirmSheet, hideBanner } from '../ui.js';
import { esc, average, formatRating, formatDate, placeholderPosterHTML } from '../utils.js';
import { getTmdbKey, setTmdbKey, testTmdbKey } from '../api.js';
import * as db from '../db.js';
import { scoreHTML } from '../components/rating.js';
import { countUp, pop } from '../motion.js';
import { reviewCount } from '../letterboxd.js';
import { offlineCardHTML, bindOfflineCard } from '../components/offline.js';
import { syncCardHTML, bindSyncCard } from '../components/synccard.js';
import { isNative } from '../native.js';
import * as updates from '../updates.js';
import { THEMES, ACCENTS, getTheme, getAccent, setTheme, setAccent } from '../theme.js';
import {
  FILE_MODES, getFileMode, setFileMode, lastFileBackup, exportToFile, listSnapshots,
  createSnapshot, restoreSnapshot, deleteSnapshot, saveFile, backupFileName,
} from '../backup.js';

const SNAPSHOT_LABELS = {
  auto: 'Daily',
  manual: 'Manual',
  'before-import': 'Before import',
  'before-restore': 'Before restore',
  'before-delete': 'Before delete all',
};

function timeAgo(iso) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

function daysSince(iso) {
  if (!iso) return Infinity;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

// ---------- Collapsible sections ----------

const OPEN_KEY = 'settings-open';

/**
 * Every section folds away under its title (tap to open / close); which ones
 * are open is remembered. Stats start open, and the TMDB section opens by
 * itself while no API key is set.
 */
function bindSections(root, focus = null) {
  let open;
  try { open = new Set(JSON.parse(localStorage.getItem(OPEN_KEY)) || ['stats']); } catch { open = new Set(['stats']); }
  const forced = getTmdbKey() ? null : 'tmdb';
  if (focus && root.querySelector(`[data-sec="${focus}"]`)) {
    open.add(focus); // stays open when the page redraws itself
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...open])); } catch { /* ignore */ }
  }
  const sections = [...root.querySelectorAll('[data-sec]')];
  const decorate = () => {
    for (const sec of sections) {
      const title = sec.querySelector('.card-title');
      if (!title || title.dataset.toggle) continue;
      title.dataset.toggle = sec.dataset.sec;
      title.setAttribute('role', 'button');
      title.tabIndex = 0;
      title.setAttribute('aria-expanded', String(!sec.classList.contains('collapsed')));
    }
  };
  for (const sec of sections) {
    sec.classList.add('settings-section');
    sec.classList.toggle('collapsed', !(open.has(sec.dataset.sec) || sec.dataset.sec === forced || sec.dataset.sec === focus));
  }
  // Opened from a link like #/settings/offline: show that section.
  const target = focus && root.querySelector(`[data-sec="${focus}"]`);
  if (target) setTimeout(() => target.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80);
  decorate();
  // Some cards redraw themselves (sync, offline): give their new titles the toggle too.
  const watcher = new MutationObserver(decorate);
  sections.forEach((sec) => watcher.observe(sec, { childList: true }));
  window.addEventListener('hashchange', () => watcher.disconnect(), { once: true });

  const toggle = (title) => {
    const sec = title.closest('[data-sec]');
    const now = sec.classList.toggle('collapsed');
    title.setAttribute('aria-expanded', String(!now));
    if (now) open.delete(sec.dataset.sec);
    else open.add(sec.dataset.sec);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...open])); } catch { /* ignore */ }
    if (!now && sec.getBoundingClientRect().top < 60) sec.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  // Listen on the settings content (rebuilt with each render), not on the
  // page container, which outlives it and would collect duplicate listeners.
  const host = root.querySelector('.settings-cols') || root.firstElementChild;
  host.addEventListener('click', (e) => {
    const title = e.target.closest('[data-toggle]');
    if (title) toggle(title);
  });
  host.addEventListener('keydown', (e) => {
    const title = e.target.closest?.('[data-toggle]');
    if (title && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(title); }
  });
}

export async function render(root, section = null) {
  setTopbar({ title: 'Settings' });

  const [movies, shows, diary] = await Promise.all([db.getAll('movies'), db.getAll('shows'), db.getAll('diary')]);
  const episodes = shows.flatMap((s) => s.seasons.flatMap((x) => x.episodes));
  const ratedMovies = movies.filter((m) => m.rating !== null);
  const favorites = [...movies, ...shows].filter((x) => x.favorite).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const lastBackup = lastFileBackup();
  const lbPending = reviewCount();
  const snapshots = await listSnapshots();
  const fileMode = getFileMode();
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted().catch(() => false) : false;

  root.innerHTML = `
    <div class="settings-cols">
    <section class="card" data-sec="stats">
      <h2 class="card-title">Your stats</h2>
      <div class="stats-grid">
        <div><span class="big" data-count>${movies.filter((m) => m.watched || m.rating !== null).length}</span><span class="label">Movies watched</span></div>
        <div><span class="big" data-count>${shows.filter((s) => s.watched || s.rating !== null).length}</span><span class="label">Shows watched</span></div>
        <div><span class="big" data-count>${episodes.filter((e) => e.watched || e.rating !== null).length}</span><span class="label">Episodes seen</span></div>
        <div><span class="big" data-count>${diary.length}</span><span class="label">Diary entries</span></div>
        <div><span class="big">${scoreHTML(average(ratedMovies.map((m) => m.rating)))}</span><span class="label">Avg movie rating</span></div>
        <div><span class="big">${scoreHTML(average(episodes.map((e) => e.rating)))}</span><span class="label">Avg episode rating</span></div>
      </div>
      <div class="btn-row stats-links">
        <a class="btn stats-link" href="#/stats">${icons.chart} Stats</a>
        <a class="btn stats-link" href="#/achievements">${icons.trophy} Achievements</a>
      </div>
      ${favorites.length ? `
        <h3 class="label fav-head">Favorites</h3>
        <div class="fav-strip">
          ${favorites.map((f) => `
            <a href="#/${f.type}/${f.id}" class="fav-item" title="${esc(f.title)}">
              <div class="poster">${f.poster ? `<img src="${esc(f.poster)}" alt="" loading="lazy">` : placeholderPosterHTML(f.title, f.year)}</div>
              <span>${f.rating !== null ? formatRating(f.rating) : ''}</span>
            </a>`).join('')}
        </div>` : ''}
    </section>

    <section class="card" data-sec="appearance">
      <h2 class="card-title">Appearance</h2>
      <div class="field">
        <span class="label">Theme</span>
        <div class="segmented" id="theme" style="margin:0">
          ${Object.entries(THEMES).map(([k, v]) => `<button data-theme="${k}" class="${k === getTheme() ? 'active' : ''}">${v}</button>`).join('')}
        </div>
      </div>
      <div class="field" style="margin-bottom:0">
        <span class="label">Accent colour</span>
        <div class="swatches" id="accents">
          ${ACCENTS.map((c) => `<button class="swatch ${c.value === getAccent() ? 'active' : ''}" style="--c:${c.value}" data-accent="${c.value}" aria-label="${c.name}" title="${c.name}"></button>`).join('')}
        </div>
      </div>
    </section>

    <section class="card" data-sec="updates">
      <h2 class="card-title">${icons.download} Updates</h2>
      <p class="small">Installed: <b id="up-version">…</b></p>
      <label class="check"><input type="checkbox" id="auto-update" ${updates.autoUpdate() ? 'checked' : ''}> Update automatically</label>
      <p class="faint small">${isNative
        ? 'New versions download over Wi-Fi and install shortly after you leave the app. Android wants this allowed once, for Watchlistd as a source of apps (before Android 12 it also asks at every update). When this is off, a window tells you about new versions.'
        : 'New versions load by themselves while the page is in the background. When this is off, a window asks first.'}</p>
      <button class="btn" id="check-update">${icons.refresh} Check for updates</button>
    </section>

    ${syncCardHTML()}

    <section class="card" data-sec="backup">
      <h2 class="card-title">${icons.shield} Backup</h2>
      <p class="muted small">
        Your library lives on this device (and in your sync repository, if you've connected one
        above), so an outage anywhere can't touch it and the app keeps working offline.
        Backup files protect you if the browser's data is ever wiped or you switch phones.
      </p>
      <p class="small ${daysSince(lastBackup) > 7 && (movies.length || shows.length) ? 'warn' : 'faint'}">
        ${lastBackup ? `Last backup file: ${formatDate(lastBackup.slice(0, 10))} (${timeAgo(lastBackup)})` : 'No backup file saved yet.'}
      </p>
      <div class="btn-row">
        <button class="btn btn-primary" id="export">${icons.download} Save backup</button>
        <button class="btn" id="import">${icons.upload} Import</button>
      </div>
      <div class="field" style="margin-top:16px">
        <label for="file-mode">Daily backup file</label>
        <select id="file-mode">
          ${Object.entries(FILE_MODES).map(([k, v]) => `<option value="${k}" ${k === fileMode ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
        <span class="faint small">
          ${isNative
            ? 'Once every 24 hours the app saves a file to Documents/Watchlistd on your phone (the newest two weeks are kept), or shows a reminder you can tap to share it to Files, Google Drive or anywhere else.'
            : 'Once every 24 hours the app saves a file to your Downloads (where the browser allows it), or shows a reminder you can tap to save it to Files / iCloud Drive / Google Drive. On iPhone, pick “Remind me” — Safari doesn\'t allow silent downloads.'}
        </span>
      </div>
      <input type="file" id="import-file" accept="application/json,.json" hidden>
      <p class="faint small storage-note">
        ${isNative ? `${icons.check} The Android app keeps its own copy of your library — move data between it and the browser version with a backup file.` : persisted ? `${icons.check} Persistent storage granted — the browser won't clear it automatically.` : 'Tip: install the app to your home screen so the browser keeps your data.'}
      </p>
    </section>

    <section class="card" data-sec="letterboxd">
      <h2 class="card-title">${icons.upload} Import from Letterboxd</h2>
      <p class="muted small">Bring over your Letterboxd diary, ratings, reviews, watchlist and likes from its data export.</p>
      ${lbPending ? `<p class="warn small">${lbPending} imported film${lbPending === 1 ? ' needs' : 's need'} checking.</p>` : ''}
      <a class="btn btn-block" href="#/import/letterboxd">${lbPending ? 'Review imported films' : 'Import Letterboxd data'}</a>
    </section>

    <section class="card" data-sec="snapshots">
      <div class="card-head">
        <h2 class="card-title">${icons.clock} Automatic snapshots</h2>
        <button class="btn btn-sm" id="snap-now">${icons.plus} Now</button>
      </div>
      <p class="muted small">
        A copy of your library is kept inside the app every 24 hours (last 14 days), and before
        any import, restore or delete. Use these to undo mistakes.
      </p>
      ${snapshots.length ? `<ul class="snapshots">${snapshots.map((snap) => `
        <li data-snap="${snap.id}">
          <div class="snap-body">
            <div class="snap-title">${formatDate(snap.createdAt.slice(0, 10))} <span class="faint">${new Date(snap.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span></div>
            <div class="faint small">${SNAPSHOT_LABELS[snap.reason] || esc(snap.reason)} · ${snap.counts.movies} movies · ${snap.counts.shows} shows · ${snap.counts.diary} diary</div>
          </div>
          <button class="icon-btn" data-snap-act="menu" aria-label="Snapshot options">${icons.more}</button>
        </li>`).join('')}</ul>` : '<p class="faint small">No snapshots yet — the first one is made automatically once you have something in your library.</p>'}
    </section>

    ${offlineCardHTML()}

    <section class="card" data-sec="tmdb">
      <h2 class="card-title">Movie database (TMDB)</h2>
      <p class="muted small">
        Searching movies needs a free personal API key from
        <a class="link" href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">themoviedb.org</a>.
        TV shows can be searched without it (via TVmaze), and anything can be added manually.
        The key is stored only on this device.
      </p>
      <div class="field">
        <label for="tmdb-key">API key or read access token</label>
        <input id="tmdb-key" type="password" autocomplete="off" spellcheck="false" placeholder="Paste key here">
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" id="save-key">Save</button>
        <button class="btn" id="toggle-key">Show</button>
      </div>
    </section>

    <section class="card" data-sec="danger">
      <h2 class="card-title">Danger zone</h2>
      <button class="btn btn-danger btn-block" id="wipe">${icons.trash} Delete all data</button>
    </section>

    </div>
    <p class="faint small center app-footer">Watchlistd · your data stays on your own devices<br>
      Movie and show data from TMDB and TVmaze. IMDb ratings: information courtesy of
      <a class="link" href="https://www.imdb.com" target="_blank" rel="noopener">IMDb</a>, used with permission.</p>`;

  countUp(root);
  bindOfflineCard(root);
  bindSyncCard(root);
  bindSections(root, section);

  // ---------- Appearance ----------
  root.querySelector('#theme').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme]');
    if (!b) return;
    setTheme(b.dataset.theme);
    root.querySelectorAll('#theme button').forEach((x) => x.classList.toggle('active', x === b));
  });
  root.querySelector('#accents').addEventListener('click', (e) => {
    const b = e.target.closest('[data-accent]');
    if (!b) return;
    setAccent(b.dataset.accent);
    root.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('active', x === b));
    pop(b);
  });

  // ---------- TMDB key ----------
  const input = root.querySelector('#tmdb-key');
  input.value = getTmdbKey();

  root.querySelector('#toggle-key').onclick = (e) => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    e.currentTarget.textContent = show ? 'Hide' : 'Show';
  };

  root.querySelector('#save-key').onclick = async (e) => {
    const key = input.value.trim();
    if (!key) {
      setTmdbKey('');
      toast('API key removed');
      return;
    }
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Checking…';
    const ok = await testTmdbKey(key);
    btn.disabled = false;
    btn.textContent = 'Save';
    if (ok) {
      setTmdbKey(key);
      toast('API key saved');
    } else {
      toast('That key did not work');
    }
  };

  // ---------- Backup ----------
  root.querySelector('#export').onclick = async () => {
    try {
      await exportToFile();
      hideBanner();
      toast('Backup saved');
      render(root);
    } catch (err) {
      if (err.name !== 'AbortError') toast(`Export failed: ${err.message}`);
    }
  };

  updates.currentVersion().then((v) => { const el = root.querySelector('#up-version'); if (el) el.textContent = v || 'unknown'; }).catch(() => {});
  root.querySelector('#auto-update').onchange = (e) => {
    updates.setAutoUpdate(e.target.checked);
    toast(e.target.checked ? 'Automatic updates on' : 'Automatic updates off');
  };
  root.querySelector('#check-update').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const r = await updates.check({ manual: true });
      if (r === 'current') toast('You have the newest version');
      if (r === 'installing') toast('A new version is on its way');
    } catch (err) {
      toast(`Couldn't check: ${err.message}`);
    }
    btn.disabled = false;
  };

  root.querySelector('#file-mode').onchange = (e) => {
    setFileMode(e.target.value);
    toast(e.target.value === 'off' ? 'Daily backup file turned off' : 'Daily backup file updated');
  };

  // ---------- Snapshots ----------
  root.querySelector('#snap-now').onclick = async () => {
    const snap = await createSnapshot('manual');
    toast(snap ? 'Snapshot saved' : 'Nothing to back up yet');
    render(root);
  };

  root.querySelectorAll('[data-snap]').forEach((li) => {
    li.querySelector('[data-snap-act]').onclick = async () => {
      const snap = snapshots.find((x) => x.id === li.dataset.snap);
      const action = await openSheet((sheet, close) => {
        sheet.insertAdjacentHTML('beforeend', `
          <h2>Snapshot from ${formatDate(snap.createdAt.slice(0, 10))}</h2>
          <p class="sheet-sub">${snap.counts.movies} movies, ${snap.counts.shows} shows, ${snap.counts.diary} diary entries</p>
          <div class="menu">
            <button class="menu-item" data-a="restore">${icons.refresh}<span>Restore this snapshot</span></button>
            <button class="menu-item" data-a="file">${icons.download}<span>Save as backup file</span></button>
            <button class="menu-item danger" data-a="delete">${icons.trash}<span>Delete snapshot</span></button>
          </div>`);
        sheet.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => close(b.dataset.a); });
      });
      if (action === 'restore') {
        const ok = await confirmSheet({
          title: 'Restore this snapshot?',
          message: 'Your current library will be replaced. A snapshot of it is saved first, so you can switch back.',
          confirmLabel: 'Restore',
          danger: false,
        });
        if (!ok) return;
        await restoreSnapshot(snap.id);
        toast('Snapshot restored');
        render(root);
      } else if (action === 'file') {
        try {
          await saveFile(snap.data, backupFileName(snap.createdAt.slice(0, 10)));
        } catch (err) {
          if (err.name !== 'AbortError') toast(err.message);
        }
      } else if (action === 'delete') {
        await deleteSnapshot(snap.id);
        toast('Snapshot deleted');
        render(root);
      }
    };
  });

  const fileInput = root.querySelector('#import-file');
  root.querySelector('#import').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
      if (data.app !== 'movies-tv') throw new Error();
    } catch {
      toast('That file is not a Watchlistd backup');
      return;
    }
    const mode = await openSheet((sheet, close) => {
      sheet.insertAdjacentHTML('beforeend', `
        <h2>Import backup</h2>
        <p class="sheet-sub">
          ${(data.movies || []).length} movies, ${(data.shows || []).length} shows, ${(data.diary || []).length} diary entries
          ${data.exportedAt ? `· exported ${formatDate(data.exportedAt.slice(0, 10))}` : ''}
        </p>
        <div class="menu">
          <button class="menu-item" data-mode="merge">${icons.plus}<span><b>Merge</b><br><span class="faint small">Keep current data, add/update from the backup (newest edit wins)</span></span></button>
          <button class="menu-item danger" data-mode="replace">${icons.refresh}<span><b>Replace</b><br><span class="small">Delete everything here and restore the backup</span></span></button>
        </div>`);
      sheet.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => close(b.dataset.mode); });
    });
    if (!mode) return;
    try {
      await createSnapshot('before-import');
      const counts = await db.importAll(data, { replace: mode === 'replace' });
      toast(`Imported ${counts.movies} movies, ${counts.shows} shows, ${counts.diary} entries`);
      render(root);
    } catch (err) {
      toast(err.message);
    }
  };

  // ---------- Wipe ----------
  root.querySelector('#wipe').onclick = async () => {
    const ok = await confirmSheet({
      title: 'Delete all data?',
      message: 'Every movie, show, rating, review and diary entry on this device will be removed. A snapshot is kept under “Automatic snapshots” in case you change your mind.',
      confirmLabel: 'Delete everything',
    });
    if (!ok) return;
    await createSnapshot('before-delete');
    await db.clearAll();
    toast('All data deleted');
    render(root);
  };
}
