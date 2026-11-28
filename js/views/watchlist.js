import { setTopbar, icons, emptyState, openSheet } from '../ui.js';
import { esc } from '../utils.js';
import * as db from '../db.js';
import { posterCard } from './library.js';

const STATE_KEY = 'watchlist-state';
const SORTS = {
  added: { label: 'Recently added', fn: (a, b) => (b.addedAt || '').localeCompare(a.addedAt || '') },
  oldest: { label: 'Oldest added', fn: (a, b) => (a.addedAt || '').localeCompare(b.addedAt || '') },
  title: { label: 'Title', fn: (a, b) => a.title.localeCompare(b.title) },
  year: { label: 'Release year', fn: (a, b) => (b.year ?? 0) - (a.year ?? 0) },
};

export async function render(root) {
  setTopbar({ title: 'Watchlist', actions: `<button class="icon-btn" id="shuffle" aria-label="Pick something at random">${icons.repeat}</button>` });
  let state = { type: 'all', sort: 'added' };
  try { state = { ...state, ...JSON.parse(localStorage.getItem(STATE_KEY)) }; } catch { /* ignore */ }
  const saveState = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { /* ignore */ } };

  const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
  const all = [...movies, ...shows].filter((x) => x.watchlist);

  if (!all.length) {
    document.getElementById('shuffle').hidden = true;
    root.innerHTML = emptyState({
      icon: icons.bookmark,
      title: 'Your watchlist is empty',
      text: 'Tap the bookmark next to a search result, or the Watchlist button on a title, to save it for later.',
      action: `<a class="btn btn-primary" href="#/search">${icons.search} Find something</a>`,
    });
    return;
  }

  root.innerHTML = `
    <div class="toolbar diary-toolbar">
      <div class="chips" id="w-type">
        <button class="chip" data-type="all">All <span class="count">${all.length}</span></button>
        <button class="chip" data-type="movie">Movies <span class="count">${all.filter((x) => x.type === 'movie').length}</span></button>
        <button class="chip" data-type="show">TV <span class="count">${all.filter((x) => x.type === 'show').length}</span></button>
      </div>
      <select id="w-sort" aria-label="Sort">
        ${Object.entries(SORTS).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join('')}
      </select>
    </div>
    <div id="w-grid"></div>`;

  const grid = root.querySelector('#w-grid');
  const sortSel = root.querySelector('#w-sort');
  sortSel.value = state.sort;

  const visible = () => all
    .filter((x) => state.type === 'all' || x.type === state.type)
    .sort(SORTS[state.sort].fn);

  function draw() {
    root.querySelectorAll('#w-type .chip').forEach((c) => c.classList.toggle('active', c.dataset.type === state.type));
    const list = visible();
    grid.innerHTML = list.length
      ? `<div class="grid" style="margin-top:12px">${list.map(posterCard).join('')}</div>`
      : emptyState({ icon: icons.bookmark, title: 'Nothing here', text: 'No titles of this type on your watchlist.' });
  }

  root.querySelector('#w-type').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    state.type = c.dataset.type;
    saveState();
    draw();
  });
  sortSel.addEventListener('change', () => { state.sort = sortSel.value; saveState(); draw(); });

  document.getElementById('shuffle').onclick = () => {
    const list = visible();
    if (!list.length) return;
    let pick = list[Math.floor(Math.random() * list.length)];
    openSheet((sheet, close) => {
      const paint = () => {
        sheet.innerHTML = `
          <div class="sheet-handle"></div>
          <h2>Tonight's pick</h2>
          <div class="pick">
            <div class="poster">${pick.poster ? `<img src="${esc(pick.poster)}" alt="">` : icons[pick.type === 'movie' ? 'film' : 'tv']}</div>
            <div>
              <div class="pick-title">${esc(pick.title)}</div>
              <div class="faint">${pick.year || ''} · ${pick.type === 'movie' ? 'Movie' : 'TV show'}</div>
            </div>
          </div>
          <div class="btn-row">
            <button class="btn" id="again">${icons.repeat} Another</button>
            <a class="btn btn-primary" href="#/${pick.type}/${pick.id}">Open</a>
          </div>`;
        sheet.querySelector('#again').onclick = () => {
          if (list.length > 1) {
            let next;
            do { next = list[Math.floor(Math.random() * list.length)]; } while (next === pick);
            pick = next;
          }
          paint();
        };
      };
      paint();
      void close;
    });
  };

  draw();
}
