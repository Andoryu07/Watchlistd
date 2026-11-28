// Import from Letterboxd: pick the export ZIP, review what was found, import
// with a progress bar, then fix any films that couldn't be matched.

import { setTopbar, icons, toast, openSheet } from '../ui.js';
import { esc, pluralize } from '../utils.js';
import { hasTmdb, searchMovies } from '../api.js';
import { readExport, importFilms, applyFilm, rememberMatch } from '../letterboxd.js';
import { createSnapshot } from '../backup.js';

export async function render(root) {
  setTopbar({ title: 'Import from Letterboxd', back: true });
  let cancelled = false;
  let running = false;
  let wakeLock = null;

  const releaseWake = () => { try { wakeLock?.release(); } catch { /* ignore */ } wakeLock = null; };

  function intro() {
    root.innerHTML = `
      <section class="card import-card">
        <div class="lb-logo" aria-hidden="true"><i></i><i></i><i></i></div>
        <h2 class="card-title">Bring your Letterboxd history</h2>
        <ol class="steps">
          <li>On <a class="link" href="https://letterboxd.com/settings/data/" target="_blank" rel="noopener">letterboxd.com → Settings → Data</a>, tap <b>Export your data</b>.</li>
          <li>Save the ZIP file it gives you (Files / Downloads).</li>
          <li>Choose that ZIP below. You can also select the CSV files inside it.</li>
        </ol>
        <p class="muted small">
          Imports your diary (dates, ratings, rewatches, reviews and tags), every watched and rated film,
          your watchlist and — optionally — liked films as favorites. Half-star ratings become 1–10
          (★★★½ → 7.0). Running it again later only adds what's new.
        </p>
        ${hasTmdb() ? '' : '<p class="warn small">A TMDB API key is needed to match films — add one in <a class="link" href="#/settings">Settings</a> first.</p>'}
        <label class="btn btn-primary btn-block file-btn ${hasTmdb() ? '' : 'disabled'}">
          ${icons.upload} Choose Letterboxd export
          <input type="file" id="lb-file" accept=".zip,.csv,application/zip,text/csv" multiple hidden ${hasTmdb() ? '' : 'disabled'}>
        </label>
      </section>`;
    root.querySelector('#lb-file').onchange = async (e) => {
      const files = [...e.target.files];
      if (!files.length) return;
      root.querySelector('.file-btn').classList.add('disabled');
      root.querySelector('.file-btn').firstChild.textContent = ' Reading…';
      try {
        review(await readExport(files));
      } catch (err) {
        toast(err.message);
        intro();
      }
    };
  }

  function review(data) {
    const c = data.counts;
    root.innerHTML = `
      <section class="card import-card">
        <h2 class="card-title">Found in your export</h2>
        <div class="import-counts">
          <div><b>${c.films}</b><span>films watched</span></div>
          <div><b>${c.diary}</b><span>diary entries</span></div>
          <div><b>${c.rated}</b><span>ratings</span></div>
          <div><b>${c.reviews}</b><span>reviews</span></div>
          <div><b>${c.watchlist}</b><span>on watchlist</span></div>
          <div><b>${c.liked}</b><span>liked</span></div>
        </div>
        <label class="check"><input type="checkbox" id="opt-likes" checked> Mark liked films (♥) as favorites</label>
        <label class="check"><input type="checkbox" id="opt-over"> Replace ratings and reviews already in this app</label>
        <p class="faint small">Each film is looked up on TMDB, so ${data.films.length > 300 ? 'this takes a few minutes' : 'this takes a moment'}.
          Keep the app open; if it gets interrupted, just import the same file again — it continues where it stopped.
          A snapshot of your library is saved first.</p>
        <div class="btn-row">
          <button class="btn" id="lb-back">Back</button>
          <button class="btn btn-primary" id="lb-start">Import ${pluralize(data.films.length, 'film')}</button>
        </div>
      </section>`;
    root.querySelector('#lb-back').onclick = intro;
    root.querySelector('#lb-start').onclick = () => run(data, {
      likesAsFavorites: root.querySelector('#opt-likes').checked,
      overwrite: root.querySelector('#opt-over').checked,
    });
  }

  async function run(data, opts) {
    running = true;
    cancelled = false;
    root.innerHTML = `
      <section class="card import-card">
        <h2 class="card-title">Importing…</h2>
        <div class="import-bar"><i id="lb-bar"></i></div>
        <p class="import-status" id="lb-status">Saving a snapshot…</p>
        <div class="import-live faint small" id="lb-live"></div>
        <button class="btn btn-block" id="lb-cancel">Stop</button>
      </section>`;
    root.querySelector('#lb-cancel').onclick = () => {
      cancelled = true;
      root.querySelector('#lb-cancel').disabled = true;
      root.querySelector('#lb-cancel').textContent = 'Stopping…';
    };
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
    await createSnapshot('before-import');

    // Most recently watched first, so the newest diary shows up right away.
    const films = [...data.films].sort((a, b) => (b.entries[0]?.date || '').localeCompare(a.entries[0]?.date || ''));
    let result;
    try {
      result = await importFilms(films, opts, {
        isCancelled: () => cancelled || !location.hash.startsWith('#/import'),
        onProgress: (p) => {
          const bar = root.querySelector('#lb-bar');
          if (!bar) return;
          bar.style.width = `${(p.done / p.total) * 100}%`;
          root.querySelector('#lb-status').textContent = `${p.done} of ${p.total} films`;
          root.querySelector('#lb-live').textContent = `${p.matched} matched · ${p.diary} diary entries added${p.unmatched ? ` · ${p.unmatched} not found` : ''}`;
        },
      });
    } catch (err) {
      releaseWake();
      running = false;
      root.querySelector('#lb-status').textContent = `${err.message} — import the file again to continue.`;
      root.querySelector('#lb-cancel').outerHTML = '<button class="btn btn-primary btn-block" id="lb-retry">Try again</button>';
      root.querySelector('#lb-retry').onclick = () => run(data, opts);
      return;
    }
    releaseWake();
    running = false;
    done(result, opts, cancelled);
  }

  function done(result, opts, stopped) {
    const left = result.unmatched;
    root.innerHTML = `
      <section class="card import-card">
        <div class="import-done">${icons.check}</div>
        <h2 class="card-title">${stopped ? 'Import stopped' : 'Import finished'}</h2>
        <p class="muted">${pluralize(result.matched, 'film')} imported, ${pluralize(result.diary, 'new diary entry', 'new diary entries')}.
          ${stopped ? 'Import the file again to continue with the rest.' : ''}
          ${result.failed ? ` ${pluralize(result.failed, 'film')} failed to load — try importing again.` : ''}</p>
        <div class="btn-row">
          <a class="btn btn-primary" href="#/diary">Open diary</a>
          <a class="btn" href="#/library">Library</a>
        </div>
      </section>
      ${left.length ? `
      <section class="card">
        <h2 class="card-title">Couldn't match ${pluralize(left.length, 'film')}</h2>
        <p class="muted small">TMDB had no film with this title and year. Tap “Find” to pick the right one, or skip it.</p>
        <ul class="unmatched">${left.map((f, i) => `
          <li data-i="${i}">
            <div class="um-body"><b>${esc(f.name)}</b> <span class="faint">${f.year || ''}</span>
              <div class="faint small">${[f.entries.length ? pluralize(f.entries.length, 'diary entry', 'diary entries') : '', f.rating !== null ? `rated ${f.rating}` : ''].filter(Boolean).join(' · ')}</div></div>
            <button class="btn btn-sm" data-find>${icons.search} Find</button>
            <button class="btn btn-sm btn-ghost" data-skip>Skip</button>
          </li>`).join('')}</ul>
      </section>` : ''}`;

    root.querySelector('.unmatched')?.addEventListener('click', async (e) => {
      const li = e.target.closest('li');
      if (!li) return;
      const f = left[Number(li.dataset.i)];
      if (e.target.closest('[data-skip]')) { li.remove(); return; }
      if (!e.target.closest('[data-find]')) return;
      const picked = await pickMatch(f);
      if (!picked) return;
      li.classList.add('busy');
      try {
        rememberMatch(f, picked);
        const { added } = await applyFilm(f, picked, opts);
        toast(`Imported “${f.name}”${added ? ` with ${pluralize(added, 'diary entry', 'diary entries')}` : ''}`);
        li.remove();
      } catch (err) {
        toast(err.message);
        li.classList.remove('busy');
      }
    });
  }

  /** Let the user choose the right TMDB film for an unmatched title. */
  function pickMatch(f) {
    return openSheet(async (sheet, close) => {
      sheet.insertAdjacentHTML('beforeend', `
        <h2>Find “${esc(f.name)}”</h2>
        <p class="sheet-sub">${f.year ? `Letterboxd says ${f.year}` : ''}</p>
        <div class="search-box">${icons.search}<input type="search" id="pm-q" autocomplete="off"></div>
        <ul class="result-list" id="pm-list"><li class="hint">Searching…</li></ul>`);
      const input = sheet.querySelector('#pm-q');
      const list = sheet.querySelector('#pm-list');
      input.value = f.name;
      const search = async () => {
        list.innerHTML = '<li class="hint">Searching…</li>';
        try {
          const res = (await searchMovies(input.value.trim())).slice(0, 8);
          list.innerHTML = res.length ? res.map((r) => `
            <li class="result" data-id="${r.sourceId.split(':')[1]}">
              <div class="poster poster-sm">${r.poster ? `<img src="${esc(r.poster)}" alt="">` : icons.film}</div>
              <div class="result-body"><div class="result-title">${esc(r.title)} <span class="faint">${r.year || ''}</span></div>
              <div class="result-overview">${esc(r.overview)}</div></div>
            </li>`).join('') : '<li class="hint">No results — try another spelling.</li>';
        } catch (err) {
          list.innerHTML = `<li class="hint error">${esc(err.message)}</li>`;
        }
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
      list.addEventListener('click', (e) => {
        const li = e.target.closest('[data-id]');
        if (li) close(Number(li.dataset.id));
      });
      search();
    });
  }

  intro();
  return () => {
    if (running) cancelled = true;
    releaseWake();
  };
}
