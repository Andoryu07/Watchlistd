// IMDb ratings. IMDb has no public API the browser can use, so a daily
// GitHub Actions job (.github/workflows/imdb-ratings.yml) splits IMDb's
// official ratings dataset into 1000 small files on the `imdb-ratings`
// branch. Looking a title up downloads just the one file (~12 KB) its id
// falls into. Ratings are stored on each library item, so they work offline.

import * as db from './db.js';
import { getImdbId, MissingKeyError } from './api.js';
import { alignSeasons } from './seasons.js';
import { carryOver, isActive } from './media.js';

const BASE = 'https://raw.githubusercontent.com/Andoryu07/Watchlistd/imdb-ratings/';
const RECHECK_MS = 7 * 24 * 3600 * 1000;

// "r/692" -> Promise<{ "816692": [rating, votes] }>
// "e/747" -> Promise<{ "903747": { season: [[episode, rating, votes, imdb number]], _: { season: size } } }>
const shards = new Map();

const shardOf = (imdbId, kind = 'r') => `${kind}/${String(Number(imdbId.slice(2)) % 1000).padStart(3, '0')}`;
const keyOf = (imdbId) => String(Number(imdbId.slice(2)));

const KEEP_MS = 3600e3; // the files change daily, and the app can stay open for days

function loadShard(shard) {
  const have = shards.get(shard);
  if (have && Date.now() - have.at < KEEP_MS) return have.file;
  const file = fetch(`${BASE}${shard}.json`).then((res) => {
    if (!res.ok) throw new Error(`IMDb ratings unavailable (${res.status})`);
    return res.json();
  });
  file.catch(() => shards.delete(shard)); // retry next time
  shards.set(shard, { file, at: Date.now() });
  return file;
}

/**
 * When a file was downloaded, for `imdbCheckedAt`. Ten minutes early, because
 * the server can hand out the previous version for a few minutes.
 */
const downloadedAt = (shard) => new Date((shards.get(shard)?.at || Date.now()) - 600e3).toISOString();

const DATA_KEY = 'imdb-data-at';
/** The day IMDb made the figures in use ("2026-12-25T00:48:04Z"), or ''. */
export const imdbDataAt = () => { try { return localStorage.getItem(DATA_KEY) || ''; } catch { return ''; } };

/** When the files were last published, or '' if that can't be told. */
async function publishedAt() {
  try {
    const meta = await loadShard('meta');
    if (meta.dataAt) localStorage.setItem(DATA_KEY, meta.dataAt);
    return meta.updatedAt || '';
  } catch {
    return '';
  }
}

/** Download IMDb's files anew the next time they're needed. */
export const forgetFiles = () => shards.clear();

/** { value, votes } for an IMDb id like "tt0816692"; null if IMDb has no rating. Throws when offline. */
export async function lookup(imdbId) {
  if (!/^tt\d+$/.test(imdbId || '')) return null;
  const row = (await loadShard(shardOf(imdbId)))[keyOf(imdbId)];
  return row ? { value: row[0], votes: row[1] } : null;
}

/**
 * IMDb ratings for TMDB titles (search results, trending, lists): resolves a
 * Map of sourceId ("tmdb:603") -> { value, votes }. Downloads one ~2 KB file
 * per TMDB id mod 1000, cached for the session. Never throws.
 */
export async function imdbForTmdb(type, sourceIds) {
  const out = new Map();
  const byShard = new Map();
  for (const sid of sourceIds) {
    const m = /^tmdb:(\d+)$/.exec(sid || '');
    if (!m) continue;
    const shard = `x/${type === 'movie' ? 'movie' : 'show'}/${String(Number(m[1]) % 1000).padStart(3, '0')}`;
    if (!byShard.has(shard)) byShard.set(shard, []);
    byShard.get(shard).push([sid, m[1]]);
  }
  await Promise.all([...byShard].map(async ([shard, ids]) => {
    try {
      const data = await loadShard(shard);
      for (const [sid, id] of ids) if (data[id]) out.set(sid, { value: data[id][0], votes: data[id][1] });
    } catch { /* offline or not published yet */ }
  }));
  return out;
}

// TMDB -> IMDb ids asked of TMDB directly (for titles Wikidata doesn't link
// yet, mostly brand-new ones), remembered on the device. Misses are retried
// after a few days, as new titles get their IMDb pages linked.
const IDMAP_KEY = 'imdb-idmap';
const IDMAP_RETRY_MS = 3 * 24 * 3600 * 1000;
function idMap() {
  try { return JSON.parse(localStorage.getItem(IDMAP_KEY)) || {}; } catch { return {}; }
}
function saveIdMap(map) {
  const entries = Object.entries(map);
  // Keep it small: the newest 3000 entries are plenty.
  const trimmed = entries.length > 3000 ? Object.fromEntries(entries.sort((a, b) => b[1].at - a[1].at).slice(0, 3000)) : map;
  try { localStorage.setItem(IDMAP_KEY, JSON.stringify(trimmed)); } catch { /* full */ }
}

/** Fill in `imdbScore` on result-like objects ({ type, sourceId }) that don't have one. */
export async function addImdbScores(results) {
  await Promise.all(results.filter((r) => r?.imdbScore == null && r.sourceId?.startsWith('imdb:')).map(async (r) => {
    try { r.imdbScore = (await lookup(r.sourceId.slice(5)))?.value ?? null; } catch { /* offline */ }
  }));
  const missing = results.filter((r) => r && r.imdbScore == null && r.sourceId?.startsWith('tmdb:'));
  const stillMissing = [];
  for (const type of ['movie', 'show']) {
    const list = missing.filter((r) => r.type === type);
    if (!list.length) continue;
    const found = await imdbForTmdb(type, list.map((r) => r.sourceId));
    for (const r of list) {
      if (found.has(r.sourceId)) r.imdbScore = found.get(r.sourceId).value;
      else stillMissing.push(r);
    }
  }
  // Fallback: ask TMDB for the IMDb id of what Wikidata didn't cover.
  if (stillMissing.length && navigator.onLine) {
    const map = idMap();
    const now = Date.now();
    const toAsk = stillMissing.filter((r) => {
      const e = map[`${r.type}:${r.sourceId}`];
      return !e || (!e.id && now - e.at > IDMAP_RETRY_MS);
    }).slice(0, 20);
    await Promise.all(toAsk.map(async (r) => {
      try {
        map[`${r.type}:${r.sourceId}`] = { id: await getImdbId(r.type, r.sourceId), at: now };
      } catch { /* no key or offline: try another time */ }
    }));
    if (toAsk.length) saveIdMap(map);
    await Promise.all(stillMissing.map(async (r) => {
      const id = map[`${r.type}:${r.sourceId}`]?.id;
      if (!id) return;
      try {
        const rating = await lookup(id);
        if (rating) r.imdbScore = rating.value;
      } catch { /* offline */ }
    }));
  }
  return results;
}

/** A show's rated episodes: { season: [[episode, rating, votes, imdb number]], _: { season: size } } (empty if none). */
export async function lookupEpisodes(imdbId) {
  if (!/^tt\d+$/.test(imdbId || '')) return {};
  return (await loadShard(shardOf(imdbId, 'e')))[keyOf(imdbId)] || {};
}

export const EPISODES_VERSION = 2; // 2: IMDb's season split and episode ids
/** False for files published before episode ids were in them. */
const upToDate = (data) => { const row = Object.values(data).find(Array.isArray)?.[0]; return !row || row.length > 3; };

/** Line a show's seasons up with IMDb and put its episode ratings on. */
export function applyEpisodes(show, data) {
  show.seasons = alignSeasons(show.seasons, data, { keep: show.seasonSplit === 'source' });
  if (upToDate(data)) show.epsVersion = EPISODES_VERSION;
}

export const imdbUrl = (imdbId) => `https://www.imdb.com/title/${imdbId}/`;

/** An episode's IMDb page, or its season's episode list when only the show is known. */
export function episodeUrl(show, season, ep) {
  if (ep.imdbId) return imdbUrl(ep.imdbId);
  return show.imdbId ? `${imdbUrl(show.imdbId)}episodes/?season=${season.number}` : null;
}

/** Add `imdbRating` to freshly fetched details. Never throws or waits long. */
export async function withImdb(details, { seasonSplit } = {}) {
  if (!details?.imdbId) return details;
  const timeout = new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 5000));
  try {
    const [rating, episodes] = await Promise.race([Promise.all([
      lookup(details.imdbId),
      details.seasons ? lookupEpisodes(details.imdbId) : null,
    ]), timeout]);
    details.imdbRating = rating;
    if (episodes) {
      const show = { seasons: details.seasons, seasonSplit };
      applyEpisodes(show, episodes);
      details.seasons = show.seasons;
      details.epsVersion = show.epsVersion;
      details.aligned = true;
    }
    details.imdbCheckedAt = downloadedAt(shardOf(details.imdbId));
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
 * re-checks ratings: whenever there are new files for new and running titles,
 * weekly for the rest. Resolves the number of items updated.
 */
export function syncImdb() {
  if (running) return running;
  if (!navigator.onLine) return Promise.resolve(0);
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
    const noEpisodes = (x) => x.type === 'show' && x.seasons?.[0]?.episodes?.[0] && x.epsVersion !== EPISODES_VERSION;
    const published = await publishedAt();
    const due = items.filter((x) => x.imdbId && (!x.imdbCheckedAt || noEpisodes(x)
      || (isActive(x) && published > x.imdbCheckedAt) || Date.now() - Date.parse(x.imdbCheckedAt) > RECHECK_MS));
    const byShard = new Map();
    const add = (shard, x) => {
      if (!byShard.has(shard)) byShard.set(shard, []);
      byShard.get(shard).push(x);
    };
    for (const x of due) {
      add(shardOf(x.imdbId), x);
      if (x.type === 'show') add(shardOf(x.imdbId, 'e'), x);
    }
    const ok = new Set(); // items whose files all loaded
    const found = new Map(); // item -> its rows, by kind of file
    const failed = new Set();
    await pool([...byShard.keys()], 4, async (s) => {
      try {
        const data = await loadShard(s);
        for (const x of byShard.get(s)) {
          found.set(x, { ...found.get(x), [s[0]]: data[keyOf(x.imdbId)] || null });
          ok.add(x);
        }
      } catch {
        for (const x of byShard.get(s)) failed.add(x); // try again on the next sync
      }
    });
    for (const x of ok) {
      if (!failed.has(x)) changed.add(x);
    }

    // Onto what's stored by now: you may have rated something meanwhile.
    for (const x of changed) {
      const store = x.type === 'movie' ? 'movies' : 'shows';
      const item = await db.get(store, x.id);
      if (!item) continue; // deleted in the meantime
      item.imdbId = x.imdbId;
      const rows = failed.has(x) ? null : found.get(x);
      if (rows) {
        item.imdbRating = rows.r ? { value: rows.r[0], votes: rows.r[1] } : null;
        if (x.type === 'show') await carryOver(item, () => applyEpisodes(item, rows.e || {}));
        item.imdbCheckedAt = downloadedAt(shardOf(x.imdbId));
      }
      await db.putRaw(store, item);
    }
    return changed.size;
  })().finally(() => { running = null; });
  return running;
}
