import { setTopbar, icons, emptyState } from '../ui.js';
import { esc } from '../utils.js';
import * as db from '../db.js';
import { scoreHTML } from '../components/rating.js';

const STATE_KEY = 'library-state';

const FILTERS = {
  all: { label: 'All', fn: (x) => !x.watchlist || x.watched || x.rating !== null },
  watched: { label: 'Watched', fn: (x) => x.watched || x.rating !== null },
  favorites: { label: 'Favorites', fn: (x) => x.favorite },
  rated: { label: 'Rated', fn: (x) => x.rating !== null },
  unrated: { label: 'Not rated', fn: (x) => x.rating === null && !x.watchlist },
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
    <a class="tile" href="#/${item.type}/${item.id}" data-id="${item.id}">
      <div class="poster">
        ${item.poster ? `<img src="${esc(item.poster)}" alt="" loading="lazy">` : `${icons[item.type === 'movie' ? 'film' : 'tv']}<span class="poster-title">${esc(item.title)}</span>`}
        ${item.rating !== null ? scoreHTML(item.rating, 'tile-score') : ''}
        ${item.favorite ? `<span class="tile-fav">${icons.heart}</span>` : ''}
        ${progress}
      </div>
      <div class="tile-title">${esc(item.title)}</div>
      <div class="tile-sub">${esc(sub)}</div>
    </a>`;
}

export async function render(root) {
  setTopbar({ title: 'Library' });
  const state = { type: 'movie', filter: 'all', sort: 'updated', q: '', ...loadState() };
  const save = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify({ ...state, q: '' })); } catch { /* ignore */ } };

  const inLibrary = FILTERS.all.fn;
  const [movies, shows] = (await Promise.all([db.getAll('movies'), db.getAll('shows')]))
    .map((list) => list.filter((x) => inLibrary(x) || x.favorite));

  root.innerHTML = `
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
    <div id="lib-grid"></div>`;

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
      ? `<p class="faint small list-count">${list.length} ${list.length === 1 ? 'title' : 'titles'}</p><div class="grid">${list.map(posterCard).join('')}</div>`
      : emptyState({ icon: icons.search, title: 'Nothing here', text: 'No titles match this filter.' });
  }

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
