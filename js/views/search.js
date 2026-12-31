import { setTopbar, toast, icons, openSheet, emptyState, repaint } from '../ui.js';
import { esc, debounce, todayISO } from '../utils.js';
import { searchMovies, searchShows, findByImdb, hasTmdb, MissingKeyError, trending } from '../api.js';
import { shelfHTML, bindShelf } from '../components/detail.js';
import { qaButtonsHTML, bindQuickActions, statusOf, statusPillHTML, loadWatchCounts } from '../components/quick.js';
import { addImdbScores } from '../imdb.js';
import { addFromSearch, newMovie, newShow, seasonsFromCounts, titleHref, inLibrary } from '../media.js';
import { scoreHTML } from '../components/rating.js';
import * as db from '../db.js';
import * as catalog from '../catalog.js';
import { searchImdbMovies, notAmong, imdbIdIn, imdbMovieDetails } from '../imdbmovies.js';

const STATE_KEY = 'search-state';
// How long results wait for details that come from elsewhere (IMDb's scores and
// movies), and how long the offline catalog holds back for the online results.
const DETAILS_MS = 350;
const CATALOG_MS = 700;

const within = (ms, promise) => Promise.race([promise, new Promise((r) => { setTimeout(r, ms); })]);

function loadState() {
  try { return JSON.parse(sessionStorage.getItem(STATE_KEY)) || {}; } catch { return {}; }
}
function saveState(state) {
  try { sessionStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { /* ignore */ }
}

export async function render(root) {
  setTopbar({ title: 'Search' });
  const state = { type: 'movie', query: '', ...loadState() };
  let results = [];
  let searchId = 0;

  root.innerHTML = `
    <div class="search-head">
    <div class="segmented" id="type-toggle">
      <button data-type="movie">Movies</button>
      <button data-type="show">TV shows</button>
    </div>
    <div class="search-box">
      ${icons.search}
      <input id="q" type="search" placeholder="Search…" autocomplete="off" enterkeyhint="search">
    </div>
    </div>
    <div id="lib-results"></div>
    <div id="results"></div>
    <button class="btn btn-ghost btn-block" id="manual">${icons.plus} Add manually</button>`;

  const input = root.querySelector('#q');
  const out = root.querySelector('#results');
  const libOut = root.querySelector('#lib-results');
  // "In your library" can be folded away; it stays that way next time.
  libOut.addEventListener('toggle', (e) => {
    if (!e.target.matches?.('.lib-hits-box')) return;
    try { localStorage.setItem('search-lib-open', e.target.open ? '1' : '0'); } catch { /* ignore */ }
  }, true);
  input.value = state.query;

  const libraryIds = async () => {
    const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
    const all = [...movies, ...shows].filter((x) => x.sourceId);
    // Also by IMDb id, for results that come from the IMDb index
    return new Map([...all.filter((x) => x.imdbId).map((x) => [`imdb:${x.imdbId}`, x]), ...all.map((x) => [x.sourceId, x])]);
  };

  function syncToggle() {
    root.querySelectorAll('#type-toggle button').forEach((b) => b.classList.toggle('active', b.dataset.type === state.type));
    input.placeholder = state.type === 'movie' ? 'Search movies & your library…' : 'Search TV shows & your library…';
  }

  let lastLib = new Map();
  /** Titles already in your library (movies and shows) matching the query, shown first. */
  async function showLibraryMatches(q) {
    const n = catalog.normalize(q);
    if (!n) { repaint(libOut, ''); return; }
    const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
    const hits = [...movies, ...shows].filter(inLibrary)
      .map((x) => {
        const t = catalog.normalize(`${x.title} ${x.originalTitle || ''}`);
        const score = t.startsWith(n) ? 3 : ` ${t}`.includes(` ${n}`) ? 2 : t.includes(n) ? 1 : 0;
        return [score, x];
      })
      .filter(([score]) => score)
      .sort((a, b) => b[0] - a[0] || (b[1].updatedAt || '').localeCompare(a[1].updatedAt || ''))
      .slice(0, 6)
      .map(([, x]) => x);
    if (catalog.normalize(input.value) !== n) return; // typed on meanwhile
    let open = true;
    try { open = localStorage.getItem('search-lib-open') !== '0'; } catch { /* ignore */ }
    repaint(libOut, hits.length ? `
      <details class="lib-hits-box" ${open ? 'open' : ''}>
      <summary class="mini-title lib-hits-sum">In your library <span class="lib-hits-n">${hits.length}</span><svg class="lib-hits-chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></summary>
      <ul class="lib-hits">${hits.map((x) => `
        <li data-key="${x.id}"><a href="#/${x.type}/${x.id}">
          <div class="poster poster-xs">${x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy">` : icons[x.type === 'movie' ? 'film' : 'tv']}</div>
          <div class="lib-hit-body">
            <div class="result-title">${esc(x.title)} ${x.year ? `<span class="faint">${x.year}</span>` : ''}</div>
            <div class="faint small">${x.type === 'movie' ? 'Movie' : 'TV show'}${x.watchlist && !x.watched ? ' · On watchlist' : ''}</div>
          </div>
          ${scoreHTML(x.rating)}
        </a></li>`).join('')}</ul>
      </details>
      <h2 class="mini-title">${state.type === 'movie' ? 'Movies' : 'TV shows'} to add</h2>` : '');
  }

  let current = null; // what the page is showing or looking for: "movie|dune"

  async function runSearch() {
    const q = input.value.trim();
    // Enter right after it searched by itself, or a letter typed and removed again
    if (current === `${state.type}|${q}`) { out.classList.remove('waiting'); return; }
    current = `${state.type}|${q}`;
    state.query = q;
    saveState(state);
    const id = ++searchId;
    showLibraryMatches(q);
    const hasCatalog = await catalog.isAvailable();
    if (id !== searchId) return;
    if (!q) {
      if (!navigator.onLine && hasCatalog) {
        showPopularOffline(id);
      } else if (hasTmdb()) {
        showTrending(id);
      } else {
        repaint(out, state.type === 'movie'
          ? `<p class="hint">Movie search needs a TMDB API key — add one in <a class="link" href="#/settings">Settings</a>. You can still add movies manually.</p>`
          : '');
      }
      return;
    }
    // Keep the last results until the new ones are here
    if (out.querySelector('.result:not(.skeleton)')) out.classList.add('waiting');
    else repaint(out, `<ul class="result-list">${'<li class="result skeleton"><div class="poster poster-sm"></div><div class="result-body"><div class="sk-line"></div><div class="sk-line short"></div></div></li>'.repeat(5)}</ul>`);

    const imdbId = imdbIdIn(q);
    if (imdbId && navigator.onLine) { await showByImdbId(id, imdbId); return; }
    const type = state.type;
    const local = hasCatalog ? catalog.search(type, q) : Promise.resolve([]);
    if (!navigator.onLine) {
      const list = await local;
      await showList(id, list, [], offlineHint(hasCatalog, list.length));
      return;
    }
    const online = type === 'movie' ? searchMovies(q) : searchShows(q);
    // Movies TMDB doesn't have, below its results
    const onlyImdb = type === 'movie' ? searchImdbMovies(q).catch(() => []) : Promise.resolve([]);
    try {
      // The offline catalog helps out on a slow connection
      let arrived = false;
      online.then(() => { arrived = true; }, () => { arrived = true; });
      await within(CATALOG_MS, online.catch(() => {}));
      if (!arrived) {
        const list = await local;
        if (list.length && !arrived) await showList(id, list);
      }
      const found = await online;
      if (id !== searchId) return;
      catalog.remember(type, found).catch(() => {});
      const list = found.map(({ raw, ...r }) => r);
      // IMDb scores for results the offline catalog knows
      if (hasCatalog) {
        const scores = await catalog.imdbScores(type, list.map((r) => r.sourceId));
        for (const r of list) if (scores.has(r.sourceId)) r.imdbScore = scores.get(r.sourceId);
      }
      // Usually all of it comes in time to be shown at once; what's late is added in place.
      let extra = [];
      const details = Promise.all([
        addImdbScores(list).catch(() => {}),
        onlyImdb.then((more) => { extra = notAmong(list, more); return addImdbScores(extra); }).catch(() => {}),
      ]);
      await within(DETAILS_MS, details);
      await showList(id, list, extra);
      await details;
      await showList(id, list, extra);
    } catch (err) {
      if (id !== searchId) return;
      current = null; // Enter tries again
      const list = await local;
      if (err.offline) {
        await showList(id, list, [], offlineHint(hasCatalog, list.length));
      } else if (list.length && err instanceof MissingKeyError) {
        await showList(id, list); // the catalog's results will do
      } else if (id === searchId) {
        out.classList.remove('waiting');
        repaint(out, err instanceof MissingKeyError
          ? `<p class="hint">${esc(err.message)} <a class="link" href="#/settings">Open Settings</a></p>`
          : `<p class="hint error">${esc(err.message)}</p>`);
      }
    }
  }

  /** A pasted IMDb link (or id): that one title. */
  async function showByImdbId(id, imdbId) {
    try {
      const hit = (hasTmdb() ? await findByImdb(imdbId) : null) || await imdbMovieDetails(imdbId).then((d) => d && { type: 'movie', ...d, overview: [d.genres.join(', '), d.directors.length ? `Directed by ${d.directors.join(', ')}` : ''].filter(Boolean).join(' · ') });
      if (hit) await addImdbScores([hit]).catch(() => {});
      await showList(id, hit ? [hit] : [], [], hit ? '' : `<p class="hint">Nothing found for ${esc(imdbId)}${hasTmdb() ? '' : ' (titles that are on TMDB need a TMDB API key in Settings)'}. You can add it manually below.</p>`);
    } catch (err) {
      if (id !== searchId) return;
      current = null;
      out.classList.remove('waiting');
      repaint(out, `<p class="hint error">${esc(err.message)}</p>`);
    }
  }

  function offlineHint(hasCatalog, count) {
    if (!hasCatalog) return `<p class="hint offline-hint">You're offline. Download the offline catalog in <a class="link" href="#/settings/offline">Settings</a> to search without a connection.</p>`;
    return `<p class="hint offline-hint"><span class="stamp-mini">Offline</span> ${count ? 'Results from your downloaded catalog.' : 'Nothing in your downloaded catalog matches.'} Titles you add now get their full details once you're back online.</p>`;
  }

  let shown = [[], [], '']; // the arguments of the last showList
  /** Show results: `list`, and `extra` (movies only IMDb has) below them. */
  async function showList(id, list, extra = [], hint = '') {
    await loadWatchCounts().catch(() => {});
    const inLib = await libraryIds();
    if (id !== searchId) return;
    shown = [list, extra, hint];
    results = [...list, ...extra];
    lastLib = inLib;
    out.classList.remove('waiting');
    repaint(out, hint + (list.length
      ? `<ul class="result-list">${list.map((r, i) => resultRow(r, i, inLib.get(r.sourceId))).join('')}</ul>`
      : hint || extra.length ? '' : emptyState({ icon: icons.search, title: 'No results', text: 'Try a different spelling, paste its IMDb link, or add it manually.' }))
      + (extra.length ? `<h2 class="mini-title">More from IMDb</h2>
        <ul class="result-list">${extra.map((r, i) => resultRow(r, list.length + i, inLib.get(r.sourceId))).join('')}</ul>` : ''));
  }

  /** Offline stand-in for trending: the best-known titles in the catalog. */
  async function showPopularOffline(id) {
    const list = await catalog.popular(state.type);
    if (id !== searchId) return;
    const lib = await libraryIds();
    if (id !== searchId) return;
    out.classList.remove('waiting');
    repaint(out, offlineHint(true, list.length) + shelfHTML(list, lib, `Popular ${state.type === 'movie' ? 'movies' : 'shows'}`, { layout: 'grid' }));
    bindShelf(out.querySelector('.recs'), list, lib);
  }

  /** Trending titles shown while the search box is empty (cached for an hour). */
  async function showTrending(id) {
    const key = `trending-${state.type}`;
    let list = null;
    try {
      const cached = JSON.parse(sessionStorage.getItem(key));
      if (cached && Date.now() - cached.at < 3600e3) list = cached.list;
    } catch { /* ignore */ }
    if (!list) {
      repaint(out, `<div class="grid trending-skeleton">${'<div class="tile skeleton"><div class="poster"></div><div class="sk-line"></div></div>'.repeat(8)}</div>`);
      try {
        list = await trending(state.type);
        sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), list }));
      } catch {
        if (id !== searchId) return;
        if (await catalog.isAvailable()) showPopularOffline(id);
        else repaint(out, '');
        return;
      }
    }
    if (id !== searchId) return;
    const lib = await libraryIds();
    if (id !== searchId) return;
    out.classList.remove('waiting');
    repaint(out, shelfHTML(list, lib, `Trending ${state.type === 'movie' ? 'movies' : 'shows'} this week`, { layout: 'grid' }));
    bindShelf(out.querySelector('.recs'), list, lib);
  }

  function resultRow(r, i, existing) {
    const own = existing && inLibrary(existing) ? existing : null;
    const st = statusOf(own);
    const imdb = own?.imdbRating?.value ?? r.imdbScore ?? null;
    const tmdb = own?.publicRating?.value ?? r.publicScore ?? null;
    const source = own?.publicRating?.source || (r.sourceId?.startsWith('tvmaze:') ? 'TVmaze' : 'TMDB');
    return `
      <li class="result ${st ? `has-status s-${st.kind}` : ''}" data-i="${i}" data-key="${esc(r.sourceId)}" data-qa-tile>
        <div class="poster poster-sm">${r.poster ? `<img src="${esc(r.poster)}" alt="" loading="lazy">` : icons[r.type === 'movie' ? 'film' : 'tv']}</div>
        <div class="result-body">
          <div class="result-title">${esc(r.title)} ${r.year ? `<span class="faint">${r.year}</span>` : ''}</div>
          ${imdb != null || tmdb != null ? `<div class="result-scores">
            ${imdb != null ? `<span class="ep-imdb"><b>IMDb</b>${imdb.toFixed(1)}</span>` : ''}
            ${tmdb != null ? `<span class="ep-imdb result-tmdb ${source === 'TVmaze' ? 'tvmaze' : ''}"><b>${source}</b>${tmdb.toFixed(1)}</span>` : ''}
          </div>` : ''}
          <div class="result-overview">${esc(r.overview)}</div>
          ${statusPillHTML(own)}
        </div>
        ${qaButtonsHTML(own).replace('qa-btns', 'qa-btns qa-inline')}
      </li>`;
  }

  const debounced = debounce(runSearch, 450);
  input.addEventListener('input', () => {
    if (window.scrollY > 0) window.scrollTo(0, 0); // new results start at the top
    debounced();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { input.blur(); runSearch(); }
  });

  root.querySelector('#type-toggle').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.type === state.type) return;
    state.type = b.dataset.type;
    syncToggle();
    runSearch();
  });

  out.addEventListener('click', async (e) => {
    const row = e.target.closest('.result');
    if (!row || row.closest('.recs') || e.target.closest('[data-qa]')) return;
    const r = results[Number(row.dataset.i)];
    const own = (await libraryIds()).get(r.sourceId);
    location.hash = titleHref(r, own);
  });
  // Watched / watchlist buttons on each row, long-press menu on phones.
  bindQuickActions(out, (row) => {
    const r = results[Number(row.dataset.i)];
    return r ? { result: r, own: lastLib.get(r.sourceId) || null } : null;
  }, () => { showList(searchId, ...shown); showLibraryMatches(input.value.trim()); }); // its status changed

  root.querySelector('#manual').onclick = () => manualEntry(state.type, input.value.trim());

  syncToggle();
  runSearch();
}

function manualEntry(type, title) {
  openSheet((sheet, close) => {
    sheet.insertAdjacentHTML('beforeend', `
      <h2>Add manually</h2>
      <p class="sheet-sub">For anything the databases don't have.</p>
      <div class="segmented" id="m-type">
        <button data-type="movie">Movie</button>
        <button data-type="show">TV show</button>
      </div>
      <div class="field"><label for="m-title">Title</label><input id="m-title" type="text" required></div>
      <div class="field-row">
        <div class="field"><label for="m-year">Year</label><input id="m-year" type="number" inputmode="numeric" min="1870" max="2100"></div>
        <div class="field movie-only"><label for="m-runtime">Runtime (min)</label><input id="m-runtime" type="number" inputmode="numeric" min="1"></div>
      </div>
      <div class="field show-only">
        <label for="m-seasons">Episodes per season</label>
        <input id="m-seasons" type="text" inputmode="numeric" placeholder="e.g. 10, 8, 12">
      </div>
      <div class="field"><label for="m-poster">Poster image URL (optional)</label><input id="m-poster" type="text" inputmode="url"></div>
      <div class="field"><label for="m-overview">Description (optional)</label><textarea id="m-overview"></textarea></div>
      <button class="btn btn-primary btn-block" id="m-save">Add</button>`);

    const $ = (s) => sheet.querySelector(s);
    $('#m-title').value = title;
    const setType = (t) => {
      type = t;
      sheet.querySelectorAll('#m-type button').forEach((b) => b.classList.toggle('active', b.dataset.type === t));
      sheet.querySelectorAll('.movie-only').forEach((el) => { el.hidden = t !== 'movie'; });
      sheet.querySelectorAll('.show-only').forEach((el) => { el.hidden = t !== 'show'; });
    };
    $('#m-type').onclick = (e) => { const b = e.target.closest('button'); if (b) setType(b.dataset.type); };
    setType(type);

    $('#m-save').onclick = async () => {
      const name = $('#m-title').value.trim();
      if (!name) { $('#m-title').focus(); return; }
      const base = {
        title: name,
        year: Number($('#m-year').value) || null,
        poster: $('#m-poster').value.trim() || null,
        overview: $('#m-overview').value.trim(),
        manual: true,
        createdOn: todayISO(),
      };
      let record;
      if (type === 'movie') {
        record = newMovie({ ...base, runtime: Number($('#m-runtime').value) || null });
        await db.put('movies', record);
      } else {
        const counts = $('#m-seasons').value.split(/[^\d]+/).map(Number).filter((n) => n > 0 && n < 1000);
        record = newShow({ ...base, seasons: seasonsFromCounts(counts) });
        await db.put('shows', record);
      }
      close();
      location.hash = `#/${record.type}/${record.id}`;
    };
  });
}
