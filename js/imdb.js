// IMDb ratings. IMDb has no public API the browser can use, so a daily
// GitHub Actions job (.github/workflows/imdb-ratings.yml) splits IMDb's
// official ratings dataset into 1000 small files on the `imdb-ratings`
// branch. Looking a title up downloads just the one file (~12 KB) its id
// falls into. Ratings are stored on each library item, so they work offline.

import * as db from './db.js';
import { getImdbId, MissingKeyError } from './api.js';

const BASE = 'https://raw.githubusercontent.com/Andoryu07/Watchlistd/imdb-ratings/r/';
const RECHECK_MS = 7 * 24 * 3600 * 1000;
const SYNC_KEY = 'imdb-sync-at';

const shards = new Map(); // "692" -> Promise<{ "816692": [rating, votes] }>

const shardOf = (imdbId) => String(Number(imdbId.slice(2)) % 1000).padStart(3, '0');

function loadShard(shard) {
  if (!shards.has(shard)) {
    const p = fetch(`${BASE}${shard}.json`).then((res) => {
      if (!res.ok) throw new Error(`IMDb ratings unavailable (${res.status})`);
      return res.json();
    });
    p.catch(() => shards.delete(shard)); // retry next time
    shards.set(shard, p);
  }
  return shards.get(shard);
}

/** { value, votes } for an IMDb id like "tt0816692"; null if IMDb has no rating. Throws when offline. */
export async function lookup(imdbId) {
  if (!/^tt\d+$/.test(imdbId || '')) return null;
  const row = (await loadShard(shardOf(imdbId)))[String(Number(imdbId.slice(2)))];
  return row ? { value: row[0], votes: row[1] } : null;
}

export const imdbUrl = (imdbId) => `https://www.imdb.com/title/${imdbId}/`;

/** Add `imdbRating` to freshly fetched details. Never throws or waits long. */
export async function withImdb(details) {
  if (!details?.imdbId) return details;
  try {
    const rating = await Promise.race([lookup(details.imdbId), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 5000))]);
    details.imdbRating = rating;
    details.imdbCheckedAt = new Date().toISOString();
  } catch { /* keep whatever the item had */ }
  return details;
}

async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

let running = null;

/**
 * Fill in IMDb ratings for the library: looks up missing IMDb ids, then
 * refreshes ratings older than a week. Runs at most once a day, online.
 * Resolves the number of items updated.
 */
export function syncImdb({ force = false } = {}) {
  if (running) return running;
  if (!navigator.onLine) return Promise.resolve(0);
  if (!force) {
    const last = Number(localStorage.getItem(SYNC_KEY) || 0);
    if (Date.now() - last < 24 * 3600 * 1000) return Promise.resolve(0);
  }
  running = (async () => {
    const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
    const items = [...movies, ...shows].filter((x) => x.sourceId && !x.manual);
    const changed = new Set();

    // 1. IMDb ids for items saved before ratings existed
    let noKey = false;
    await pool(items.filter((x) => x.imdbId === undefined), 4, async (x) => {
      if (noKey) return;
      try {
        x.imdbId = await getImdbId(x.type, x.sourceId);
        changed.add(x);
      } catch (err) {
        if (err instanceof MissingKeyError) noKey = true;
      }
    });

    // 2. Ratings, one download per file
    const due = items.filter((x) => x.imdbId && (!x.imdbCheckedAt || Date.now() - Date.parse(x.imdbCheckedAt) > RECHECK_MS));
    const byShard = new Map();
    for (const x of due) {
      const s = shardOf(x.imdbId);
      if (!byShard.has(s)) byShard.set(s, []);
      byShard.get(s).push(x);
    }
    await pool([...byShard.keys()], 4, async (s) => {
      try {
        const data = await loadShard(s);
        for (const x of byShard.get(s)) {
          const row = data[String(Number(x.imdbId.slice(2)))];
          x.imdbRating = row ? { value: row[0], votes: row[1] } : null;
          x.imdbCheckedAt = new Date().toISOString();
          changed.add(x);
        }
      } catch { /* try again on the next sync */ }
    });

    for (const x of changed) await db.putRaw(x.type === 'movie' ? 'movies' : 'shows', x);
    try { localStorage.setItem(SYNC_KEY, String(Date.now())); } catch { /* ignore */ }
    if (changed.size) window.dispatchEvent(new CustomEvent('library-synced', { detail: { updated: changed.size } }));
    return changed.size;
  })().finally(() => { running = null; });
  return running;
}
