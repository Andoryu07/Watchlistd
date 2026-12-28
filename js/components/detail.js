// Building blocks shared by the movie and TV show detail pages.

import { esc, debounce, formatRating, placeholderPosterHTML } from '../utils.js';
import { icons, openSheet, confirmSheet, toast } from '../ui.js';
import { scoreRingHTML } from './rating.js';
import { refreshIfStale, hasPreview, loadTitle, titleHref } from '../media.js';
import { imdbUrl, imdbDataAt } from '../imdb.js';
import { pop, haptic } from '../motion.js';
import { qaButtonsHTML, statusBarHTML, bindQuickActions, refreshTile, loadWatchCounts } from './quick.js';
import { stickersHTML } from './stickers.js';
import { openAddToList } from './addtolist.js';
import { shareTitleCard } from './sharecard.js';
import { addImdbScores } from '../imdb.js';
import { showTime, formatMinutes } from '../stats.js';
import { offerPlan, redrawPlanStrip } from './plan.js';
import * as db from '../db.js';

const TMDB_IMAGE = /^(https:\/\/image\.tmdb\.org\/t\/p\/)w\d+(\/.+)$/;

/**
 * The backdrop: a tiny blurred version shows at once, the sharp one fades in
 * over it. The browser picks the size that fits the screen (up to 1920px).
 */
function backdropHTML(item) {
  if (!item.backdrop) return `<div class="hero-backdrop">${item.poster ? `<img class="blur" src="${esc(item.poster)}" alt="">` : ''}</div>`;
  const m = TMDB_IMAGE.exec(item.backdrop);
  if (!m) return `<div class="hero-backdrop"><img src="${esc(item.backdrop)}" alt="" fetchpriority="high"></div>`;
  const [, base, path] = m;
  return `<div class="hero-backdrop has-low" style="--low:url('${esc(`${base}w300${path}`)}')">
    <img srcset="${esc([780, 1280, 1920].map((w) => `${base}w${w}${path} ${w}w`).join(', '))}" sizes="100vw" src="${esc(`${base}w1280${path}`)}" alt="" fetchpriority="high" decoding="async"></div>`;
}

/** An episode's picture, sharp enough for the sheet (the saved links are thumbnails). */
export function stillHTML(url) {
  if (!url) return '';
  const m = TMDB_IMAGE.exec(url);
  const img = m
    ? `<img srcset="${esc([780, 1280].map((w) => `${m[1]}w${w}${m[2]} ${w}w`).join(', '))}" sizes="(min-width: 620px) 600px, 100vw" src="${esc(`${m[1]}w780${m[2]}`)}" alt="">`
    : `<img src="${esc(url.replace('/medium_landscape/', '/original_untouched/'))}" alt="">`;
  return `<div class="ep-still has-low" style="--low:url('${esc(url)}')">${img}</div>`;
}

/** "Clay Kaytis, Fergal Reilly" or, for a long list, "James Gunn, Peter Farrelly +10". */
export function shortNames(names, max = 2) {
  const list = names || [];
  return list.length <= max + 1 ? list.map(esc).join(', ') : `${list.slice(0, max).map(esc).join(', ')} <span class="faint">+${list.length - max}</span>`;
}

/** Shrink a long title so it takes two lines at most (more only when it's very long). */
export function fitTitle(root) {
  const el = root.querySelector('.hero-title');
  if (!el) return;
  const fit = () => {
    el.style.fontSize = '';
    el.style.overflowWrap = 'normal'; // a word that's too wide should shrink, not break
    const start = parseFloat(getComputedStyle(el).fontSize);
    const min = Math.min(start, 18);
    let size = start;
    const fits = (max) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight) * (max + 0.4);
    while (size > min && !fits(size < 24 ? 3 : 2)) { size = Math.max(min, size - 1.5); el.style.fontSize = `${size}px`; }
    el.style.overflowWrap = '';
  };
  fit();
  document.fonts?.ready.then(() => { if (el.isConnected) fit(); });
  const onResize = () => (el.isConnected ? fit() : window.removeEventListener('resize', onResize));
  window.addEventListener('resize', onResize);
}

export function heroHTML(item, metaLine) {
  return `
    <header class="hero">
      ${backdropHTML(item)}
      <div class="hero-main">
        <div class="poster hero-poster" data-vt="poster">${item.poster ? `<img src="${esc(item.poster)}" alt="">` : placeholderPosterHTML(item.title, item.year)}</div>
        <div class="hero-text">
          <div class="hero-kicker">${item.type === 'movie' ? 'Movie' : 'TV show'}</div>
          <h1 class="hero-title">${esc(item.title)}</h1>
          ${item.originalTitle ? `<div class="hero-original faint small">${esc(item.originalTitle)}</div>` : ''}
          <div class="hero-meta">${metaLine}</div>
          <div id="imdb-slot" class="score-chips score-chips-wide">${scoreChipsHTML(item)}</div>
          ${item.tagline ? `<div class="hero-tagline">${esc(item.tagline)}</div>` : ''}
        </div>
        <div class="hero-rings">
          <button type="button" class="hero-ring" id="hero-ring" title="Rate it">${scoreRingHTML(item.rating)}</button>
        </div>
      </div>
      <div class="score-chips score-chips-narrow">${scoreChipsHTML(item)}</div>
      ${item.genres?.length ? `<div class="hero-genres">${item.genres.map((g) => `<a href="#/genre/${item.type}/${encodeURIComponent(g)}">${esc(g)}</a>`).join('')}</div>` : ''}
    </header>`;
}

/** Where a title's public (TMDB / TVmaze) rating comes from, as a link. */
function publicUrl(item) {
  const [src, id] = (item.sourceId || '').split(':');
  if (src === 'tmdb') return `https://www.themoviedb.org/${item.type === 'movie' ? 'movie' : 'tv'}/${id}`;
  if (src === 'tvmaze') return `https://www.tvmaze.com/shows/${id}`;
  return null;
}

/** TMDB (or TVmaze) badge in the same style as the IMDb one. */
export function publicChipHTML(item) {
  const pr = item.publicRating;
  if (!pr) return '';
  const source = pr.source || 'TMDB';
  const inner = `<b>${esc(source)}</b><span>${formatRating(pr.value)}</span>${pr.votes ? `<small>${shortVotes(pr.votes)}</small>` : ''}`;
  const cls = `imdb-chip public-chip ${source === 'TVmaze' ? 'tvmaze' : 'tmdb'}`;
  const url = publicUrl(item);
  const title = `${source} rating${pr.votes ? ` · ${formatVotes(pr.votes)}` : ''}`;
  return url
    ? `<a class="${cls}" href="${url}" target="_blank" rel="noopener" title="${esc(title)}">${inner}</a>`
    : `<span class="${cls}" title="${esc(title)}">${inner}</span>`;
}

/** IMDb and TMDB chips side by side in the title header. */
export const scoreChipsHTML = (item) => imdbChipHTML(item) + publicChipHTML(item);

function shortVotes(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

/** Yellow IMDb badge linking to the title on imdb.com. */
export function imdbChipHTML(item) {
  const r = item.imdbRating;
  if (!r) return '';
  const short = shortVotes(r.votes);
  const inner = `<b>IMDb</b><span>${formatRating(r.value)}</span><small>${short}</small>`;
  // Titles opened from the offline catalog know the rating but not the IMDb id yet.
  return item.imdbId
    ? `<a class="imdb-chip" href="${imdbUrl(item.imdbId)}" target="_blank" rel="noopener" title="IMDb rating · ${formatVotes(r.votes)}">${inner}</a>`
    : `<span class="imdb-chip" title="IMDb rating · ${formatVotes(r.votes)}">${inner}</span>`;
}

/** TMDB / TVmaze and IMDb comparison lines in the rating sheet. */
export function publicCompareHTML(item) {
  const pr = item.publicRating;
  return (pr ? compareHTML(pr.value, item.rating, pr.source, pr.votes) : '')
    + (item.imdbRating ? compareHTML(item.imdbRating.value, item.rating, 'IMDb', item.imdbRating.votes) : '');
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

/** Update the IMDb / TMDB chips after a background refresh. */
export function updatePublic(root, item) {
  root.querySelectorAll('.score-chips').forEach((slot) => { slot.innerHTML = scoreChipsHTML(item); });
}

/**
 * For titles not in the library yet, details have to be downloaded first.
 * Shows a placeholder right away (so page transitions don't stall), loads the
 * preview, then calls `rerender`. Returns true when it took over.
 */
export async function previewGate(root, type, ref, rerender) {
  if (!ref.includes(':') || hasPreview(ref)) return false;
  if (await db.findBySource(type === 'movie' ? 'movies' : 'shows', ref)) return false;
  document.body.classList.remove('overlay-top');
  root.innerHTML = `
    <div class="detail-skeleton">
      <div class="poster skeleton-block"></div>
      <div class="ds-lines"><div class="sk-line"></div><div class="sk-line"></div><div class="sk-line short"></div></div>
    </div>
    <div class="sk-card skeleton-block"></div><div class="sk-card skeleton-block"></div>`;
  loadTitle(type, ref).then(() => {
    if (location.hash.endsWith(`/${ref}`)) rerender();
  }).catch((err) => {
    if (!location.hash.endsWith(`/${ref}`)) return;
    root.innerHTML = `<div class="empty">${icons.search}<h2>${navigator.onLine ? 'Couldn\'t load this title' : 'You\'re offline'}</h2>
      <p>${esc(err.message || 'Titles that aren\'t in your library are loaded from the internet.')}</p>
      <button class="btn btn-primary" id="retry">Try again</button></div>`;
    root.querySelector('#retry').onclick = () => previewGate(root, type, ref, rerender);
  });
  return true;
}

/** Note shown on preview pages, removed as soon as the title is saved. */
export function previewNoteHTML(item) {
  const offline = item.pendingSync
    ? `<p class="preview-note offline-note" id="offline-note"><span class="stamp-mini">Offline</span><span>From the offline catalog — cast, runtime${item.type === 'show' ? ', episodes' : ''} and more load once you're back online.</span></p>`
    : '';
  return offline + (item.preview ? `<p class="preview-note" id="preview-note">${icons.plus}<span>Not in your library yet — rate it, log it or add it to your watchlist to save it.</span></p>` : '');
}

export function watchPreviewSave(root, item, onSaved = () => {}) {
  if (!item.preview) return () => {};
  const handler = (e) => {
    if (e.detail.record !== item) return;
    root.querySelector('#preview-note')?.remove();
    document.getElementById('more')?.removeAttribute('hidden');
    onSaved();
  };
  window.addEventListener('db-saved', handler);
  return () => window.removeEventListener('db-saved', handler);
}

/**
 * Fetch fresh details (public rating, episode info) in the background when
 * they're stale. Re-renders the page if the user hasn't touched it yet,
 * otherwise only updates the public score (and calls `onUpdate`).
 */
export function backgroundRefresh(root, item, rerender, onUpdate = () => {}) {
  let touched = false;
  const mark = () => { touched = true; };
  root.addEventListener('pointerdown', mark, { once: true });
  root.addEventListener('input', mark, { once: true });
  // The library's background update may bring newer scores for this title
  const page = root.firstElementChild;
  const onRatings = async () => {
    if (!page?.isConnected) { window.removeEventListener('ratings-updated', onRatings); return; }
    const stored = await db.get(item.type === 'movie' ? 'movies' : 'shows', item.id);
    if (!stored) return;
    for (const k of ['imdbRating', 'publicRating', 'imdbCheckedAt', 'detailsFetchedAt']) if (stored[k] !== undefined) item[k] = stored[k];
    updatePublic(root, item);
  };
  window.addEventListener('ratings-updated', onRatings);
  refreshIfStale(item).then((updated) => {
    if (!updated || !location.hash.endsWith(`/${item.id}`)) return;
    if (touched || document.querySelector('.sheet-backdrop')) {
      updatePublic(root, item);
      onUpdate();
    } else rerender();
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
      if (key === 'watchlist' && item.watchlist && await offerPlan(item)) redrawPlanStrip(root, item);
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
        <button class="menu-item" data-act="lists">${icons.list}<span>Add to a list…</span></button>
        <button class="menu-item" data-act="share">${icons.upload}<span>Share as image</span></button>
        <button class="menu-item" data-act="edit">${icons.edit}<span>Edit details</span></button>
        <button class="menu-item danger" data-act="delete">${icons.trash}<span>Delete from library</span></button>
      </div>`);
    sheet.querySelectorAll('[data-extra]').forEach((b) => {
      b.onclick = () => { close(); extraItems[Number(b.dataset.extra)].run(); };
    });
    sheet.querySelector('[data-act="lists"]').onclick = () => close('lists');
    sheet.querySelector('[data-act="share"]').onclick = () => close('share');
    sheet.querySelector('[data-act="edit"]').onclick = () => close('edit');
    sheet.querySelector('[data-act="delete"]').onclick = () => close('delete');
  }).then(async (action) => {
    if (action === 'lists') return openAddToList(item).then(() => null);
    if (action === 'share') {
      toast('Making the image…');
      return shareTitleCard(item).catch((err) => { if (err?.name !== 'AbortError') toast(`Couldn't share: ${err.message}`); }).then(() => null);
    }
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
  // Titles of database entries are fixed; only manually added items can be renamed.
  const canRename = !item.sourceId;
  return openSheet((sheet, close) => {
    sheet.insertAdjacentHTML('beforeend', `
      <h2>Edit details</h2>
      ${canRename ? '<div class="field"><label for="e-title">Title</label><input id="e-title" type="text"></div>' : ''}
      <div class="field-row">
        <div class="field"><label for="e-year">Year</label><input id="e-year" type="number" inputmode="numeric"></div>
        ${item.type === 'movie' ? '<div class="field"><label for="e-runtime">Runtime (min)</label><input id="e-runtime" type="number" inputmode="numeric"></div>' : ''}
      </div>
      <div class="field"><label for="e-poster">Poster image URL</label><input id="e-poster" type="text" inputmode="url"></div>
      <div class="field"><label for="e-genres">Genres (comma separated)</label><input id="e-genres" type="text"></div>
      <div class="field"><label for="e-overview">Description</label><textarea id="e-overview"></textarea></div>
      <button class="btn btn-primary btn-block" id="e-save">Save</button>`);
    const $ = (s) => sheet.querySelector(s);
    if (canRename) $('#e-title').value = item.title;
    $('#e-year').value = item.year ?? '';
    if ($('#e-runtime')) $('#e-runtime').value = item.runtime ?? '';
    $('#e-poster').value = item.poster ?? '';
    $('#e-genres').value = (item.genres || []).join(', ');
    $('#e-overview').value = item.overview ?? '';
    $('#e-save').onclick = async () => {
      const before = JSON.stringify([item.title, item.year, item.runtime, item.poster, item.genres, item.overview]);
      const snapshot = { title: item.title, year: item.year, runtime: item.runtime, poster: item.poster, genres: (item.genres || []).join(), overview: item.overview };
      if (canRename) item.title = $('#e-title').value.trim() || item.title;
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

// ---------- Extra sections: details, trailer, cast, similar titles ----------

const money = (n) => (n ? new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(n) : '');
const hm = (min) => (min ? (min >= 60 ? `${Math.floor(min / 60)}h ${min % 60 ? `${min % 60}m` : ''}`.trim() : `${min}m`) : '');

/** Key facts as a definition list card. */
export function factsHTML(item) {
  const rows = [];
  // `job` turns the names into links to person pages when we know who they are.
  const add = (label, value, job) => {
    if (!value) return;
    const refs = job ? (item.crewRefs || []).filter((r) => r.job === job) : [];
    rows.push([label, refs.length ? refs.map((r) => `<a class="link" href="#/person/${esc(r.pid)}">${esc(r.name)}</a>`).join(', ') : esc(value)]);
  };
  const date = (d) => (d ? new Date(`${d}T00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  if (item.type === 'movie') {
    add('Released', date(item.releaseDate));
    add('Runtime', hm(item.runtime));
    add(item.directors?.length > 1 ? 'Directors' : 'Director', (item.directors || []).join(', '), 'Director');
    add('Original title', item.originalTitle);
    add('Language', item.language);
    add('Country', (item.countries || []).join(', '));
    add('Budget', money(item.budget));
    add('Box office', money(item.revenue));
  } else {
    const eps = (item.seasons || []).reduce((n, s) => n + s.episodes.length, 0);
    add('First aired', date(item.firstAired));
    add(item.status === 'Ended' || item.status === 'Canceled' ? 'Last aired' : 'Latest episode', date(item.lastAired));
    add('Status', item.status);
    add('Network', item.network);
    add('Created by', (item.createdBy || []).join(', '), 'Creator');
    add('Seasons', item.seasons?.length ? `${item.seasons.length} · ${eps} episodes` : '');
    add('Episode length', hm(item.runtime));
    const time = showTime(item);
    if (time) {
      const days = time.total / 1440;
      add('Watch it all in', `${time.about ? 'About ' : ''}${formatMinutes(time.total)}${days >= 1 ? ` (${days.toFixed(1)} days non-stop)` : ''}`);
    }
    add('Language', item.language);
  }
  if (item.publicRating) {
    add(`${item.publicRating.source} rating`, `${formatRating(item.publicRating.value)} / 10${item.publicRating.votes ? ` · ${formatVotes(item.publicRating.votes)}` : ''}`);
  }
  if (item.imdbRating) add('IMDb rating', `${formatRating(item.imdbRating.value)} / 10 · ${formatVotes(item.imdbRating.votes)}`);
  // The older of the two checks: "both are at least this fresh"
  const checked = [item.detailsFetchedAt, item.imdbId ? item.imdbCheckedAt : null].filter(Boolean).sort()[0];
  if (checked && (item.publicRating || item.imdbRating)) {
    const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(checked).setHours(0, 0, 0, 0)) / 864e5);
    add('Ratings checked', days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`);
  }
  if (item.imdbRating && imdbDataAt()) add('IMDb figures from', date(imdbDataAt().slice(0, 10)));
  if (!rows.length) return '';
  return `
    <section class="card facts-card">
      <h2 class="card-title">Details</h2>
      <dl class="facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>
    </section>`;
}

export function trailerHTML(item) {
  if (!item.trailer) return '';
  return `<a class="btn btn-block trailer-btn" href="https://www.youtube.com/watch?v=${encodeURIComponent(item.trailer)}" target="_blank" rel="noopener">
    <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/></svg> Watch trailer</a>`;
}

export function castHTML(item) {
  if (!item.cast?.length) return '';
  return `
    <section class="card cast-card">
      <h2 class="card-title">Cast</h2>
      <ul class="cast-row">
        ${item.cast.map((c) => `
          <li class="person">${c.pid ? `<a class="person-link" href="#/person/${esc(c.pid)}" aria-label="${esc(c.name)}">` : ''}
            <div class="person-photo">${c.photo ? `<img src="${esc(c.photo)}" alt="" loading="lazy">` : `<span>${esc((c.name || '?').split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span>`}</div>
            <div class="person-name">${esc(c.name)}</div>
            <div class="person-role">${esc(c.role)}</div>${c.pid ? '</a>' : ''}
          </li>`).join('')}
      </ul>
    </section>`;
}

/**
 * A shelf of titles from TMDB (recommendations, trending, suggestions).
 * `library` maps sourceId → stored item so owned titles open directly.
 * layout: 'row' scrolls sideways on phones, 'grid' always wraps.
 */
export function shelfHTML(list, library, title, { layout = 'row', subtitle = '', numbers = null } = {}) {
  if (!list?.length) return '';
  return `
    <section class="recs shelf-${layout}">
      <h2 class="section-title">${esc(title)}</h2>
      ${subtitle ? `<p class="faint small shelf-sub">${esc(subtitle)}</p>` : ''}
      <div class="rec-row">
        ${list.map((r, i) => {
          const own = library.get(r.sourceId);
          return `
          <div class="rec" data-rec="${i}" data-qa-tile>
            <button class="tile rec-open" type="button" data-id="${own ? own.id : ''}">
              <div class="poster">
                ${r.poster ? `<img src="${esc(r.poster)}" alt="" loading="lazy">` : placeholderPosterHTML(r.title, r.year)}
                ${statusBarHTML(own)}
                ${shelfStickersHTML(r, own)}
              </div>
              <div class="tile-title">${esc(r.title)}</div>
              <div class="tile-sub">${numbers ? `<b class="list-num">#${numbers[i]}</b> ` : ''}${[r.year, r.type === 'show' ? 'TV' : ''].filter(Boolean).join(' · ')}</div>
            </button>
            ${qaButtonsHTML(own)}
          </div>`;
        }).join('')}
      </div>
    </section>`;
}

/** IMDb + TMDB stickers for a shelf result (your library copy's ratings win). */
function shelfStickersHTML(r, own) {
  return stickersHTML({
    imdb: own?.imdbRating?.value ?? r.imdbScore ?? null,
    tmdb: own?.publicRating?.value ?? r.publicScore ?? null,
    source: own?.publicRating?.source || (r.sourceId?.startsWith('tvmaze:') ? 'TVmaze' : 'TMDB'),
    date: r.date || '',
  });
}

/** Taps on a shelf open the title (as a preview if it isn't saved); quick actions do the rest. */
export function bindShelf(el, list, library) {
  const row = el?.querySelector('.rec-row');
  if (!row) return;
  const owns = list.map((r) => library.get(r.sourceId) || null);
  row.addEventListener('click', (e) => {
    const box = e.target.closest('[data-rec]');
    if (!box || e.target.closest('[data-qa]')) return;
    const i = Number(box.dataset.rec);
    location.hash = titleHref(list[i], owns[i]);
  });
  bindQuickActions(row, (tile) => {
    const i = Number(tile.dataset.rec);
    return { result: list[i], own: owns[i], i };
  }, (tile, entry) => {
    owns[entry.i] = entry.own;
    refreshTile(tile, entry.own);
  });
  // Filled in after the first paint: rewatch counts and IMDb scores.
  loadWatchCounts().then(() => {
    row.querySelectorAll('[data-rec]').forEach((box) => {
      const own = owns[Number(box.dataset.rec)];
      if (!own) return;
      const poster = box.querySelector('.poster');
      poster.querySelector('.status-bar')?.remove();
      poster.insertAdjacentHTML('afterbegin', statusBarHTML(own));
    });
  }).catch(() => {});
  addImdbScores(list).then(() => {
    if (!row.isConnected) return;
    row.querySelectorAll('[data-rec]').forEach((box) => {
      const i = Number(box.dataset.rec);
      const poster = box.querySelector('.poster');
      poster.querySelector('.tile-stickers')?.remove();
      poster.insertAdjacentHTML('beforeend', shelfStickersHTML(list[i], owns[i]));
    });
  }).catch(() => {});
}

/** "More like this" row on a title page. */
export const recsHTML = (item, library) => shelfHTML(item.recommendations, library, 'More like this');
export const bindRecs = (root, item, library) => bindShelf(root.querySelector('.recs'), item.recommendations, library);
