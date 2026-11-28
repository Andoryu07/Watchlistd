// Building blocks shared by the movie and TV show detail pages.

import { esc, debounce, formatRating } from '../utils.js';
import { icons, openSheet, confirmSheet, toast } from '../ui.js';
import { scoreRingHTML } from './rating.js';
import { refreshIfStale } from '../media.js';
import { pop, haptic } from '../motion.js';
import * as db from '../db.js';

export function heroHTML(item, metaLine) {
  const bg = item.backdrop
    ? `<img src="${esc(item.backdrop)}" alt="">`
    : (item.poster ? `<img class="blur" src="${esc(item.poster)}" alt="">` : '');
  return `
    <header class="hero">
      <div class="hero-backdrop">${bg}</div>
      <div class="hero-main">
        <div class="poster hero-poster" data-vt="poster">${item.poster ? `<img src="${esc(item.poster)}" alt="">` : icons[item.type === 'movie' ? 'film' : 'tv']}</div>
        <div class="hero-text">
          <div class="hero-kicker">${item.type === 'movie' ? 'Movie' : 'TV show'}</div>
          <h1 class="hero-title">${esc(item.title)}</h1>
          ${item.originalTitle ? `<div class="faint small">${esc(item.originalTitle)}</div>` : ''}
          <div class="hero-meta">${metaLine}</div>
        </div>
        <div class="hero-rings">
          <div class="hero-ring public" id="public-ring" ${item.publicRating ? '' : 'hidden'}>${publicRingHTML(item)}</div>
          <div class="hero-ring" id="hero-ring">${scoreRingHTML(item.rating)}</div>
        </div>
      </div>
      ${item.genres?.length ? `<div class="hero-genres">${item.genres.map((g) => `<span>${esc(g)}</span>`).join('')}</div>` : ''}
    </header>`;
}

function publicRingHTML(item) {
  const pr = item.publicRating;
  return scoreRingHTML(pr ? pr.value : null, pr ? pr.source : 'Public', `${pr ? pr.source : 'Public'} rating`);
}

export function formatVotes(n) {
  if (!n) return '';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M votes`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k votes`;
  return `${n} vote${n === 1 ? '' : 's'}`;
}

/** "Public 8.4 · 35k votes — you +0.6" line shown under the rating input. */
export function compareHTML(pub, mine, source = 'TMDB', votes = 0) {
  if (pub === null || pub === undefined) return '';
  const diff = mine === null || mine === undefined ? null : Math.round((mine - pub) * 10) / 10;
  const diffText = diff === null ? '' : diff === 0
    ? '<span class="cmp-diff same">Same as everyone</span>'
    : `<span class="cmp-diff ${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '▲' : '▼'} ${formatRating(Math.abs(diff))} ${diff > 0 ? 'above' : 'below'} average</span>`;
  return `
    <div class="cmp">
      <span class="cmp-label">${esc(source)} users</span>
      <span class="cmp-score">${formatRating(pub)}<small>/10</small></span>
      ${votes ? `<span class="faint small">${formatVotes(votes)}</span>` : ''}
      ${diffText}
    </div>`;
}

/** Update the public ring + comparison after a background refresh. */
export function updatePublic(root, item) {
  const ring = root.querySelector('#public-ring');
  if (ring) {
    ring.hidden = !item.publicRating;
    ring.innerHTML = publicRingHTML(item);
  }
  const cmp = root.querySelector('#compare');
  if (cmp) {
    const pr = item.publicRating;
    cmp.innerHTML = pr ? compareHTML(pr.value, item.rating, pr.source, pr.votes) : '';
  }
}

/**
 * Fetch fresh details (public rating, episode info) in the background when
 * they're stale. Re-renders the page if the user hasn't touched it yet,
 * otherwise only updates the public score.
 */
export function backgroundRefresh(root, item, rerender) {
  let touched = false;
  const mark = () => { touched = true; };
  root.addEventListener('pointerdown', mark, { once: true });
  root.addEventListener('input', mark, { once: true });
  refreshIfStale(item).then((updated) => {
    if (!updated || !location.hash.endsWith(`/${item.id}`)) return;
    if (touched || document.querySelector('.sheet-backdrop')) updatePublic(root, item);
    else rerender();
  });
}

/** Refresh the score ring after the rating changes. */
export function updateHeroRing(root, value) {
  const el = root.querySelector('#hero-ring');
  if (!el) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = scoreRingHTML(value);
  const bar = el.querySelector('.ring-bar');
  const next = tmp.querySelector('.ring-bar');
  if (bar && next) {
    bar.setAttribute('stroke', next.getAttribute('stroke'));
    bar.setAttribute('stroke-dashoffset', next.getAttribute('stroke-dashoffset'));
    el.querySelector('.ring-value').innerHTML = tmp.querySelector('.ring-value').innerHTML;
  } else {
    el.innerHTML = tmp.innerHTML;
  }
}

export function overviewHTML(item) {
  if (!item.overview) return '';
  return `<p class="overview" id="overview">${esc(item.overview)}</p>`;
}

/** Wire up "show more" on a long overview paragraph. */
export function clampOverview(root) {
  const p = root.querySelector('#overview');
  if (!p) return;
  p.classList.add('clamped');
  requestAnimationFrame(() => {
    if (p.scrollHeight <= p.clientHeight + 2) { p.classList.remove('clamped'); return; }
    p.addEventListener('click', () => p.classList.toggle('clamped'));
  });
}

/** Favorite + watchlist toggle buttons. */
export function toggleButtonsHTML(item) {
  return `
    <div class="action-row">
      <button class="action ${item.favorite ? 'on fav' : ''}" data-toggle="favorite">${icons.heart}<span>${item.favorite ? 'Favorite' : 'Favorite'}</span></button>
      <button class="action ${item.watchlist ? 'on wl' : ''}" data-toggle="watchlist">${icons.bookmark}<span>Watchlist</span></button>
      <button class="action ${item.watched ? 'on seen' : ''}" data-toggle="watched">${icons.check}<span>Watched</span></button>
      <span class="action-slot"></span>
    </div>`;
}

export function bindToggles(root, item, store, onChange = () => {}) {
  root.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.toggle;
      item[key] = !item[key];
      if (key === 'watched' && item.watched && item.watchlist) item.watchlist = false;
      await db.put(store, item);
      syncToggles(root, item);
      if (item[key]) pop(btn.querySelector('svg'));
      haptic();
      const msg = {
        favorite: item.favorite ? 'Added to favorites' : 'Removed from favorites',
        watchlist: item.watchlist ? 'Added to watchlist' : 'Removed from watchlist',
        watched: item.watched ? 'Marked as watched' : 'Marked as not watched',
      }[key];
      toast(msg);
      onChange(key);
    });
  });
}

export function syncToggles(root, item) {
  const cls = { favorite: 'fav', watchlist: 'wl', watched: 'seen' };
  root.querySelectorAll('[data-toggle]').forEach((btn) => {
    const key = btn.dataset.toggle;
    btn.classList.toggle('on', Boolean(item[key]));
    btn.classList.toggle(cls[key], Boolean(item[key]));
  });
}

/** Review text area with autosave. */
export function reviewCardHTML(item) {
  return `
    <section class="card">
      <div class="card-head">
        <h2 class="card-title">Your review</h2>
        <span class="save-state faint small" id="review-state"></span>
      </div>
      <textarea id="review" placeholder="What did you think?">${esc(item.review || '')}</textarea>
    </section>`;
}

export function bindReview(root, item, store) {
  const ta = root.querySelector('#review');
  const state = root.querySelector('#review-state');
  const save = async () => {
    if (ta.value === (item.review || '')) return;
    item.review = ta.value;
    await db.put(store, item);
    state.textContent = 'Saved';
    setTimeout(() => { state.textContent = ''; }, 1500);
  };
  const debounced = debounce(save, 800);
  ta.addEventListener('input', () => { state.textContent = 'Editing…'; debounced(); });
  ta.addEventListener('blur', save);
  return save; // call on view cleanup to flush
}

/** "More" menu in the top bar: edit details / delete. */
export function openMoreMenu(item, store, extraItems = []) {
  return openSheet((sheet, close) => {
    sheet.insertAdjacentHTML('beforeend', `
      <h2>${esc(item.title)}</h2>
      <div class="menu">
        ${extraItems.map((x, i) => `<button class="menu-item" data-extra="${i}">${x.icon || ''}<span>${esc(x.label)}</span></button>`).join('')}
        <button class="menu-item" data-act="edit">${icons.edit}<span>Edit details</span></button>
        <button class="menu-item danger" data-act="delete">${icons.trash}<span>Delete from library</span></button>
      </div>`);
    sheet.querySelectorAll('[data-extra]').forEach((b) => {
      b.onclick = () => { close(); extraItems[Number(b.dataset.extra)].run(); };
    });
    sheet.querySelector('[data-act="edit"]').onclick = () => close('edit');
    sheet.querySelector('[data-act="delete"]').onclick = () => close('delete');
  }).then(async (action) => {
    if (action === 'edit') return editDetails(item, store);
    if (action === 'delete') {
      const ok = await confirmSheet({
        title: `Delete “${item.title}”?`,
        message: 'Your rating, review and diary entries for it will be removed too.',
      });
      if (ok) {
        await db.deleteMedia(store, item.id);
        toast('Deleted');
        history.length > 1 ? history.back() : (location.hash = '#/library');
      }
    }
    return null;
  });
}

function editDetails(item, store) {
  return openSheet((sheet, close) => {
    sheet.insertAdjacentHTML('beforeend', `
      <h2>Edit details</h2>
      <div class="field"><label for="e-title">Title</label><input id="e-title" type="text"></div>
      <div class="field-row">
        <div class="field"><label for="e-year">Year</label><input id="e-year" type="number" inputmode="numeric"></div>
        ${item.type === 'movie' ? '<div class="field"><label for="e-runtime">Runtime (min)</label><input id="e-runtime" type="number" inputmode="numeric"></div>' : ''}
      </div>
      <div class="field"><label for="e-poster">Poster image URL</label><input id="e-poster" type="text" inputmode="url"></div>
      <div class="field"><label for="e-genres">Genres (comma separated)</label><input id="e-genres" type="text"></div>
      <div class="field"><label for="e-overview">Description</label><textarea id="e-overview"></textarea></div>
      <button class="btn btn-primary btn-block" id="e-save">Save</button>`);
    const $ = (s) => sheet.querySelector(s);
    $('#e-title').value = item.title;
    $('#e-year').value = item.year ?? '';
    if ($('#e-runtime')) $('#e-runtime').value = item.runtime ?? '';
    $('#e-poster').value = item.poster ?? '';
    $('#e-genres').value = (item.genres || []).join(', ');
    $('#e-overview').value = item.overview ?? '';
    $('#e-save').onclick = async () => {
      const before = JSON.stringify([item.title, item.year, item.runtime, item.poster, item.genres, item.overview]);
      const snapshot = { title: item.title, year: item.year, runtime: item.runtime, poster: item.poster, genres: (item.genres || []).join(), overview: item.overview };
      item.title = $('#e-title').value.trim() || item.title;
      item.year = Number($('#e-year').value) || null;
      if ($('#e-runtime')) item.runtime = Number($('#e-runtime').value) || null;
      item.poster = $('#e-poster').value.trim() || null;
      item.genres = $('#e-genres').value.split(',').map((g) => g.trim()).filter(Boolean);
      item.overview = $('#e-overview').value.trim();
      // Remember hand-edited fields so automatic refreshes don't overwrite them.
      if (before !== JSON.stringify([item.title, item.year, item.runtime, item.poster, item.genres, item.overview])) {
        const now = { ...item, genres: (item.genres || []).join() };
        const changed = Object.keys(snapshot).filter((k) => String(snapshot[k] ?? '') !== String(now[k] ?? ''));
        item.locked = [...new Set([...(item.locked || []), ...changed])];
      }
      await db.put(store, item);
      close('saved');
    };
  });
}
