// Quick actions on posters: log as watched / rewatch, watchlist, favorite —
// without opening the title.
//  - Mouse: buttons appear when hovering a poster.
//  - Touch: press and hold a poster for a menu (right-click works too).

import * as db from '../db.js';
import { esc } from '../utils.js';
import { icons, openSheet, toast } from '../ui.js';
import { haptic } from '../motion.js';
import { loadTitle, addFromSearch, titleHref } from '../media.js';
import { openLogSheet, watchedBefore } from './log.js';
import { openAddToList } from './addtolist.js';
import { openFollowSheet } from './follow.js';
import * as notify from '../notify.js';
import { canPlan } from '../planner.js';
import { planIt, unplan, offerPlan } from './plan.js';

const storeOf = (type) => (type === 'movie' ? 'movies' : 'shows');
const isWatched = (x) => Boolean(x && (x.watched || x.rating !== null || x.seasons?.some((s) => s.episodes.some((e) => e.watched || e.rating !== null))));
const TIP_KEY = 'tip-longpress';

/** Hover buttons placed inside a poster tile. */
export function qaButtonsHTML(own) {
  return `<div class="qa-btns">
    <button class="qa-btn ${isWatched(own) ? 'on' : ''}" type="button" data-qa="watched" title="${isWatched(own) ? 'Log a rewatch' : 'Mark as watched'}" aria-label="Mark as watched">${isWatched(own) ? icons.repeat : icons.check}</button>
    <button class="qa-btn ${own?.watchlist ? 'on' : ''}" type="button" data-qa="watchlist" title="${own?.watchlist ? 'Remove from watchlist' : 'Add to watchlist'}" aria-label="Watchlist">${icons.bookmark}</button>
  </div>`;
}

// ---------- Status (watched / in progress / watchlist / rewatched) ----------

// Diary entries per library item, for "Rewatched ×N". Loaded on demand and
// dropped whenever something is saved.
let watchCounts = null;
let countsLoading = null;
export function loadWatchCounts() {
  if (watchCounts) return Promise.resolve(watchCounts);
  if (!countsLoading) {
    countsLoading = db.getAll('diary').then((entries) => {
      const m = new Map();
      for (const e of entries) m.set(e.mediaId, (m.get(e.mediaId) || 0) + 1);
      watchCounts = m;
      return m;
    }).finally(() => { countsLoading = null; });
  }
  return countsLoading;
}
if (typeof window !== 'undefined') window.addEventListener('db-saved', () => { watchCounts = null; });

/** { kind, label } describing where a title stands for you, or null. */
export function statusOf(own) {
  if (!own) return null;
  if (own.type === 'show' && own.seasons?.length) {
    const eps = own.seasons.flatMap((s) => s.episodes);
    const seen = eps.filter((e) => e.watched || e.rating !== null).length;
    if (own.watched || (eps.length && seen === eps.length)) return { kind: 'watched', label: 'Watched' };
    if (seen) return { kind: 'progress', label: `Watching · ${seen}/${eps.length}`, pct: (seen / eps.length) * 100 };
  } else if (isWatched(own)) {
    const n = watchCounts?.get(own.id) || 0;
    return n >= 2 ? { kind: 'rewatched', label: `Rewatched ×${n}` } : { kind: 'watched', label: 'Watched' };
  }
  if (own.watchlist) return { kind: 'watchlist', label: 'On watchlist' };
  return null;
}

const STATUS_ICONS = { watched: icons.check, rewatched: icons.repeat, progress: icons.tv, watchlist: icons.bookmark };

/** Coloured bar with text across the top of a poster. */
export function statusBarHTML(own) {
  const st = statusOf(own);
  if (!st) return '';
  return `<span class="status-bar s-${st.kind}"${st.pct ? ` style="--pct:${st.pct.toFixed(1)}%"` : ''}>${STATUS_ICONS[st.kind]}<span>${esc(st.label)}</span></span>`;
}

/** Same status as a pill for list rows (search results). */
export function statusPillHTML(own) {
  const st = statusOf(own);
  return st ? `<span class="status-pill s-${st.kind}">${STATUS_ICONS[st.kind]}${esc(st.label)}</span>` : '';
}

/** Back-compat name: posters elsewhere use the bar now. */
export const statusBadgeHTML = statusBarHTML;

/** The library record for a title, or a freshly loaded (unsaved) preview. */
async function recordFor(entry) {
  if (entry.own) return entry.own;
  return loadTitle(entry.result.type, entry.result.sourceId);
}

async function doWatched(entry) {
  const item = await recordFor(entry);
  const res = await openLogSheet(item);
  if (res === 'saved') entry.own = item;
  return res === 'saved';
}

async function doWatchlist(entry) {
  if (entry.own?.watchlist) {
    entry.own.watchlist = false;
    await db.put(storeOf(entry.own.type), entry.own);
    toast(`Removed “${entry.result.title}” from watchlist`);
  } else if (entry.own) {
    entry.own.watchlist = true;
    await db.put(storeOf(entry.own.type), entry.own);
    toast(`Added “${entry.result.title}” to watchlist`);
  } else {
    entry.own = await addFromSearch(entry.result, { watchlist: true });
    toast(`Added “${entry.result.title}” to watchlist`);
  }
  haptic();
  if (entry.own.watchlist) await offerPlan(entry.own);
  return true;
}

async function doFavorite(entry) {
  const item = await recordFor(entry);
  item.favorite = !item.favorite;
  await db.put(storeOf(item.type), item);
  entry.own = item;
  toast(item.favorite ? 'Added to favorites' : 'Removed from favorites');
  haptic();
  return true;
}

/** Menu shown on long-press / right-click. */
async function openMenu(entry) {
  const r = entry.result;
  const again = entry.own ? await watchedBefore(entry.own) : false;
  // Release notifications: unreleased movies, shows with episodes to come.
  const target = entry.own || r;
  const follows = Boolean(entry.own?.notify);
  const canNotify = r.sourceId && (follows || (r.type === 'movie' ? notify.isUnreleased(target) : !entry.own || notify.hasMoreToCome(entry.own)));
  const notifyLabel = r.type === 'movie'
    ? (follows ? 'Stop release notification' : 'Notify me when it\'s out')
    : (follows ? 'Notification settings…' : 'Notify me about new episodes');
  const action = await openSheet((sheet, close) => {
    sheet.insertAdjacentHTML('beforeend', `
      <div class="qa-head">
        <div class="poster poster-sm">${r.poster ? `<img src="${esc(r.poster)}" alt="">` : icons[r.type === 'movie' ? 'film' : 'tv']}</div>
        <div><h2>${esc(r.title)}</h2><p class="sheet-sub">${[r.year, r.type === 'show' ? 'TV show' : 'Movie'].filter(Boolean).join(' · ')}</p></div>
      </div>
      <div class="menu">
        <button class="menu-item" data-a="watched">${again ? icons.repeat : icons.check}<span>${again ? 'Log a rewatch…' : 'Mark as watched…'}</span></button>
        <button class="menu-item" data-a="watchlist">${icons.bookmark}<span>${entry.own?.watchlist ? 'Remove from watchlist' : 'Add to watchlist'}</span></button>
        <button class="menu-item" data-a="favorite">${icons.heart}<span>${entry.own?.favorite ? 'Remove from favorites' : 'Add to favorites'}</span></button>
        ${canNotify ? `<button class="menu-item" data-a="notify">${follows && r.type === 'movie' ? icons.bellOff : icons.bell}<span>${notifyLabel}</span></button>` : ''}
        ${r.sourceId && canPlan(target) ? `<button class="menu-item" data-a="plan">${icons.ticket}<span>${entry.own?.plan ? 'Remove from planner' : 'Add to cinema planner'}</span></button>` : ''}
        <button class="menu-item" data-a="lists">${icons.list}<span>Add to a list…</span></button>
        <button class="menu-item" data-a="open">${icons.film}<span>Open</span></button>
      </div>`);
    sheet.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => close(b.dataset.a); });
  });
  if (action === 'open') { location.hash = titleHref(r, entry.own); return false; }
  if (action === 'lists') { await openAddToList(entry.own || r); return false; }
  if (action === 'plan') {
    try {
      if (entry.own?.plan) { await unplan(entry.own); return true; }
      // A show is only saved once a season is picked
      const item = entry.own || (r.type === 'movie' ? await addFromSearch(r) : await loadTitle('show', r.sourceId));
      if (!await planIt(item)) return false;
      entry.own = item;
      return true;
    } catch (err) {
      toast(err.message);
      return false;
    }
  }
  if (action === 'notify') {
    try {
      if (follows && r.type === 'show') { await openFollowSheet(entry.own); return true; }
      if (follows) { await notify.unfollow(entry.own); toast('You won\'t be notified'); return true; }
      const item = entry.own || await addFromSearch(r);
      await notify.follow(item, 'all');
      entry.own = item;
      haptic();
      toast(r.type === 'movie' ? 'We\'ll let you know when it\'s out' : 'You\'ll be notified about new episodes');
      return true;
    } catch (err) {
      toast(err.message);
      return false;
    }
  }
  return run(action, entry);
}

async function run(action, entry) {
  try {
    if (action === 'watched') return await doWatched(entry);
    if (action === 'watchlist') return await doWatchlist(entry);
    if (action === 'favorite') return await doFavorite(entry);
  } catch (err) {
    toast(err.message);
  }
  return false;
}

/**
 * Wire quick actions for every `[data-qa-tile]` inside `container`.
 * getEntry(tile) → { result: {type, sourceId, title, year, poster}, own } | null
 * onChange(tile, entry) is called after something changed (refresh badges).
 */
export function bindQuickActions(container, getEntry, onChange = () => {}) {
  if (!container) return;
  container.dataset.qaRoot = '';
  // Only handle tiles that belong to this container (shelves can be nested).
  const tileOf = (target) => {
    const tile = target.closest('[data-qa-tile]');
    return tile && tile.closest('[data-qa-root]') === container ? tile : null;
  };
  let suppressClick = false;
  let timer = null;
  let start = null;

  const fire = async (tile) => {
    const entry = getEntry(tile);
    if (!entry) return;
    haptic(15);
    tile.classList.add('qa-pressed');
    setTimeout(() => tile.classList.remove('qa-pressed'), 250);
    if (await openMenu(entry)) onChange(tile, entry);
  };

  // Buttons (mouse hover)
  container.addEventListener('click', async (e) => {
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
      return;
    }
    const btn = e.target.closest('[data-qa]');
    const tile = btn && tileOf(btn);
    if (!tile) return;
    e.preventDefault();
    e.stopPropagation();
    const entry = getEntry(tile);
    if (!entry) return;
    btn.classList.add('busy');
    const changed = await run(btn.dataset.qa, entry);
    btn.classList.remove('busy');
    if (changed) onChange(tile, entry);
  }, true);

  // Long-press (touch)
  container.addEventListener('touchstart', (e) => {
    const tile = tileOf(e.target);
    if (!tile || e.touches.length > 1) return;
    start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      suppressClick = true;
      fire(tile);
    }, 480);
  }, { passive: true });
  const cancel = () => { clearTimeout(timer); timer = null; };
  container.addEventListener('touchmove', (e) => {
    if (!start || !timer) return;
    const t = e.touches[0];
    if (Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10) cancel();
  }, { passive: true });
  container.addEventListener('touchend', (e) => {
    cancel();
    if (suppressClick) {
      // Stop the browser's follow-up click: it would land on the menu's backdrop.
      e.preventDefault();
      setTimeout(() => { suppressClick = false; }, 400);
    }
  }, { passive: false });
  container.addEventListener('touchcancel', cancel);

  // Right-click on desktop, long-press on Android
  container.addEventListener('contextmenu', (e) => {
    const tile = tileOf(e.target);
    if (!tile) return;
    e.preventDefault();
    if (timer || suppressClick) return; // the touch timer handles it
    fire(tile);
  });

  // One-time hint for touch screens
  if (matchMedia('(hover: none)').matches && container.querySelector('[data-qa-tile]')) {
    try {
      if (!localStorage.getItem(TIP_KEY)) {
        localStorage.setItem(TIP_KEY, '1');
        setTimeout(() => toast('Tip: press and hold a poster for quick actions'), 900);
      }
    } catch { /* ignore */ }
  }
}

/** Refresh the badge + hover buttons of a tile after an action. */
export function refreshTile(tile, own) {
  const poster = tile.querySelector('.poster');
  const paintStatus = () => {
    poster?.querySelector('.status-bar')?.remove();
    poster?.insertAdjacentHTML('afterbegin', statusBarHTML(own));
  };
  paintStatus();
  loadWatchCounts().then(paintStatus); // "Rewatched ×N" needs fresh diary counts
  const btns = tile.querySelector('.qa-btns');
  if (btns) btns.outerHTML = qaButtonsHTML(own);
}
