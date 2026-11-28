import { setTopbar, icons, emptyState, renderInChunks } from '../ui.js';
import { esc, todayISO, formatDate, pluralize } from '../utils.js';
import * as db from '../db.js';
import { scoreHTML, starsHTML } from '../components/rating.js';
import { mountContinueWatching } from '../components/continue.js';
import { inLibrary } from '../media.js';
import { qaButtonsHTML, bindQuickActions } from '../components/quick.js';
import { collectWatches, inPeriod, summarize, formatMinutes } from '../stats.js';

const STATE_KEY = 'library-state';

const FILTERS = {
  all: { label: 'All', fn: (x) => inLibrary(x) && (!x.watchlist || x.watched || x.rating !== null || x.favorite) },
  watched: { label: 'Watched', fn: (x) => x.watched || x.rating !== null },
  favorites: { label: 'Favorites', fn: (x) => x.favorite },
  rated: { label: 'Rated', fn: (x) => x.rating !== null },
  unrated: { label: 'Not rated', fn: (x) => x.rating === null && inLibrary(x) && !x.watchlist },
};

const SORTS = {
  updated: { label: 'Updated', fn: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '') },
  added: { label: 'Added', fn: (a, b) => (b.addedAt || '').localeCompare(a.addedAt || '') },
  rating: { label: 'Rating', fn: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) },
  title: { label: 'Title', fn: (a, b) => a.title.localeCompare(b.title) },
  year: { label: 'Year', fn: (a, b) => (b.year ?? 0) - (a.year ?? 0) },
};

function loadState() {
  try { return JSON.parse(localStorage.getItem(STATE_KEY)) || {}; } catch { return {}; }
}

export function showProgress(show) {
  let total = 0;
  let watched = 0;
  for (const s of show.seasons || []) {
    for (const e of s.episodes) {
      total++;
      if (e.watched || e.rating !== null) watched++;
    }
  }
  return { total, watched };
}

export function posterCard(item) {
  let sub = item.year ? String(item.year) : '';
  let progress = '';
  if (item.type === 'show') {
    const { total, watched } = showProgress(item);
    if (total) sub += `${sub ? ' · ' : ''}${watched}/${total} ep`;
    if (total && watched) progress = `<span class="tile-progress"><i style="width:${(watched / total) * 100}%"></i></span>`;
  }
  return `
    <a class="tile" href="#/${item.type}/${item.id}" data-id="${item.id}" data-qa-tile>
      <div class="poster">
        ${item.poster ? `<img src="${esc(item.poster)}" alt="" loading="lazy">` : `${icons[item.type === 'movie' ? 'film' : 'tv']}<span class="poster-title">${esc(item.title)}</span>`}
        ${item.rating !== null ? scoreHTML(item.rating, 'tile-score') : ''}
        ${item.favorite ? `<span class="tile-fav">${icons.heart}</span>` : ''}
        ${progress}
        ${qaButtonsHTML(item)}
      </div>
      <div class="tile-title">${esc(item.title)}</div>
      <div class="tile-sub">${esc(sub)}</div>
    </a>`;
}

export async function render(root) {
  setTopbar({ title: 'Library' });
  const state = { type: 'movie', filter: 'all', sort: 'updated', q: '', ...loadState() };
  const save = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify({ ...state, q: '' })); } catch { /* ignore */ } };

  const shownInLibrary = FILTERS.all.fn;
  const [allMovies, allShows, diary] = await Promise.all([db.getAll('movies'), db.getAll('shows'), db.getAll('diary')]);
  const [movies, shows] = [allMovies, allShows].map((list) => list.filter((x) => shownInLibrary(x) || x.favorite));

  root.innerHTML = `
    <div class="lib-layout">
    <div class="lib-main">
    <div id="cw-slot"></div>
    <div class="segmented" id="lib-type">
      <button data-type="movie">Movies <span class="count">${movies.length}</span></button>
      <button data-type="show">TV shows <span class="count">${shows.length}</span></button>
    </div>
    <div class="chips" id="lib-filter">
      ${Object.entries(FILTERS).map(([k, f]) => `<button class="chip" data-filter="${k}">${f.label}</button>`).join('')}
    </div>
    <div class="toolbar">
      <div class="search-box">${icons.search}<input id="lib-q" type="search" placeholder="Filter by title…" autocomplete="off"></div>
      <select id="lib-sort" aria-label="Sort">
        ${Object.entries(SORTS).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join('')}
      </select>
    </div>
    <div id="lib-grid"></div>
    </div>
    ${asideHTML(allMovies, allShows, diary)}
    </div>`;

  mountContinueWatching(root.querySelector('#cw-slot'), allShows);

  const grid = root.querySelector('#lib-grid');
  const sortSel = root.querySelector('#lib-sort');
  sortSel.value = state.sort;

  function draw() {
    root.querySelectorAll('#lib-type button').forEach((b) => b.classList.toggle('active', b.dataset.type === state.type));
    root.querySelectorAll('#lib-filter .chip').forEach((b) => b.classList.toggle('active', b.dataset.filter === state.filter));

    const source = state.type === 'movie' ? movies : shows;
    const q = state.q.toLowerCase();
    const list = source
      .filter(FILTERS[state.filter].fn)
      .filter((x) => !q || x.title.toLowerCase().includes(q))
      .sort(SORTS[state.sort].fn);

    if (!source.length) {
      grid.innerHTML = emptyState({
        icon: icons[state.type === 'movie' ? 'film' : 'tv'],
        title: state.type === 'movie' ? 'No movies yet' : 'No TV shows yet',
        text: 'Search for something you have watched and rate it.',
        action: `<a class="btn btn-primary" href="#/search">${icons.plus} Add ${state.type === 'movie' ? 'a movie' : 'a show'}</a>`,
      });
      return;
    }
    grid.innerHTML = list.length
      ? `<p class="faint small list-count">${list.length} ${list.length === 1 ? 'title' : 'titles'}</p><div class="grid"></div>`
      : emptyState({ icon: icons.search, title: 'Nothing here', text: 'No titles match this filter.' });
    if (list.length) renderInChunks(grid.querySelector('.grid'), list, posterCard, { size: 60 });
  }

  bindQuickActions(grid, (tile) => {
    const item = [...movies, ...shows].find((x) => x.id === tile.dataset.id);
    return item ? { result: item, own: item } : null;
  }, () => draw());

  root.querySelector('#lib-type').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.type = b.dataset.type;
    save();
    draw();
  });
  root.querySelector('#lib-filter').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    state.filter = b.dataset.filter;
    save();
    draw();
  });
  sortSel.addEventListener('change', () => { state.sort = sortSel.value; save(); draw(); });
  root.querySelector('#lib-q').addEventListener('input', (e) => { state.q = e.target.value.trim(); draw(); });

  draw();
}

/** Side panel for wide screens: this month, recently logged, watchlist. */
function asideHTML(movies, shows, diary) {
  const month = todayISO().slice(0, 7);
  const events = collectWatches({ movies, shows, diary }).filter((e) => inPeriod(e, { mode: 'month', key: month }));
  const s = summarize(events);
  const media = new Map([...movies, ...shows].map((m) => [m.id, m]));
  const recent = diary
    .filter((e) => media.has(e.mediaId))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.addedAt || '').localeCompare(a.addedAt || ''))
    .slice(0, 5);
  const wl = [...movies, ...shows].filter((x) => x.watchlist).sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || '')).slice(0, 6);
  const monthName = new Date().toLocaleDateString(undefined, { month: 'long' });
  const thumb = (item) => `<div class="poster poster-xs">${item.poster ? `<img src="${esc(item.poster)}" alt="" loading="lazy">` : icons[item.type === 'movie' ? 'film' : 'tv']}</div>`;
  return `
    <aside class="lib-aside">
      <section class="card aside-month">
        <span class="label">${esc(monthName)} so far</span>
        <div class="aside-big">${s.totalMinutes ? esc(formatMinutes(s.totalMinutes)) : '0h'}</div>
        <div class="faint small">${pluralize(s.movieCount, 'movie')} · ${pluralize(s.episodeCount, 'episode')}</div>
        <div class="split-bar" aria-hidden="true">${s.totalMinutes ? `
          <i style="width:${(s.movieMinutes / s.totalMinutes) * 100}%;background:var(--series-movie)"></i>
          <i style="width:${(s.tvMinutes / s.totalMinutes) * 100}%;background:var(--series-tv)"></i>` : ''}</div>
        <a class="btn btn-sm btn-block aside-link" href="#/stats">${icons.chart} All stats</a>
      </section>
      ${recent.length ? `
      <section class="card">
        <div class="card-head"><h2 class="card-title">Recently logged</h2><a class="link small" href="#/diary">Diary</a></div>
        <ul class="aside-list">${recent.map((e) => {
          const item = media.get(e.mediaId);
          return `<li><a class="top-row" href="#/${item.type}/${item.id}" data-id="${item.id}">${thumb(item)}
            <div class="top-body"><div class="top-title">${esc(item.title)}</div>
            <div class="faint small">${formatDate(e.date, { day: 'numeric', month: 'short' })} ${e.rating !== null ? starsHTML(e.rating) : ''}</div></div></a></li>`;
        }).join('')}</ul>
      </section>` : ''}
      ${wl.length ? `
      <section class="card">
        <div class="card-head"><h2 class="card-title">On your watchlist</h2><a class="link small" href="#/watchlist">All</a></div>
        <div class="aside-posters">${wl.map((x) => `<a class="tile" href="#/${x.type}/${x.id}" data-id="${x.id}" title="${esc(x.title)}">${thumb(x).replace('poster poster-xs', 'poster')}</a>`).join('')}</div>
      </section>` : ''}
    </aside>`;
}
