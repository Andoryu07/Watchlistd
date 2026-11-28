import { setTopbar, toast, icons, openSheet, confirmSheet } from '../ui.js';
import { esc, average, formatRating, todayISO, formatDate } from '../utils.js';
import { getTmdbKey, setTmdbKey, testTmdbKey } from '../api.js';
import * as db from '../db.js';
import { scoreHTML } from '../components/rating.js';

const LAST_BACKUP = 'lastBackup';

function daysSince(iso) {
  if (!iso) return Infinity;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

export async function render(root) {
  setTopbar({ title: 'Settings' });

  const [movies, shows, diary] = await Promise.all([db.getAll('movies'), db.getAll('shows'), db.getAll('diary')]);
  const episodes = shows.flatMap((s) => s.seasons.flatMap((x) => x.episodes));
  const ratedMovies = movies.filter((m) => m.rating !== null);
  const favorites = [...movies, ...shows].filter((x) => x.favorite).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const lastBackup = localStorage.getItem(LAST_BACKUP);
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted().catch(() => false) : false;

  root.innerHTML = `
    <section class="card">
      <h2 class="card-title">Your stats</h2>
      <div class="stats-grid">
        <div><span class="big">${movies.filter((m) => m.watched || m.rating !== null).length}</span><span class="label">Movies watched</span></div>
        <div><span class="big">${shows.filter((s) => s.watched || s.rating !== null).length}</span><span class="label">Shows watched</span></div>
        <div><span class="big">${episodes.filter((e) => e.watched || e.rating !== null).length}</span><span class="label">Episodes seen</span></div>
        <div><span class="big">${diary.length}</span><span class="label">Diary entries</span></div>
        <div><span class="big">${scoreHTML(average(ratedMovies.map((m) => m.rating)))}</span><span class="label">Avg movie rating</span></div>
        <div><span class="big">${scoreHTML(average(episodes.map((e) => e.rating)))}</span><span class="label">Avg episode rating</span></div>
      </div>
      ${favorites.length ? `
        <h3 class="label fav-head">Favorites</h3>
        <div class="fav-strip">
          ${favorites.map((f) => `
            <a href="#/${f.type}/${f.id}" class="fav-item" title="${esc(f.title)}">
              <div class="poster">${f.poster ? `<img src="${esc(f.poster)}" alt="" loading="lazy">` : icons[f.type === 'movie' ? 'film' : 'tv']}</div>
              <span>${f.rating !== null ? formatRating(f.rating) : ''}</span>
            </a>`).join('')}
        </div>` : ''}
    </section>

    <section class="card">
      <h2 class="card-title">Backup</h2>
      <p class="muted small">
        Your data is stored only in this browser on this device. Export a backup regularly
        (e.g. to iCloud Drive / Google Drive) so you can restore it if the browser data is cleared
        or you switch phones.
      </p>
      <p class="small ${daysSince(lastBackup) > 30 && (movies.length || shows.length) ? 'warn' : 'faint'}">
        ${lastBackup ? `Last backup: ${formatDate(lastBackup.slice(0, 10))}` : 'No backup exported yet.'}
      </p>
      <div class="btn-row">
        <button class="btn btn-primary" id="export">Export backup</button>
        <button class="btn" id="import">Import backup</button>
      </div>
      <input type="file" id="import-file" accept="application/json,.json" hidden>
      <p class="faint small storage-note">
        ${persisted ? `${icons.check} Persistent storage granted — the browser won't clear it automatically.` : 'Tip: install the app to your home screen so the browser keeps your data.'}
      </p>
    </section>

    <section class="card">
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

    <section class="card">
      <h2 class="card-title">Danger zone</h2>
      <button class="btn btn-danger btn-block" id="wipe">${icons.trash} Delete all data</button>
    </section>

    <p class="faint small center">Movies & TV · all data stays on this device</p>`;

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
    const data = await db.exportAll();
    const json = JSON.stringify(data, null, 1);
    const name = `movies-tv-backup-${todayISO()}.json`;
    const file = new File([json], name, { type: 'application/json' });
    const mobile = matchMedia('(pointer: coarse)').matches;
    try {
      if (mobile && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
      localStorage.setItem(LAST_BACKUP, new Date().toISOString());
      toast('Backup exported');
      render(root);
    } catch (err) {
      if (err.name !== 'AbortError') toast(`Export failed: ${err.message}`);
    }
  };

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
      toast('That file is not a Movies & TV backup');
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
      message: 'Every movie, show, rating, review and diary entry on this device will be removed. Export a backup first if you might want it back.',
      confirmLabel: 'Delete everything',
    });
    if (!ok) return;
    await db.clearAll();
    toast('All data deleted');
    render(root);
  };
}
