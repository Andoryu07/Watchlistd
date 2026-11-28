// Import from Letterboxd: pick the export ZIP, review what was found, import
// with a progress bar, then fix any films that couldn't be matched.

import { setTopbar, icons, toast, openSheet } from '../ui.js';
import { esc, pluralize } from '../utils.js';
import { hasTmdb, searchMovies, searchShows } from '../api.js';
import {
  readExport, importFilms, rematch, resolveReview, loadReview, reviewCount,
  isWatchlistOnly, importedWatchlist, removeImportedWatchlist,
} from '../letterboxd.js';

const OPTS_KEY = 'lb-opts';
const lastOpts = () => { try { return JSON.parse(localStorage.getItem(OPTS_KEY)) || {}; } catch { return {}; } };
import { createSnapshot } from '../backup.js';

export async function render(root) {
  setTopbar({ title: 'Import from Letterboxd', back: true });
  let cancelled = false;
  let running = false;
  let wakeLock = null;

  const releaseWake = () => { try { wakeLock?.release(); } catch { /* ignore */ } wakeLock = null; };

  function intro() {
    const pending = reviewCount();
    root.innerHTML = `
      ${pending ? `<section class="card review-banner">
        <div><b>${pluralize(pending, 'film needs', 'films need')} checking</b><div class="faint small">From your last Letterboxd import.</div></div>
        <button class="btn btn-primary btn-sm" id="lb-review">Review</button>
      </section>` : ''}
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
    root.querySelector('#lb-review')?.addEventListener('click', () => reviewScreen());
    showWatchlistCleanup();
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

  /** Offer to remove watchlist titles an earlier import added (if any are untouched). */
  async function showWatchlistCleanup() {
    const items = await importedWatchlist();
    if (!items.length || !root.querySelector('.import-card')) return;
    root.querySelector('.import-card').insertAdjacentHTML('afterend', `
      <section class="card" id="wl-cleanup">
        <h2 class="card-title">${icons.bookmark} Imported watchlist</h2>
        <p class="muted small">${pluralize(items.length, 'title')} on your watchlist came from a Letterboxd import and
          ${items.length === 1 ? 'hasn\'t' : 'haven\'t'} been touched since. Don't want them? Remove them in one go —
          anything you've rated, logged or favorited stays.</p>
        <button class="btn btn-block" id="wl-remove">${icons.trash} Remove ${pluralize(items.length, 'imported watchlist title')}</button>
      </section>`);
    root.querySelector('#wl-remove').onclick = async () => {
      const ok = await openSheet((sheet, close) => {
        sheet.insertAdjacentHTML('beforeend', `
          <h2>Remove ${pluralize(items.length, 'title')}?</h2>
          <p class="sheet-sub">They'll be taken off your watchlist and out of the app. A snapshot is saved first, so this can be undone.</p>
          <ul class="wl-preview">${items.slice(0, 40).map((x) => `<li>${esc(x.title)} <span class="faint">${x.year || ''}</span></li>`).join('')}
            ${items.length > 40 ? `<li class="faint">…and ${items.length - 40} more</li>` : ''}</ul>
          <div class="btn-row"><button class="btn" data-a="no">Cancel</button><button class="btn btn-danger" data-a="yes">Remove</button></div>`);
        sheet.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => close(b.dataset.a === 'yes'); });
      });
      if (!ok) return;
      await createSnapshot('before-delete');
      await removeImportedWatchlist(items);
      toast(`Removed ${pluralize(items.length, 'title')} from your watchlist`);
      root.querySelector('#wl-cleanup')?.remove();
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
        <label class="check"><input type="checkbox" id="opt-watchlist" ${lastOpts().includeWatchlist === false ? '' : 'checked'}> Import watchlist (${pluralize(data.films.filter(isWatchlistOnly).length, 'film')})</label>
        <label class="check"><input type="checkbox" id="opt-likes" checked> Mark liked films (♥) as favorites</label>
        <label class="check"><input type="checkbox" id="opt-over"> Replace ratings and reviews already in this app</label>
        <label class="check"><input type="checkbox" id="opt-recheck"> Re-check films matched in an earlier import (slower)</label>
        <p class="faint small">Each film is looked up on TMDB, so ${data.films.length > 300 ? 'this takes a few minutes' : 'this takes a moment'}.
          Keep the app open; if it gets interrupted, just import the same file again — it continues where it stopped.
          A snapshot of your library is saved first.</p>
        <div class="btn-row">
          <button class="btn" id="lb-back">Back</button>
          <button class="btn btn-primary" id="lb-start">Import ${pluralize(data.films.length, 'film')}</button>
        </div>
      </section>`;
    root.querySelector('#lb-back').onclick = intro;
    const startBtn = root.querySelector('#lb-start');
    const syncCount = () => {
      const n = root.querySelector('#opt-watchlist').checked ? data.films.length : data.films.filter((f) => !isWatchlistOnly(f)).length;
      startBtn.textContent = `Import ${pluralize(n, 'film')}`;
    };
    root.querySelector('#opt-watchlist').onchange = syncCount;
    syncCount();
    startBtn.onclick = () => {
      const opts = {
        includeWatchlist: root.querySelector('#opt-watchlist').checked,
        likesAsFavorites: root.querySelector('#opt-likes').checked,
        overwrite: root.querySelector('#opt-over').checked,
        recheck: root.querySelector('#opt-recheck').checked,
      };
      try { localStorage.setItem(OPTS_KEY, JSON.stringify({ ...opts, recheck: false })); } catch { /* ignore */ }
      run(data, opts);
    };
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
    const films = data.films.filter((f) => opts.includeWatchlist !== false || !isWatchlistOnly(f)).sort((a, b) => (b.entries[0]?.date || '').localeCompare(a.entries[0]?.date || ''));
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
    reviewScreen(`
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
      </section>`);
  }

  /** Films to double-check (uncertain matches) and to fix (no match). Survives leaving the page. */
  function reviewScreen(header = '') {
    const { unmatched, uncertain } = loadReview();
    const opts = lastOpts();
    const thumb = (poster, type) => `<div class="poster poster-xs">${poster ? `<img src="${esc(poster)}" alt="">` : icons[type === 'show' ? 'tv' : 'film']}</div>`;
    root.innerHTML = `
      ${header}
      ${uncertain.length ? `
      <section class="card">
        <h2 class="card-title">Check ${pluralize(uncertain.length, 'match', 'matches')}</h2>
        <p class="muted small">These were imported, but the title alone wasn't enough to be sure — e.g. several films share the
          name and year. Confirm each one, or change it to the right title.</p>
        <ul class="review-list">${uncertain.map((x, i) => `
          <li data-u="${i}">
            <div class="rv-from"><b>${esc(x.film.name)}</b> <span class="faint">${x.film.year || ''}</span>
              <div class="rv-reason small">${esc(x.match.reason || 'Please check')}</div></div>
            <a class="rv-to" href="#/${x.match.type}/${x.match.recordId}">
              ${thumb(x.match.poster, x.match.type)}
              <span><b>${esc(x.match.title)}</b><span class="faint small">${[x.match.year, x.match.type === 'show' ? 'TV series' : 'Movie'].filter(Boolean).join(' · ')}</span></span>
            </a>
            <div class="rv-actions">
              <button class="btn btn-sm" data-ok>${icons.check} Looks right</button>
              <button class="btn btn-sm btn-ghost" data-change>Change</button>
            </div>
          </li>`).join('')}</ul>
      </section>` : ''}
      ${unmatched.length ? `
      <section class="card">
        <h2 class="card-title">Couldn't match ${pluralize(unmatched.length, 'film')}</h2>
        <p class="muted small">No movie or TV series on TMDB had this title and year. Tap “Find” to search for it yourself
          (try the original title if it's a foreign film), or skip it.</p>
        <ul class="unmatched">${unmatched.map((f, i) => `
          <li data-m="${i}">
            <div class="um-body"><b>${esc(f.name)}</b> <span class="faint">${f.year || ''}</span>
              <div class="faint small">${[f.entries.length ? pluralize(f.entries.length, 'diary entry', 'diary entries') : '', f.rating !== null ? `rated ${f.rating}` : ''].filter(Boolean).join(' · ')}</div></div>
            <button class="btn btn-sm" data-find>${icons.search} Find</button>
            <button class="btn btn-sm btn-ghost" data-skip>Skip</button>
          </li>`).join('')}</ul>
      </section>` : ''}
      ${!uncertain.length && !unmatched.length ? (header ? '' : `<section class="card import-card"><div class="import-done">${icons.check}</div>
        <h2 class="card-title">All checked</h2><p class="muted">Every imported film is matched.</p>
        <a class="btn btn-primary btn-block" href="#/diary">Open diary</a></section>`) : ''}`;

    root.querySelectorAll('[data-u]').forEach((li) => {
      const x = uncertain[Number(li.dataset.u)];
      li.querySelector('[data-ok]').onclick = () => {
        resolveReview(x.film.key, { confirm: true });
        li.classList.add('leaving');
        setTimeout(() => reviewScreen(header), 250);
      };
      li.querySelector('[data-change]').onclick = async () => {
        const picked = await pickMatch(x.film, x.match.type);
        if (!picked) return;
        li.classList.add('busy');
        try {
          await rematch(x.film, picked, x.match, opts);
          toast(`“${x.film.name}” moved to the title you picked`);
          reviewScreen(header);
        } catch (err) {
          toast(err.message);
          li.classList.remove('busy');
        }
      };
    });
    root.querySelectorAll('[data-m]').forEach((li) => {
      const f = unmatched[Number(li.dataset.m)];
      li.querySelector('[data-skip]').onclick = () => { resolveReview(f.key); reviewScreen(header); };
      li.querySelector('[data-find]').onclick = async () => {
        const picked = await pickMatch(f, 'movie');
        if (!picked) return;
        li.classList.add('busy');
        try {
          const { added } = await rematch(f, picked, null, opts);
          toast(`Imported “${f.name}”${added ? ` with ${pluralize(added, 'diary entry', 'diary entries')}` : ''}`);
          reviewScreen(header);
        } catch (err) {
          toast(err.message);
          li.classList.remove('busy');
        }
      };
    });
  }

  /** Search TMDB (movies or TV) for the right title. Resolves { type, id } or undefined. */
  function pickMatch(f, startType = 'movie') {
    let type = startType;
    return openSheet(async (sheet, close) => {
      sheet.insertAdjacentHTML('beforeend', `
        <h2>Find “${esc(f.name)}”</h2>
        <p class="sheet-sub">${f.year ? `Letterboxd lists it as ${f.year}` : ''}${f.entries.length ? ` · watched ${pluralize(f.entries.length, 'time')}` : ''}</p>
        <div class="segmented" id="pm-type"><button data-t="movie">Movies</button><button data-t="show">TV series</button></div>
        <div class="search-box">${icons.search}<input type="search" id="pm-q" autocomplete="off" enterkeyhint="search"></div>
        <ul class="result-list" id="pm-list"></ul>`);
      const input = sheet.querySelector('#pm-q');
      const list = sheet.querySelector('#pm-list');
      input.value = f.name;
      const search = async () => {
        sheet.querySelectorAll('#pm-type button').forEach((b) => b.classList.toggle('active', b.dataset.t === type));
        list.innerHTML = '<li class="hint">Searching…</li>';
        try {
          const res = (await (type === 'movie' ? searchMovies : searchShows)(input.value.trim()))
            .sort((a, b) => Math.abs((a.year || 0) - (f.year || 0)) - Math.abs((b.year || 0) - (f.year || 0)))
            .slice(0, 12);
          list.innerHTML = res.length ? res.map((r) => `
            <li class="result" data-id="${r.sourceId.split(':')[1]}" data-src="${esc(r.sourceId)}">
              <div class="poster poster-sm">${r.poster ? `<img src="${esc(r.poster)}" alt="">` : icons[type === 'show' ? 'tv' : 'film']}</div>
              <div class="result-body"><div class="result-title">${esc(r.title)} <span class="faint">${r.year || ''}</span>
                ${f.year && r.year === f.year ? '<span class="badge">Same year</span>' : ''}</div>
              <div class="result-overview">${esc(r.overview)}</div></div>
            </li>`).join('') : '<li class="hint">No results — try another spelling or the original title.</li>';
        } catch (err) {
          list.innerHTML = `<li class="hint error">${esc(err.message)}</li>`;
        }
      };
      sheet.querySelector('#pm-type').onclick = (e) => {
        const b = e.target.closest('[data-t]');
        if (b && b.dataset.t !== type) { type = b.dataset.t; search(); }
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
      list.addEventListener('click', (e) => {
        const li = e.target.closest('[data-id]');
        if (!li) return;
        if (!li.dataset.src.startsWith('tmdb:')) { toast('Add a TMDB key in Settings to pick TV series'); return; }
        close({ type, id: Number(li.dataset.id) });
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
