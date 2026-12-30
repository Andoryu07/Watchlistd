// Library filtering & sorting: advanced filters (genre, decade, ratings,
// runtime / progress, extras), many sort orders with a direction toggle, and
// the "Filters" sheet.

import { esc, pluralize } from '../utils.js';
import { openSheet } from '../ui.js';

const isSeen = (e) => e.watched || e.rating !== null;

/** Per-item facts the filters and sorts need (diary counts, last watched...). */
export function buildContext(items, diary) {
  const count = new Map();
  // The latest watch: { date, time, key }, ordered like the diary: by day, time, then when it was logged
  const last = new Map();
  const watched = (id, date, time, logged) => {
    const key = `${date} ${time || '00:00'} ${logged || ''}`;
    if (!last.has(id) || last.get(id).key < key) last.set(id, { date, time: time || '', key });
  };
  for (const e of diary) {
    count.set(e.mediaId, (count.get(e.mediaId) || 0) + 1);
    if (e.date) watched(e.mediaId, e.date, e.time, e.addedAt);
  }
  const progress = new Map();
  for (const x of items) {
    if (x.type !== 'show') continue;
    let total = 0;
    let seen = 0;
    for (const s of x.seasons || []) {
      for (const ep of s.episodes) {
        total++;
        if (isSeen(ep)) {
          seen++;
          if (ep.watchedAt) watched(x.id, ep.watchedAt, ep.watchedTime, x.updatedAt);
        }
      }
    }
    progress.set(x.id, { total, seen });
  }
  return {
    times: (x) => count.get(x.id) || 0,
    lastWatched: (x) => last.get(x.id) || null,
    progress: (x) => progress.get(x.id) || { total: 0, seen: 0 },
  };
}

// ---------- Sorting ----------

const showLength = (x, ctx) => {
  const { total } = ctx.progress(x);
  return total ? total * (x.runtime || 0) || total : null;
};

/**
 * key(x, ctx) → comparable value; null values always sort last, by title or by
 * `rest(x)` if there is one. dir is the default direction.
 */
export const SORTS = {
  updated: { label: 'Recently updated', dir: 'desc', key: (x) => x.updatedAt || null },
  added: { label: 'Date added', dir: 'desc', key: (x) => x.addedAt || null },
  watched: { label: 'Last watched', dir: 'desc', key: (x, c) => c.lastWatched(x)?.key ?? null, rest: (x) => x.addedAt || '' },
  rating: { label: 'Your rating', dir: 'desc', key: (x) => x.rating },
  public: { label: 'Public rating', dir: 'desc', key: (x) => x.publicRating?.value ?? null },
  imdb: { label: 'IMDb rating', dir: 'desc', key: (x) => x.imdbRating?.value ?? null },
  diff: { label: 'You vs. public', dir: 'desc', key: (x) => (x.rating !== null && x.publicRating ? Math.round((x.rating - x.publicRating.value) * 10) / 10 : null) },
  title: { label: 'Title', dir: 'asc', key: (x) => x.title.toLowerCase() },
  year: { label: 'Release year', dir: 'desc', key: (x) => x.year ?? null },
  runtime: { label: 'Length', dir: 'desc', key: (x, c) => (x.type === 'movie' ? x.runtime || null : showLength(x, c)) },
  times: { label: 'Times watched', dir: 'desc', key: (x, c) => c.times(x) || null },
  progress: { label: 'Progress', dir: 'desc', only: 'show', key: (x, c) => { const p = c.progress(x); return p.total ? p.seen / p.total : null; } },
};

export function sortItems(list, sortKey, dir, ctx) {
  const s = SORTS[sortKey] || SORTS.updated;
  const d = (dir || s.dir) === 'asc' ? 1 : -1;
  const keyed = list.map((x) => ({ x, k: s.key(x, ctx) }));
  keyed.sort((a, b) => {
    if (a.k === null && b.k === null) return (s.rest ? d * s.rest(a.x).localeCompare(s.rest(b.x)) : 0) || a.x.title.localeCompare(b.x.title);
    if (a.k === null) return 1;
    if (b.k === null) return -1;
    if (a.k < b.k) return -d;
    if (a.k > b.k) return d;
    return a.x.title.localeCompare(b.x.title);
  });
  return keyed.map((k) => k.x);
}

// ---------- Advanced filters ----------

const RATING = {
  '9': { label: '9+', fn: (r) => r >= 9 },
  '8': { label: '8+', fn: (r) => r >= 8 },
  '7': { label: '7+', fn: (r) => r >= 7 },
  '6': { label: '6+', fn: (r) => r >= 6 },
  low: { label: 'Below 6', fn: (r) => r < 6 },
};
const RUNTIME = {
  short: { label: 'Under 90 min', fn: (m) => m < 90 },
  mid: { label: '90–120 min', fn: (m) => m >= 90 && m <= 120 },
  long: { label: '2–2½ h', fn: (m) => m > 120 && m <= 150 },
  epic: { label: 'Over 2½ h', fn: (m) => m > 150 },
};
const PROGRESS = {
  started: { label: 'In progress', fn: (p) => p.seen > 0 && p.seen < p.total },
  done: { label: 'Completed', fn: (p) => p.total > 0 && p.seen === p.total },
  none: { label: 'Not started', fn: (p) => p.seen === 0 },
};
const EXTRAS = {
  review: { label: 'Has a review', fn: (x) => Boolean((x.review || '').trim()) },
  logged: { label: 'In diary', fn: (x, c) => c.times(x) > 0 },
  rewatched: { label: 'Rewatched', fn: (x, c) => c.times(x) > 1 },
  letterboxd: { label: 'From Letterboxd', fn: (x) => x.importedFrom === 'letterboxd' },
};

export const emptyAdvanced = () => ({ genres: [], decades: [], rating: null, publicRating: null, runtime: null, progress: null, extras: [] });

export function activeCount(adv) {
  return adv.genres.length + adv.decades.length + adv.extras.length
    + ['rating', 'publicRating', 'runtime', 'progress'].filter((k) => adv[k]).length;
}

export function applyAdvanced(list, adv, ctx) {
  return list.filter((x) => {
    if (adv.genres.length && !(x.genres || []).some((g) => adv.genres.includes(g))) return false;
    if (adv.decades.length && !(x.year && adv.decades.includes(Math.floor(x.year / 10) * 10))) return false;
    if (adv.rating === 'none' && x.rating !== null) return false;
    if (adv.rating && adv.rating !== 'none' && !(x.rating !== null && RATING[adv.rating].fn(x.rating))) return false;
    if (adv.publicRating && !(x.publicRating && RATING[adv.publicRating].fn(x.publicRating.value))) return false;
    if (adv.runtime && !(x.type === 'movie' && x.runtime && RUNTIME[adv.runtime].fn(x.runtime))) return false;
    if (adv.progress && !(x.type === 'show' && PROGRESS[adv.progress].fn(ctx.progress(x)))) return false;
    if (adv.extras.some((k) => !EXTRAS[k].fn(x, ctx))) return false;
    return true;
  });
}

/** Removable chips for the active filters: [{ group, value, label }] */
export function activeChips(adv) {
  const out = [];
  adv.genres.forEach((g) => out.push({ group: 'genres', value: g, label: g }));
  adv.decades.forEach((d) => out.push({ group: 'decades', value: d, label: `${d}s` }));
  if (adv.rating) out.push({ group: 'rating', label: adv.rating === 'none' ? 'Not rated by you' : `You: ${RATING[adv.rating].label}` });
  if (adv.publicRating) out.push({ group: 'publicRating', label: `Public: ${RATING[adv.publicRating].label}` });
  if (adv.runtime) out.push({ group: 'runtime', label: RUNTIME[adv.runtime].label });
  if (adv.progress) out.push({ group: 'progress', label: PROGRESS[adv.progress].label });
  adv.extras.forEach((k) => out.push({ group: 'extras', value: k, label: EXTRAS[k].label }));
  return out;
}

export function removeChip(adv, chip) {
  if (Array.isArray(adv[chip.group])) adv[chip.group] = adv[chip.group].filter((v) => v !== chip.value);
  else adv[chip.group] = null;
}

/**
 * Filters sheet. `items` are the titles of the current type (for genre /
 * decade options and the live count). Resolves the new filters, or undefined.
 */
export function openFilterSheet({ adv, type, items, ctx, baseFilter }) {
  const draft = JSON.parse(JSON.stringify(adv));
  const genres = [...new Set(items.flatMap((x) => x.genres || []))].sort();
  const decades = [...new Set(items.filter((x) => x.year).map((x) => Math.floor(x.year / 10) * 10))].sort((a, b) => b - a);

  return openSheet((sheet, close) => {
    const multi = (group, options) => options.map(([v, label]) => `<button class="chip ${draft[group].includes(v) ? 'active' : ''}" data-multi="${group}" data-v="${esc(String(v))}">${esc(label)}</button>`).join('');
    const single = (group, map, extra = []) => [...Object.entries(map).map(([k, o]) => [k, o.label]), ...extra]
      .map(([k, label]) => `<button class="chip ${draft[group] === k ? 'active' : ''}" data-single="${group}" data-v="${k}">${esc(label)}</button>`).join('');

    const paint = () => {
      const count = applyAdvanced(items.filter(baseFilter), draft, ctx).length;
      sheet.innerHTML = `
        <div class="sheet-handle"></div>
        <div class="filter-head"><h2>Filters</h2><button class="btn btn-sm btn-ghost" data-reset>Reset</button></div>
        ${genres.length ? `<div class="filter-group"><span class="label">Genre</span><div class="chip-wrap">${multi('genres', genres.map((g) => [g, g]))}</div></div>` : ''}
        ${decades.length ? `<div class="filter-group"><span class="label">Decade</span><div class="chip-wrap">${multi('decades', decades.map((d) => [d, `${d}s`]))}</div></div>` : ''}
        <div class="filter-group"><span class="label">Your rating</span><div class="chip-wrap">${single('rating', RATING, [['none', 'Not rated']])}</div></div>
        <div class="filter-group"><span class="label">Public rating</span><div class="chip-wrap">${single('publicRating', { 8: RATING['8'], 7: RATING['7'], 6: RATING['6'] })}</div></div>
        ${type === 'movie'
          ? `<div class="filter-group"><span class="label">Runtime</span><div class="chip-wrap">${single('runtime', RUNTIME)}</div></div>`
          : `<div class="filter-group"><span class="label">Progress</span><div class="chip-wrap">${single('progress', PROGRESS)}</div></div>`}
        <div class="filter-group"><span class="label">More</span><div class="chip-wrap">${multi('extras', Object.entries(EXTRAS).map(([k, o]) => [k, o.label]))}</div></div>
        <button class="btn btn-primary btn-block filter-apply" data-apply>${count ? `Show ${pluralize(count, 'title')}` : 'No titles match'}</button>`;
    };

    sheet.addEventListener('click', (e) => {
      const m = e.target.closest('[data-multi]');
      const s = e.target.closest('[data-single]');
      if (m) {
        const g = m.dataset.multi;
        const v = g === 'decades' ? Number(m.dataset.v) : m.dataset.v;
        draft[g] = draft[g].includes(v) ? draft[g].filter((x) => x !== v) : [...draft[g], v];
      } else if (s) {
        const g = s.dataset.single;
        draft[g] = draft[g] === s.dataset.v ? null : s.dataset.v;
      } else if (e.target.closest('[data-reset]')) {
        Object.assign(draft, emptyAdvanced());
      } else if (e.target.closest('[data-apply]')) {
        close(draft);
        return;
      } else {
        return;
      }
      const top = sheet.scrollTop;
      paint();
      sheet.scrollTop = top;
    });
    paint();
  });
}

export const sortIcon = (dir) => (dir === 'asc'
  ? '<svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg>'
  : '<svg viewBox="0 0 24 24"><path d="M12 5v14M19 12l-7 7-7-7"/></svg>');

