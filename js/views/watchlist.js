import { setTopbar, icons, emptyState, openSheet, renderInChunks } from '../ui.js';
import { esc, placeholderPosterHTML } from '../utils.js';
import * as db from '../db.js';
import { posterCard } from './library.js';
import { bindQuickActions } from '../components/quick.js';
import { shelfHTML, bindShelf } from '../components/detail.js';
import { planned, whenOf, countdown } from '../planner.js';
import { dayLabel } from '../components/plan.js';

/**
 * Suggestions built from the stored recommendations of titles you rated 8+
 * or favorited, skipping anything already in your library. No network needed.
 */
function suggestions(items) {
  const owned = new Set(items.map((x) => x.sourceId).filter(Boolean));
  const liked = items.filter((x) => x.favorite || (x.rating ?? 0) >= 8);
  const score = new Map();
  for (const item of liked) {
    for (const r of item.recommendations || []) {
      if (owned.has(r.sourceId)) continue;
      const cur = score.get(r.sourceId) || { rec: r, hits: 0 };
      cur.hits += 1 + ((item.rating ?? 8) - 8) / 2;
      score.set(r.sourceId, cur);
    }
  }
  return [...score.values()]
    .sort((a, b) => b.hits - a.hits || (b.rec.publicScore ?? 0) - (a.rec.publicScore ?? 0))
    .slice(0, 18)
    .map((x) => x.rec);
}

const STATE_KEY = 'watchlist-state';
const SORTS = {
  added: { label: 'Newest', fn: (a, b) => (b.addedAt || '').localeCompare(a.addedAt || '') },
  oldest: { label: 'Oldest', fn: (a, b) => (a.addedAt || '').localeCompare(b.addedAt || '') },
  title: { label: 'Title', fn: (a, b) => a.title.localeCompare(b.title) },
  year: { label: 'Year', fn: (a, b) => (b.year ?? 0) - (a.year ?? 0) },
};

/** The way to the planner: the next thing on it, or what it's for. */
async function plannerCardHTML() {
  const { next } = await planned();
  const x = next[0];
  const w = x && whenOf(x);
  return `
    <a class="pl-link" href="#/planner">
      <span class="pl-link-art">${next.slice(0, 3).reverse().map((y) => (y.poster ? `<img src="${esc(y.poster)}" alt="">` : `<i>${icons.film}</i>`)).join('') || `<i>${icons.ticket}</i>`}</span>
      <span class="pl-link-body"><b>Cinema planner</b><span>${x ? `${esc(x.title)}${x.plan.season ? ` S${x.plan.season}` : ''}${w.date ? ` · ${esc(dayLabel(w.date))}${w.time ? ` ${esc(w.time)}` : ''}, ${esc(countdown(w.date))}` : ''}` : 'Plan movies and new seasons, with showtimes'}</span></span>
      <span class="pl-link-n">${next.length || icons.next}</span>
    </a>`;
}

export async function render(root) {
  setTopbar({ title: 'Watchlist', actions: `<button class="icon-btn" id="shuffle" aria-label="Pick something at random">${icons.repeat}</button>` });
  let state = { type: 'all', sort: 'added' };
  try { state = { ...state, ...JSON.parse(localStorage.getItem(STATE_KEY)) }; } catch { /* ignore */ }
  const saveState = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { /* ignore */ } };

  const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
  const all = [...movies, ...shows].filter((x) => x.watchlist);
  const library = new Map([...movies, ...shows].filter((x) => x.sourceId).map((x) => [x.sourceId, x]));
  const suggested = suggestions([...movies, ...shows]);
  const mountSuggestions = () => {
    const slot = root.querySelector('#w-suggest');
    if (!slot || !suggested.length) return;
    slot.innerHTML = shelfHTML(suggested, library, 'Suggested for you', {
      layout: 'grid',
      subtitle: 'Based on what you rated 8+ or added to favorites. Tap the bookmark to save one for later.',
    });
    bindShelf(slot.querySelector('.recs'), suggested, library);
  };

  if (!all.length) {
    document.getElementById('shuffle').hidden = true;
    root.innerHTML = await plannerCardHTML() + emptyState({
      icon: icons.bookmark,
      title: 'Your watchlist is empty',
      text: 'Tap the bookmark next to a search result, or the Watchlist button on a title, to save it for later.',
      action: `<a class="btn btn-primary" href="#/search">${icons.search} Find something</a>`,
    }) + '<div id="w-suggest"></div>';
    mountSuggestions();
    return;
  }

  root.innerHTML = `
    ${await plannerCardHTML()}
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
    <div id="w-grid"></div>
    <div id="w-suggest"></div>`;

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
      ? '<div class="grid" style="margin-top:12px"></div>'
      : emptyState({ icon: icons.bookmark, title: 'Nothing here', text: 'No titles of this type on your watchlist.' });
    if (list.length) renderInChunks(grid.querySelector('.grid'), list, (x) => posterCard(x), { size: 60 });
  }

  root.querySelector('#w-type').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    state.type = c.dataset.type;
    saveState();
    draw();
  });
  sortSel.addEventListener('change', () => { state.sort = sortSel.value; saveState(); draw(); });
  // Quick actions: logging something as watched takes it off the watchlist.
  bindQuickActions(grid, (tile) => {
    const item = all.find((x) => x.id === tile.dataset.id);
    return item ? { result: item, own: item } : null;
  }, () => render(root));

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
            <div class="poster">${pick.poster ? `<img src="${esc(pick.poster)}" alt="">` : placeholderPosterHTML(pick.title, pick.year)}</div>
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
  mountSuggestions();
}
