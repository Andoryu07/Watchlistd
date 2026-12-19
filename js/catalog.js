// Offline catalog: a downloadable copy of TMDB's best-known movies and shows
// (title, year, poster, overview, score, genres) so search and title pages
// keep working without a connection. It lives in its own IndexedDB database,
// separate from the library, so it never ends up in backups and can be
// deleted or re-downloaded freely.
//
// Search runs on a compact in-memory index (normalized title, votes, year)
// that is stored in chunks next to the full records, so it loads quickly.

import { discoverRaw, tmdbImg, hasTmdb, genreLists } from './api.js';

const DB_NAME = 'movies-tv-catalog';
const DB_VERSION = 1;
const CHUNK = 2000; // index rows per stored chunk
const CONCURRENCY = 6;
const REFRESH_DAYS = 7;
const MAX_PAGES = 500; // TMDB serves at most 500 pages per query
// IMDb ratings keyed by TMDB id, published daily by .github/workflows/imdb-ratings.yml
const IMDB_URL = 'https://raw.githubusercontent.com/Andoryu07/Watchlistd/imdb-ratings/t/';
const IMDB_REFRESH_DAYS = 7;

/** Sizes on offer: the minimum number of votes a title needs. */
export const TIERS = {
  popular: { label: 'Popular', movie: 1000, show: 300, text: 'The titles most people have heard of.' },
  broad: { label: 'Broad', movie: 150, show: 60, text: 'Adds cult classics, older films and smaller series.' },
  huge: { label: 'Huge', movie: 30, show: 15, text: 'Almost anything with a handful of ratings.' },
};
const TYPES = ['movie', 'show'];

// ---------- Storage ----------

let dbPromise = null;
function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('titles', { keyPath: 'k' }); // k = "movie:tmdb:603"
      db.createObjectStore('index', { keyPath: 'id' }); // chunks of search rows
      db.createObjectStore('meta', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const done = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const txDone = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = resolve;
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
});

async function store(name, mode = 'readonly') {
  return (await open()).transaction(name, mode).objectStore(name);
}

async function getMeta() {
  try { return (await done((await store('meta')).get('state'))) || null; } catch { return null; }
}
async function setMeta(meta) {
  const s = await store('meta', 'readwrite');
  await done(s.put({ ...meta, id: 'state' }));
}

// ---------- Records ----------

export const normalize = (t) => (t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/&/g, ' and ').replace(/['’`.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const yearOf = (date) => (date ? Number(String(date).slice(0, 4)) || null : null);

/** Compact record from a raw TMDB movie/tv object. */
function compact(type, r) {
  const title = r.title || r.name || '';
  const original = r.original_title || r.original_name || '';
  return {
    k: `${type}:tmdb:${r.id}`,
    t: type,
    n: title,
    o: original && original !== title ? original : undefined,
    y: yearOf(r.release_date || r.first_air_date),
    d: r.release_date || r.first_air_date || undefined,
    p: r.poster_path || undefined,
    b: r.backdrop_path || undefined,
    ov: (r.overview || '').slice(0, 600),
    v: r.vote_average || 0,
    c: r.vote_count || 0,
    g: r.genre_ids || [],
    l: r.original_language || undefined,
  };
}

/** Search row: [sourceId, normalized title, votes, year, normalized original title]. */
const rowOf = (rec) => [rec.k.slice(rec.t.length + 1), normalize(rec.n), rec.c, rec.y || 0, rec.o ? normalize(rec.o) : ''];

let genreNames = null;
async function genreName(type, id) {
  if (!genreNames) {
    // Saved with the catalog, so genre names work offline too.
    const lists = (await getMeta())?.genres || (await genreLists().catch(() => null)) || { movie: [], show: [] };
    genreNames = { movie: new Map(lists.movie.map((g) => [g.id, g.name])), show: new Map(lists.show.map((g) => [g.id, g.name])) };
  }
  return genreNames[type].get(id);
}

/** A catalog record as a search-result-like object. */
function asResult(rec) {
  return {
    type: rec.t,
    sourceId: rec.k.slice(rec.t.length + 1),
    title: rec.n,
    year: rec.y,
    poster: tmdbImg(rec.p),
    overview: rec.ov || '',
    publicScore: rec.c > 0 ? Math.round(rec.v * 10) / 10 : null,
    imdbScore: rec.i ? rec.i[0] : null,
    fromCatalog: true,
  };
}

/**
 * Details good enough to show (or save) a title while offline. Cast, runtime
 * and episodes are missing until the title is refreshed online.
 */
async function asDetails(rec) {
  const genres = [];
  for (const id of rec.g || []) {
    const name = await genreName(rec.t, id);
    if (name) genres.push(name);
  }
  return {
    sourceId: rec.k.slice(rec.t.length + 1),
    title: rec.n,
    originalTitle: rec.o || '',
    year: rec.y,
    releaseDate: rec.d || '',
    poster: tmdbImg(rec.p),
    backdrop: tmdbImg(rec.b, 'w1280'),
    overview: rec.ov || '',
    genres,
    publicRating: rec.c > 0 ? { value: Math.round(rec.v * 10) / 10, votes: rec.c, source: 'TMDB' } : null,
    imdbRating: rec.i ? { value: rec.i[0], votes: rec.i[1] } : null,
    pendingSync: true,
  };
}

// ---------- Search index ----------

const memIndex = { movie: null, show: null };
const memPos = { movie: new Map(), show: new Map() }; // sourceId -> row position
let indexLoading = null;

async function loadIndex() {
  if (memIndex.movie) return memIndex;
  if (!indexLoading) {
    indexLoading = (async () => {
      const chunks = await done((await store('index')).getAll()).catch(() => []);
      const next = { movie: [], show: [] };
      for (const c of chunks) next[c.type]?.push(...c.rows);
      for (const type of TYPES) {
        memIndex[type] = next[type];
        memPos[type] = new Map(next[type].map((row, i) => [row[0], i]));
      }
      return memIndex;
    })().finally(() => { indexLoading = null; });
  }
  return indexLoading;
}

/** Rebuild the stored index chunks from the in-memory rows. */
async function saveIndex() {
  const db = await open();
  const tx = db.transaction('index', 'readwrite');
  const s = tx.objectStore('index');
  s.clear();
  for (const type of TYPES) {
    const rows = memIndex[type] || [];
    for (let i = 0; i < rows.length; i += CHUNK) s.put({ id: `${type}:${i / CHUNK}`, type, rows: rows.slice(i, i + CHUNK) });
  }
  await txDone(tx);
}

/** Merge records into the store and the in-memory index. */
async function putRecords(recs) {
  if (!recs.length) return;
  const db = await open();
  const tx = db.transaction('titles', 'readwrite');
  const s = tx.objectStore('titles');
  for (const r of recs) s.put(r);
  await txDone(tx);
  await loadIndex();
  for (const type of TYPES) {
    for (const r of recs) {
      if (r.t !== type) continue;
      const row = rowOf(r);
      const at = memPos[type].get(row[0]);
      if (at === undefined) {
        memPos[type].set(row[0], memIndex[type].length);
        memIndex[type].push(row);
      } else memIndex[type][at] = row;
    }
  }
}

// ---------- Status ----------

/** { movies, shows, tier, fetchedAt, refreshedAt, complete } or null when not downloaded. */
export async function status() {
  const meta = await getMeta();
  if (!meta) return null;
  await loadIndex();
  return { ...meta, movies: memIndex.movie.length, shows: memIndex.show.length };
}

export async function isAvailable() {
  const meta = await getMeta();
  return Boolean(meta && (meta.movies || meta.shows));
}

// ---------- Search ----------

/**
 * Search the catalog. A trailing year narrows it ("dune 1984").
 * Ranks exact titles first, then titles starting with the query, then
 * titles containing every word; ties go to the best-known title.
 */
export async function search(type, query, limit = 30) {
  await loadIndex();
  const rows = memIndex[type] || [];
  if (!rows.length) return [];
  let q = normalize(query);
  let year = null;
  const m = q.match(/^(.+?)\s+((?:18|19|20)\d\d)$/);
  if (m) { q = m[1]; year = Number(m[2]); }
  if (!q) return [];
  const words = q.split(' ');
  const hits = [];
  const squashed = q.replace(/ /g, '');
  const scoreOf = (norm) => {
    if (!norm) return 0;
    if (norm === q) return 4;
    if (norm.startsWith(q)) return 3;
    const tokens = ` ${norm}`;
    if (words.every((w) => tokens.includes(` ${w}`))) return 2;
    if (squashed.length >= 4 && norm.replace(/ /g, '').includes(squashed)) return 1;
    return 0;
  };
  for (const row of rows) {
    if (year && row[3] !== year) continue;
    const score = Math.max(scoreOf(row[1]), scoreOf(row[4]));
    if (score) hits.push([score * 1e9 + Math.min(row[2], 1e9 - 1), row[0]]);
  }
  hits.sort((a, b) => b[0] - a[0]);
  const s = await store('titles');
  const out = [];
  for (const [, sid] of hits.slice(0, limit)) {
    const rec = await done(s.get(`${type}:${sid}`));
    if (rec) out.push(asResult(rec));
  }
  return out;
}

/** The best-known titles, for the empty search screen when offline. */
export async function popular(type, limit = 20) {
  await loadIndex();
  const rows = [...(memIndex[type] || [])].sort((a, b) => b[2] - a[2]).slice(0, limit);
  const s = await store('titles');
  const recs = await Promise.all(rows.map((r) => done(s.get(`${type}:${r[0]}`))));
  return recs.filter(Boolean).map(asResult);
}

/** Offline details for a title, or null if it isn't in the catalog. */
export async function details(type, sourceId) {
  try {
    const rec = await done((await store('titles')).get(`${type}:${sourceId}`));
    return rec ? asDetails(rec) : null;
  } catch { return null; }
}

/** Add titles seen in online search results, so the catalog keeps growing. */
export async function remember(type, results) {
  if (!(await isAvailable())) return;
  const recs = results.filter((r) => r.raw && r.sourceId?.startsWith('tmdb:')).map((r) => compact(type, r.raw));
  if (!recs.length) return;
  // Keep the IMDb rating of titles that are already in the catalog.
  const s = await store('titles');
  await Promise.all(recs.map(async (r) => {
    const old = await done(s.get(r.k)).catch(() => null);
    if (old?.i) r.i = old.i;
  }));
  await putRecords(recs);
  scheduleIndexSave();
}

let saveTimer = null;
function scheduleIndexSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveIndex().catch((err) => console.warn('Catalog index save failed', err)), 2000);
}

// ---------- Download ----------

let job = null; // the running download, shared with every listener
const listeners = new Set();

/** Follow download progress: fn({ running, fetched, total, phase, error }). Returns an unsubscribe. */
export function onProgress(fn) {
  listeners.add(fn);
  fn(job ? job.progress : { running: false });
  return () => listeners.delete(fn);
}
const emit = () => listeners.forEach((fn) => fn(job ? job.progress : { running: false }));

export const isDownloading = () => Boolean(job);

export function cancelDownload() {
  if (job) job.cancelled = true;
}

/** How many titles each tier would hold (one request per type). */
export async function estimate(tierKey) {
  const tier = TIERS[tierKey];
  const [movies, shows] = await Promise.all(TYPES.map((type) => discoverRaw(type, { minVotes: tier[type] }).then((d) => d.total_results || 0)));
  return { movies, shows };
}

async function withRetry(fn, tries = 5) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= tries - 1 || err.status === 401) throw err;
      // 429 = rate limited: back off; network blips get a short pause too.
      await new Promise((r) => setTimeout(r, (err.status === 429 ? 1500 : 600) * (i + 1)));
    }
  }
}

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * Collect every page of titles with at least `minVotes` votes released in
 * [from, to]. TMDB stops at 500 pages per query, so bigger ranges are split
 * in half until each part fits.
 */
async function collect(type, minVotes, from, to, ctx) {
  const first = await withRetry(() => discoverRaw(type, { minVotes, from, to }));
  const pages = first.total_pages || 0;
  if (pages > MAX_PAGES && from && to) {
    const a = Date.parse(from);
    const b = Date.parse(to);
    if (b - a > 86400000) {
      const mid = a + Math.floor((b - a) / 2 / 86400000) * 86400000;
      await collect(type, minVotes, from, isoDay(mid), ctx);
      await collect(type, minVotes, isoDay(mid + 86400000), to, ctx);
      return;
    }
  }
  await ctx.add(type, first.results || []);
  const queue = [];
  for (let p = 2; p <= Math.min(pages, MAX_PAGES); p++) queue.push(p);
  const worker = async () => {
    while (queue.length && !ctx.job.cancelled) {
      const page = queue.shift();
      const data = await withRetry(() => discoverRaw(type, { minVotes, from, to, page }));
      await ctx.add(type, data.results || []);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  await ctx.flush();
}

/**
 * Download (or update) the catalog. `since` limits it to titles released
 * after that date: the weekly refresh only needs recent releases.
 */
export function download(tierKey = 'broad', { since = null, quiet = false } = {}) {
  if (job) return job.promise;
  if (!hasTmdb()) return Promise.reject(new Error('The offline catalog needs a TMDB API key.'));
  const tier = TIERS[tierKey] || TIERS.broad;
  const current = { cancelled: false, progress: { running: true, fetched: 0, total: 0, phase: 'Starting…', quiet } };
  job = current;
  emit();

  current.promise = (async () => {
    let buffer = [];
    const ctx = {
      job: current,
      add(type, list) {
        buffer.push(...list.map((r) => compact(type, r)));
        current.progress.fetched += list.length;
        emit();
        return buffer.length >= 400 ? ctx.flush() : null;
      },
      async flush() {
        const batch = buffer;
        buffer = [];
        await putRecords(batch);
      },
    };
    try {
      if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
      const prev = await getMeta();
      const genres = await genreLists().catch(() => prev?.genres || null);
      await setMeta({ ...(prev || {}), tier: tierKey, genres, complete: false, startedAt: new Date().toISOString() });
      genreNames = null;
      const to = isoDay(Date.now() + 400 * 86400000);
      for (const type of TYPES) {
        current.progress.phase = type === 'movie' ? 'Movies' : 'TV shows';
        const est = await withRetry(() => discoverRaw(type, { minVotes: tier[type], from: since }));
        current.progress.total += est.total_results || 0;
        emit();
        await collect(type, tier[type], since || '1870-01-01', to, ctx);
        if (current.cancelled) break;
      }
      await ctx.flush();
      await saveIndex();
      if (!current.cancelled) {
        current.progress.phase = 'IMDb ratings';
        emit();
        await refreshImdb().catch((err) => console.warn('IMDb ratings for the catalog failed', err));
      }
      const now = new Date().toISOString();
      await setMeta({
        ...(await getMeta()),
        tier: tierKey,
        complete: !current.cancelled || Boolean(prev?.complete),
        fetchedAt: since ? prev?.fetchedAt || now : now,
        refreshedAt: now,
        movies: memIndex.movie.length,
        shows: memIndex.show.length,
      });
      current.progress = { running: false, done: !current.cancelled, cancelled: current.cancelled, fetched: current.progress.fetched, quiet };
    } catch (err) {
      await ctx.flush().catch(() => {});
      await saveIndex().catch(() => {});
      current.progress = { running: false, error: err.message, quiet };
      throw err;
    } finally {
      job = null;
      listeners.forEach((fn) => fn(current.progress));
    }
  })();
  return current.promise;
}

/**
 * Weekly top-up while online: fetch titles released in the last year and a
 * half (that's where new entries come from and where vote counts move).
 */
export async function refreshIfDue() {
  if (job || !navigator.onLine) return false;
  const meta = await getMeta();
  if (!meta?.complete) return false;
  // IMDb ratings: weekly, no TMDB key needed
  if (!meta.imdbAt || Date.now() - Date.parse(meta.imdbAt) > IMDB_REFRESH_DAYS * 86400000) {
    await refreshImdb().catch((err) => console.warn('Catalog IMDb refresh failed', err));
  }
  if (!hasTmdb()) return false;
  const last = Date.parse(meta.refreshedAt || meta.fetchedAt || 0);
  if (Date.now() - last < REFRESH_DAYS * 86400000) return false;
  try {
    await download(meta.tier, { since: isoDay(Date.now() - 548 * 86400000), quiet: true });
    return true;
  } catch (err) {
    console.warn('Catalog refresh failed', err);
    return false;
  }
}

/** IMDb scores for catalog titles: Map(sourceId -> rating). Used to tag online search results. */
export async function imdbScores(type, sourceIds) {
  const out = new Map();
  try {
    const s = await store('titles');
    await Promise.all(sourceIds.map(async (sid) => {
      const rec = await done(s.get(`${type}:${sid}`));
      if (rec?.i) out.set(sid, rec.i[0]);
    }));
  } catch { /* no catalog */ }
  return out;
}

/**
 * Tag every catalog title with its IMDb rating. Downloads two files (~2 MB
 * gzipped) with IMDb ratings keyed by TMDB id; needs no TMDB key.
 */
export async function refreshImdb() {
  const [movie, show] = await Promise.all(TYPES.map(async (t) => {
    const res = await fetch(`${IMDB_URL}${t}.json`);
    if (!res.ok) throw new Error(`IMDb ratings unavailable (${res.status})`);
    return res.json();
  }));
  const maps = { movie, show };
  const db = await open();
  const tx = db.transaction('titles', 'readwrite');
  let count = 0;
  tx.objectStore('titles').openCursor().onsuccess = (e) => {
    const cursor = e.target.result;
    if (!cursor) return;
    const rec = cursor.value;
    const r = maps[rec.t]?.[rec.k.slice(rec.t.length + 6)]; // "movie:tmdb:603" -> "603"
    if (r) count++;
    const before = rec.i ? rec.i.join() : '';
    if ((r ? r.join() : '') !== before) {
      if (r) rec.i = r;
      else delete rec.i;
      cursor.update(rec);
    }
    cursor.continue();
  };
  await txDone(tx);
  await setMeta({ ...(await getMeta()), imdbAt: new Date().toISOString(), imdbCount: count });
  return count;
}

/** Delete the downloaded catalog. */
export async function clear() {
  if (job) {
    cancelDownload();
    await job.promise.catch(() => {});
  }
  const db = await open();
  const tx = db.transaction(['titles', 'index', 'meta'], 'readwrite');
  for (const name of ['titles', 'index', 'meta']) tx.objectStore(name).clear();
  await txDone(tx);
  for (const type of TYPES) {
    memIndex[type] = [];
    memPos[type] = new Map();
  }
}
