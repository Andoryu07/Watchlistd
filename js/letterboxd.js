// Letterboxd import: reads the export ZIP (or its CSV files), matches every
// film on TMDB and merges ratings, diary entries, reviews, watchlist and likes
// into the library. Safe to run again: nothing is duplicated, and an
// interrupted import continues where it stopped.

import * as db from './db.js';
import { matchTitle, getMovieDetails, getShowDetails } from './api.js';
import { withImdb } from './imdb.js';
import { newMovie, newShow } from './media.js';

// ---------- ZIP ----------

/** Read the files of a ZIP archive: { 'diary.csv': '...text...', ... } */
export async function unzip(file, wanted = () => true) {
  const buf = await file.arrayBuffer();
  const view = new DataView(buf);
  // End of central directory record (search backwards, it may be followed by a comment)
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This file is not a valid ZIP archive.');
  const count = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  const out = {};
  const decoder = new TextDecoder('utf-8');
  for (let n = 0; n < count; n++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(new Uint8Array(buf, ptr + 46, nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || !wanted(name)) continue;
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    const data = new Uint8Array(buf, start, compSize);
    let bytes;
    if (method === 0) {
      bytes = data;
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser can\'t open ZIP files — unzip it and select the CSV files instead.');
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    } else {
      continue;
    }
    out[name] = decoder.decode(bytes);
  }
  return out;
}

// ---------- CSV ----------

/** RFC 4180 CSV → array of objects keyed by the header row. */
export function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); if (row.some((v) => v !== '')) rows.push(row); }
  const [head, ...body] = rows;
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

// ---------- Reading the export ----------

const FILES = {
  diary: /(^|\/)diary\.csv$/,
  ratings: /(^|\/)ratings\.csv$/,
  watched: /(^|\/)watched\.csv$/,
  watchlist: /(^|\/)watchlist\.csv$/,
  reviews: /(^|\/)reviews\.csv$/,
  likes: /(^|\/)likes\/films\.csv$/,
};

/**
 * Read a Letterboxd export from a ZIP or a selection of its CSV files.
 * Returns { films: [...], counts }
 */
export async function readExport(fileList) {
  const texts = {};
  for (const file of fileList) {
    if (/\.zip$/i.test(file.name) || file.type.includes('zip')) {
      const files = await unzip(file, (n) => !/^(deleted|orphaned)\//.test(n) && Object.values(FILES).some((re) => re.test(n)));
      for (const [name, text] of Object.entries(files)) {
        const key = Object.keys(FILES).find((k) => FILES[k].test(name));
        if (key && !texts[key]) texts[key] = text;
      }
    } else if (/\.csv$/i.test(file.name)) {
      // Loose CSVs: "films.csv" is the likes file inside likes/
      const name = file.name.toLowerCase() === 'films.csv' ? 'likes/films.csv' : file.name.toLowerCase();
      const key = Object.keys(FILES).find((k) => FILES[k].test(name));
      if (key) texts[key] = await file.text();
    }
  }
  if (!Object.keys(texts).length) throw new Error('No Letterboxd data found. Choose the ZIP file from Letterboxd\'s “Export your data”.');
  const t = Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, parseCSV(v)]));
  return aggregate(t);
}

const keyOf = (r) => `${(r.Name || '').trim().toLowerCase()}|${r.Year || ''}`;
const stars = (v) => (v === '' || v === undefined || Number.isNaN(Number(v)) ? null : Math.min(10, Math.max(1, Math.round(Number(v) * 2 * 10) / 10)));
const cleanReview = (s) => (s || '')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<\/p>\s*<p>/gi, '\n\n')
  .replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
  .trim();

/** Group every CSV row by film. */
function aggregate(t) {
  const films = new Map();
  const film = (r) => {
    const k = keyOf(r);
    if (!films.has(k)) {
      films.set(k, { key: k, name: r.Name, year: Number(r.Year) || null, rating: null, watched: false, watchlist: false, liked: false, entries: [] });
    }
    return films.get(k);
  };
  for (const r of t.watched || []) film(r).watched = true;
  for (const r of t.ratings || []) { const f = film(r); f.rating = stars(r.Rating); f.watched = true; }
  for (const r of t.watchlist || []) film(r).watchlist = true;
  for (const r of t.likes || []) film(r).liked = true;

  // Diary entries; reviews.csv repeats diary rows that have a review
  const reviewFor = new Map();
  for (const r of t.reviews || []) {
    reviewFor.set(`${keyOf(r)}|${r['Watched Date'] || r.Date}|${r.Rating || ''}`, cleanReview(r.Review));
  }
  for (const r of t.diary || []) {
    const f = film(r);
    f.watched = true;
    const date = r['Watched Date'] || r.Date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) continue;
    f.entries.push({
      id: `lb-${(r['Letterboxd URI'] || `${f.key}|${date}|${f.entries.length}`).replace(/[^\w|:-]/g, '')}`,
      date,
      rating: stars(r.Rating),
      rewatch: /^yes$/i.test(r.Rewatch || ''),
      review: reviewFor.get(`${f.key}|${date}|${r.Rating || ''}`) || '',
      tags: r.Tags || '',
    });
  }
  // Reviews without a matching diary entry (old Letterboxd reviews)
  for (const r of t.reviews || []) {
    const f = film(r);
    const date = r['Watched Date'] || r.Date;
    if (!f.entries.some((e) => e.date === date) && r.Review) {
      f.reviewOnly = cleanReview(r.Review);
      f.watched = true;
    }
  }
  // Films rated only in the diary: use the latest diary rating as the film rating.
  for (const f of films.values()) {
    if (f.rating !== null) continue;
    const latest = [...f.entries].sort((a, b) => b.date.localeCompare(a.date)).find((e) => e.rating !== null);
    if (latest) f.rating = latest.rating;
  }
  const list = [...films.values()].filter((f) => f.name);
  return {
    films: list,
    counts: {
      films: list.filter((f) => f.watched).length,
      diary: list.reduce((n, f) => n + f.entries.length, 0),
      rated: list.filter((f) => f.rating !== null).length,
      watchlist: list.filter((f) => f.watchlist && !f.watched).length,
      liked: list.filter((f) => f.liked).length,
      reviews: list.reduce((n, f) => n + f.entries.filter((e) => e.review).length, 0) + list.filter((f) => f.reviewOnly).length,
    },
  };
}

// ---------- Watchlist ----------

/** A film that's only on the Letterboxd watchlist (nothing watched, rated or reviewed). */
export const isWatchlistOnly = (f) => !f.watched && !f.entries.length && f.rating === null && !f.reviewOnly && f.watchlist;

/**
 * Watchlist titles a Letterboxd import put in the app that you haven't
 * touched since (not watched, rated, favorited, reviewed or logged).
 */
export async function importedWatchlist() {
  const [movies, shows, diary] = await Promise.all([db.getAll('movies'), db.getAll('shows'), db.getAll('diary')]);
  const logged = new Set(diary.map((e) => e.mediaId));
  return [...movies, ...shows].filter((x) => x.importedFrom === 'letterboxd' && x.watchlist && !x.watched
    && x.rating === null && !x.favorite && !(x.review || '').trim() && !logged.has(x.id)
    && !(x.seasons || []).some((s) => s.episodes.some((e) => e.watched || e.rating !== null)));
}

export async function removeImportedWatchlist(items) {
  for (const x of items) await db.deleteMedia(x.type === 'show' ? 'shows' : 'movies', x.id);
}

// ---------- Importing ----------

const MATCH_CACHE = 'lb-matches';

function loadMatches() {
  try { return JSON.parse(localStorage.getItem(MATCH_CACHE)) || {}; } catch { return {}; }
}

/** Cached match → { type, id, certain, reason } | null (older versions stored a bare movie id). */
function cachedMatch(v) {
  if (v === undefined || v === null) return v;
  if (typeof v === 'number') return { type: 'movie', id: v, certain: true };
  return v;
}
function saveMatches(m) {
  try { localStorage.setItem(MATCH_CACHE, JSON.stringify(m)); } catch { /* ignore */ }
}

/**
 * Merge one Letterboxd film into the library, given its TMDB id.
 * Existing app data wins unless `overwrite` is set.
 */
const inFlight = new Map(); // tmdbId → promise, so parallel workers never create duplicates

export function applyFilm(f, match, opts = {}) {
  const m = typeof match === 'number' ? { type: 'movie', id: match } : match;
  const key = `${m.type}:${m.id}`;
  const prev = inFlight.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(() => applyFilmNow(f, m, opts));
  inFlight.set(key, run);
  run.finally(() => { if (inFlight.get(key) === run) inFlight.delete(key); }).catch(() => {});
  return run;
}

async function applyFilmNow(f, match, { likesAsFavorites = true, overwrite = false, includeWatchlist = true } = {}) {
  const sourceId = `tmdb:${match.id}`;
  const store = match.type === 'show' ? 'shows' : 'movies';
  let movie = await db.findBySource(store, sourceId);
  if (!movie) {
    movie = match.type === 'show'
      ? newShow(await withImdb(await getShowDetails(sourceId)))
      : newMovie(await withImdb(await getMovieDetails(sourceId)));
    movie.createdByImport = true;
  }
  const latestDate = [...f.entries].map((e) => e.date).sort().at(-1) || null;
  // A miniseries logged on Letterboxd: tick its (aired) episodes as watched.
  if (match.type === 'show' && f.watched && !movie.seasons.some((s) => s.episodes.some((e) => e.watched || e.rating !== null))) {
    const today = new Date().toISOString().slice(0, 10);
    movie.seasons.forEach((s) => s.episodes.forEach((e) => {
      if (!e.airdate || e.airdate <= today) { e.watched = true; e.watchedAt = latestDate; }
    }));
  }

  if (f.watched) movie.watched = true;
  if (f.rating !== null && (movie.rating === null || overwrite)) movie.rating = f.rating;
  if (f.watchlist && !movie.watched && includeWatchlist) movie.watchlist = true;
  if (movie.watched) movie.watchlist = false;
  if (f.liked && likesAsFavorites) movie.favorite = true;
  const latestReview = [...f.entries].sort((a, b) => b.date.localeCompare(a.date)).find((e) => e.review)?.review || f.reviewOnly || '';
  if (latestReview && (!movie.review || overwrite)) movie.review = latestReview;
  movie.importedFrom = 'letterboxd';
  await db.put(store, movie);

  let added = 0;
  for (const e of f.entries) {
    const note = [e.review, e.tags ? `Tags: ${e.tags}` : ''].filter(Boolean).join('\n\n');
    const existing = await db.get('diary', e.id);
    await db.putRaw('diary', {
      id: e.id,
      mediaType: match.type,
      mediaId: movie.id,
      date: e.date,
      time: '',
      rating: e.rating,
      rewatch: e.rewatch,
      season: null,
      note,
      source: 'letterboxd',
      addedAt: existing?.addedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    if (!existing) added++;
  }
  return { movie, added };
}

/**
 * Import every film. Calls onProgress({ done, total, matched, unmatched, diary })
 * after each film; stops early when isCancelled() returns true.
 * Resolves { matched, diary, unmatched: [film, ...], failed }.
 */
export async function importFilms(films, opts, { onProgress = () => {}, isCancelled = () => false, concurrency = 4 } = {}) {
  const matches = loadMatches();
  const result = { matched: 0, diary: 0, unmatched: [], uncertain: [], failed: 0 };
  let done = 0;
  let next = 0;
  let lastSave = Date.now();

  async function worker() {
    while (next < films.length && !isCancelled()) {
      const f = films[next++];
      try {
        let match = cachedMatch(matches[f.key]);
        // Unknown, previously unmatched, or "re-check everything": search again.
        if (match === undefined || match === null || (opts.recheck && !match.confirmed)) {
          match = await matchTitle(f.name, f.year);
          matches[f.key] = match;
        }
        if (match) {
          const { movie, added } = await applyFilm(f, match, opts);
          result.matched++;
          result.diary += added;
          if (!match.certain && !match.confirmed) result.uncertain.push({ film: f, match: describe(match, movie) });
        } else {
          result.unmatched.push(f);
        }
      } catch (err) {
        if (/Network|offline/i.test(err.message)) throw err;
        result.failed++;
      }
      done++;
      if (Date.now() - lastSave > 3000) { saveMatches(matches); lastSave = Date.now(); }
      onProgress({ done, total: films.length, ...result, unmatched: result.unmatched.length });
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, films.length) }, worker));
  } finally {
    saveMatches(matches);
    addToReview(result);
  }
  return result;
}

const describe = (match, record) => ({
  type: match.type,
  id: match.id,
  reason: match.reason || '',
  recordId: record.id,
  title: record.title,
  year: record.year,
  poster: record.poster,
});

// ---------- Review list (kept until you've dealt with every film) ----------

const REVIEW_KEY = 'lb-review';

export function loadReview() {
  try {
    const r = JSON.parse(localStorage.getItem(REVIEW_KEY));
    return { unmatched: r?.unmatched || [], uncertain: r?.uncertain || [] };
  } catch {
    return { unmatched: [], uncertain: [] };
  }
}

function saveReview(r) {
  try { localStorage.setItem(REVIEW_KEY, JSON.stringify(r)); } catch { /* ignore */ }
}

function addToReview(result) {
  const r = loadReview();
  const keys = new Set([...result.unmatched.map((f) => f.key), ...result.uncertain.map((x) => x.film.key)]);
  r.unmatched = r.unmatched.filter((f) => !keys.has(f.key)).concat(result.unmatched);
  r.uncertain = r.uncertain.filter((x) => !keys.has(x.film.key)).concat(result.uncertain);
  saveReview(r);
}

export const reviewCount = () => { const r = loadReview(); return r.unmatched.length + r.uncertain.length; };

/** Drop a film from the review list (confirmed, fixed or skipped). */
export function resolveReview(key, { confirm = false } = {}) {
  const r = loadReview();
  if (confirm) {
    const m = loadMatches();
    const cur = cachedMatch(m[key]);
    if (cur) { m[key] = { ...cur, confirmed: true }; saveMatches(m); }
  }
  r.unmatched = r.unmatched.filter((f) => f.key !== key);
  r.uncertain = r.uncertain.filter((x) => x.film.key !== key);
  saveReview(r);
}

/**
 * Use a different TMDB title for a film: imports it onto the new title and
 * removes the old record if the import created it and nothing else uses it.
 */
export async function rematch(film, newMatch, oldMatch, opts) {
  const { movie, added } = await applyFilm(film, newMatch, opts);
  rememberMatch(film, { ...newMatch, certain: true, confirmed: true });
  if (oldMatch?.recordId && oldMatch.recordId !== movie.id) {
    const store = oldMatch.type === 'show' ? 'shows' : 'movies';
    const old = await db.get(store, oldMatch.recordId);
    const stillUsed = (await db.getByIndex('diary', 'mediaId', oldMatch.recordId)).length > 0;
    const otherFilms = Object.entries(loadMatches()).some(([k, v]) => k !== film.key && cachedMatch(v)?.id === oldMatch.id);
    if (old && old.createdByImport && !stillUsed && !otherFilms) await db.del(store, old.id);
  }
  resolveReview(film.key);
  return { movie, added };
}

/** Remember a hand-picked match so a re-import uses it too. */
export function rememberMatch(film, match) {
  const m = loadMatches();
  m[film.key] = typeof match === 'number' ? { type: 'movie', id: match, certain: true, confirmed: true } : match;
  saveMatches(m);
}
