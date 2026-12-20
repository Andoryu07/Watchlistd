// One list: its titles in release order, numbered, with your progress.

import { setTopbar, icons, emptyState, confirmSheet, toast } from '../ui.js';
import { esc, todayISO } from '../utils.js';
import * as db from '../db.js';
import { findList, loadList, deleteList } from '../lists.js';
import { shelfHTML, bindShelf } from '../components/detail.js';
import { statusOf, loadWatchCounts } from '../components/quick.js';
import { titleHref } from '../media.js';
import { sortIcon } from '../components/libfilters.js';

const STATE_KEY = 'list-view';
const isDone = (own) => ['watched', 'rewatched'].includes(statusOf(own)?.kind);

export async function render(root, key) {
  const list = findList(key);
  if (!list) {
    setTopbar({ title: 'List', back: true });
    root.innerHTML = emptyState({ icon: icons.list, title: 'List not found', text: 'It may have been deleted.', action: '<a class="btn btn-primary" href="#/lists">All lists</a>' });
    return;
  }
  setTopbar({
    title: list.name,
    back: true,
    actions: `<button class="icon-btn" id="l-refresh" aria-label="Update list">${icons.refresh}</button>${list.custom ? `<button class="icon-btn" id="l-delete" aria-label="Delete list">${icons.trash}</button>` : ''}`,
  });
  let state = { filter: 'all', order: 'asc' };
  try { state = { ...state, ...JSON.parse(sessionStorage.getItem(STATE_KEY)) }; } catch { /* ignore */ }

  root.innerHTML = `<div class="list-head card"><div class="sk-line"></div><div class="sk-line short"></div></div>
    <div class="grid trending-skeleton">${'<div class="tile skeleton"><div class="poster"></div><div class="sk-line"></div></div>'.repeat(6)}</div>`;

  let items;
  const load = async (force = false) => {
    try {
      items = await loadList(list, { force });
    } catch (err) {
      root.innerHTML = emptyState({
        icon: icons.list,
        title: navigator.onLine ? 'Couldn\'t load this list' : 'You\'re offline',
        text: err.message,
        action: '<button class="btn btn-primary" id="l-retry">Try again</button>',
      });
      root.querySelector('#l-retry').onclick = () => load(true);
      return;
    }
    if (location.hash !== `#/list/${encodeURIComponent(key)}` && location.hash !== `#/list/${key}`) return;
    await draw();
  };

  async function draw() {
    await loadWatchCounts().catch(() => {});
    const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
    const library = new Map([...movies, ...shows].filter((x) => x.sourceId).map((x) => [x.sourceId, x]));
    const today = todayISO();
    const released = items.filter((x) => x.date && x.date <= today);
    const done = items.filter((x) => isDone(library.get(x.sourceId)));
    const watching = items.filter((x) => statusOf(library.get(x.sourceId))?.kind === 'progress');
    const queued = items.filter((x) => statusOf(library.get(x.sourceId))?.kind === 'watchlist');
    const next = released.find((x) => !isDone(library.get(x.sourceId)));
    const pct = items.length ? Math.round((done.length / items.length) * 100) : 0;
    const number = new Map(items.map((x, i) => [x.sourceId, i + 1])); // release-order position

    const shown = items
      .filter((x) => {
        const own = library.get(x.sourceId);
        if (state.filter === 'todo') return !isDone(own);
        if (state.filter === 'done') return isDone(own);
        return true;
      });
    if (state.order === 'desc') shown.reverse();

    root.innerHTML = `
      <section class="card list-head" style="--lc:${list.color || '#c6f432'}">
        <div class="list-head-top">
          <div>
            <div class="hero-kicker">${list.custom ? 'Your list' : 'List'}</div>
            ${list.blurb ? `<p class="muted small">${esc(list.blurb)}</p>` : ''}
          </div>
          <div class="list-pct"><b>${pct}%</b><span class="mono-label">done</span></div>
        </div>
        <div class="progress"><i style="width:${pct}%"></i></div>
        <div class="list-counts mono-label">
          <span>${items.length} titles</span><span>${done.length} watched</span>
          ${watching.length ? `<span>${watching.length} in progress</span>` : ''}
          ${queued.length ? `<span>${queued.length} on watchlist</span>` : ''}
        </div>
        ${next ? `<a class="list-next" href="${titleHref(next, library.get(next.sourceId))}">
          <span class="mono-label">Next up · #${number.get(next.sourceId)}</span>
          <b>${esc(next.title)}</b> <span class="faint">${next.year || ''}</span></a>`
          : items.length && done.length === items.length ? '<p class="list-done">All watched. Nice.</p>' : ''}
      </section>
      <div class="toolbar list-toolbar">
        <div class="chips" id="l-filter">
          <button class="chip" data-f="all">All <span class="count">${items.length}</span></button>
          <button class="chip" data-f="todo">To watch <span class="count">${items.length - done.length}</span></button>
          <button class="chip" data-f="done">Watched <span class="count">${done.length}</span></button>
        </div>
        <button class="icon-btn dir-btn" id="l-order" aria-label="${state.order === 'asc' ? 'Oldest first' : 'Newest first'}" title="${state.order === 'asc' ? 'Oldest first' : 'Newest first'}">${sortIcon(state.order)}</button>
      </div>
      <div id="l-grid"></div>
      ${items.length ? `<p class="faint small center list-foot">From TMDB${items.some((x) => !x.date || x.date > today) ? ' · unreleased titles show their release date' : ''}.</p>` : ''}`;

    root.querySelectorAll('#l-filter .chip').forEach((c) => c.classList.toggle('active', c.dataset.f === state.filter));
    const grid = root.querySelector('#l-grid');
    grid.innerHTML = shown.length
      ? shelfHTML(shown, library, '', { layout: 'grid', numbers: shown.map((x) => number.get(x.sourceId)) })
      : emptyState({ icon: icons.list, title: state.filter === 'done' ? 'Nothing watched yet' : 'Nothing left', text: state.filter === 'done' ? 'Titles you watch from this list show up here.' : 'You\'ve watched everything on this list.' });
    if (shown.length) bindShelf(grid.querySelector('.recs'), shown, library);

    root.querySelector('#l-filter').onclick = (e) => {
      const c = e.target.closest('[data-f]');
      if (!c) return;
      state.filter = c.dataset.f;
      save();
      draw();
    };
    root.querySelector('#l-order').onclick = () => {
      state.order = state.order === 'asc' ? 'desc' : 'asc';
      save();
      draw();
    };
  }
  const save = () => { try { sessionStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { /* ignore */ } };

  document.getElementById('l-refresh').onclick = async () => {
    if (!navigator.onLine) { toast('You\'re offline'); return; }
    toast('Updating list…');
    await load(true);
  };
  const del = document.getElementById('l-delete');
  if (del) {
    del.onclick = async () => {
      const ok = await confirmSheet({ title: `Delete “${list.name}”?`, message: 'Only the list goes; titles in your library stay.', confirmLabel: 'Delete' });
      if (!ok) return;
      deleteList(list.key);
      toast('List deleted');
      location.replace('#/lists');
    };
  }

  // Watching something from the list updates the numbers when you come back.
  let redraw = null;
  const onSaved = () => {
    if (!items) return;
    clearTimeout(redraw);
    redraw = setTimeout(() => { if (root.isConnected) draw(); }, 400);
  };
  window.addEventListener('db-saved', onSaved);
  await load();
  return () => window.removeEventListener('db-saved', onSaved);
}
