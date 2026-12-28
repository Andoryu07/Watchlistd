// Sync between devices through a private GitHub repository.
//
// Each device keeps its full library locally (so everything works offline)
// and, when connected, merges it with one compressed file in a private repo
// of yours: watchlistd-sync.json.gz. A sync pulls that file, merges it with
// local data, applies what's new here and pushes the merged result back.
//
// Merging: for each movie, show and diary entry the most recently edited copy
// wins (updatedAt). Deletions are passed on as tombstones and win over older
// copies. Your own lists move as a whole, newest wins.
//
// Access is a fine-grained GitHub token limited to that one repository
// (Contents: read and write), stored only on this device.

import * as db from './db.js';
import { customLists, customListsAt, replaceCustomLists } from './lists.js';

const CONF_KEY = 'sync-config';
const STATE_KEY = 'sync-state';
const FILE = 'watchlistd-sync.json.gz';
const API = 'https://api.github.com';
const PUSH_DELAY = 15000; // after a change, wait for more before pushing
const PUBLIC_URL = 'https://andoryu07.github.io/Watchlistd/';

// ---------- Tokens and setup links ----------

/**
 * A token as typed or pasted, cleaned of what copying tends to add: spaces,
 * line breaks (long tokens wrap in chat apps), invisible characters, quotes.
 */
export function cleanToken(raw) {
  return (raw || '').replace(/[\s\u200B-\u200D\u2060\uFEFF"'`<>]/g, '');
}

/** A readable reason why this can't be a whole GitHub token, or null if it looks fine. */
export function tokenProblem(token) {
  if (!token) return 'Paste the token.';
  if (/^github_pat_[A-Za-z0-9_]{70,}$/.test(token) || /^gh[pousr]_[A-Za-z0-9]{30,}$/.test(token)) return null;
  if (/^github_pat_/.test(token)) return `That token looks cut off: it has ${token.length} characters, a whole one has about 93. Copy it again, or use a setup link from a device that's already connected.`;
  return `That doesn't look like a GitHub token (they start with github_pat_). It has ${token.length} characters.`;
}

/** Masked description of a token for error messages: "github_pat_11AB…, 93 characters". */
const describe = (t) => `${t.slice(0, 15)}…, ${t.length} characters`;

/** A link that sets up sync on another device (repo + token, in the part of the URL that never leaves the device). */
export function setupLink(conf = getConfig()) {
  if (!conf) return '';
  const code = btoa(JSON.stringify({ r: conf.repo, t: conf.token })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${PUBLIC_URL}#/sync/${code}`;
}

/** { repo, token } from a setup link (or just its code), or null if it isn't one. */
export function parseSetup(text) {
  const t = (text || '').trim();
  const m = /#\/sync\/([A-Za-z0-9_-]+)/.exec(t) || /^([A-Za-z0-9_-]{60,})$/.exec(t);
  if (!m) return null;
  try {
    const json = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')));
    return json && json.r && json.t ? { repo: json.r, token: json.t } : null;
  } catch {
    return null;
  }
}

// ---------- Settings ----------

export function getConfig() {
  try { return JSON.parse(localStorage.getItem(CONF_KEY)) || null; } catch { return null; }
}
function setConfig(conf) {
  try {
    if (conf) localStorage.setItem(CONF_KEY, JSON.stringify(conf));
    else localStorage.removeItem(CONF_KEY);
  } catch { /* ignore */ }
}
export function getState() {
  try { return JSON.parse(localStorage.getItem(STATE_KEY)) || {}; } catch { return {}; }
}
function setState(patch) {
  const next = { ...getState(), ...patch };
  try { localStorage.setItem(STATE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent('sync-state', { detail: next }));
  return next;
}

export const isConnected = () => Boolean(getConfig()?.repo && getConfig()?.token);

// ---------- Token expiry ----------
//
// GitHub sends a token's expiry date in a response header that browsers
// aren't allowed to read. The Android app reads it natively, then saves it
// in the sync file (tagged with a fingerprint of the token), so your other
// devices learn it from there. Where it's still unknown it can be set by hand.

const WARN_DAYS = 7;

async function fingerprint(token) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return [...bytes.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The Android app: read the expiry header natively. ISO date, null (never expires) or undefined (unknown). */
async function readNativeExpiry(conf) {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform?.()) return undefined;
  try {
    const res = await cap.nativePromise('CapacitorHttp', 'request', {
      url: `${API}/repos/${conf.repo}`,
      method: 'GET',
      headers: { Authorization: `Bearer ${conf.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    });
    if (res.status !== 200) return undefined;
    const key = Object.keys(res.headers || {}).find((k) => k.toLowerCase() === 'github-authentication-token-expiration');
    if (!key) return null; // a token without an expiry date
    const raw = String(res.headers[key]).trim(); // "2027-01-20 10:00:00 UTC"
    const t = Date.parse(raw.replace(' UTC', 'Z').replace(' ', 'T'));
    return Number.isNaN(t) ? undefined : new Date(t).toISOString();
  } catch {
    return undefined;
  }
}

/** { at, source } — at: ISO date, null = never expires; undefined when unknown. */
export const tokenExpiry = () => getConfig()?.expiry;

/** Set the expiry by hand ("YYYY-MM-DD"), where it couldn't be read. Empty clears it (on every device). */
export function setManualExpiry(date) {
  const conf = getConfig();
  if (!conf) return;
  const now = new Date().toISOString();
  // A cleared date is kept as "manual, no date" so the clearing syncs too.
  setConfig({ ...conf, expiry: date ? { at: new Date(`${date}T12:00:00`).toISOString(), source: 'manual', setAt: now, checkedAt: now } : { source: 'manual', setAt: now, checkedAt: now } });
  setState({});
  schedule(1500); // share it with the other devices
}

/** Days until the token expires (negative once expired), or null if unknown / never. */
export function daysLeft(conf = getConfig()) {
  const at = conf?.expiry?.at;
  if (!at) return null;
  return Math.ceil((Date.parse(at) - Date.now()) / 864e5);
}

/** True when the token expires within a week (or already has). */
export const expiresSoon = () => { const d = daysLeft(); return d !== null && d <= WARN_DAYS; };

/** Swap in a new token for the same repository (e.g. when the old one expires). */
export async function replaceToken(token) {
  const conf = getConfig();
  if (!conf) throw new SyncError('Sync isn\'t connected on this device.');
  const { conf: tested } = await testConnection(conf.repo, token);
  setConfig({ ...conf, token: tested.token, expiry: undefined });
  setState({ lastError: null });
  return syncNow({ reason: 'token' });
}

// ---------- GitHub ----------

class SyncError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function gh(conf, path, { method = 'GET', body, accept = 'application/vnd.github+json' } = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Accept: accept,
        Authorization: `Bearer ${conf.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new SyncError('Couldn\'t reach GitHub. Are you offline?', 0);
  }
  if (res.status === 401) throw new SyncError('GitHub didn\'t accept the token. It may have expired or been revoked.', 401);
  if (res.status === 403) throw new SyncError('The token can\'t access that repository. Give it "Contents: Read and write" for it.', 403);
  if (res.status === 404) throw new SyncError('Not found.', 404);
  if (res.status === 409 || res.status === 422) throw new SyncError('Changed on another device meanwhile.', 409);
  if (!res.ok) throw new SyncError(`GitHub error (${res.status}).`, res.status);
  return res;
}

const filePath = (conf) => `/repos/${conf.repo}/contents/${FILE}`;

/**
 * Check a repo + token before saving them. Resolves { private } or throws
 * a readable error.
 */
export async function testConnection(repo, token) {
  const conf = {
    repo: (repo || '').trim().replace(/^https?:\/\/(www\.)?github\.com\//, '').replace(/(\.git)?\/*$/, ''),
    token: cleanToken(token),
  };
  if (!/^[\w.-]+\/[\w.-]+$/.test(conf.repo)) throw new SyncError('Repository should look like your-name/watchlistd-sync.');
  const problem = tokenProblem(conf.token);
  if (problem) throw new SyncError(problem);
  let info;
  try {
    info = await (await gh(conf, `/repos/${conf.repo}`)).json();
  } catch (err) {
    if (err.status === 404) throw new SyncError('Repository not found, or the token can\'t see it. Check the name, and that the token was given access to this repository.');
    if (err.status === 401) {
      throw new SyncError(`GitHub didn't accept the token (${describe(conf.token)}). If the same token works on another device, it changed while copying it here: on that device use "Connect another device" for a QR code / setup link instead.`, 401);
    }
    throw err;
  }
  if (info.permissions && !info.permissions.push) throw new SyncError('The token can read but not write that repository. Give it "Contents: Read and write".');
  return { conf, private: Boolean(info.private) };
}

export async function connect(repo, token) {
  const { conf, private: isPrivate } = await testConnection(repo, token);
  setConfig({ ...conf, device: deviceName() });
  setState({ lastSync: null, lastError: null });
  const result = await syncNow({ reason: 'connect' });
  return { ...result, private: isPrivate };
}

export function disconnect() {
  setConfig(null);
  setState({ lastSync: null, lastError: null, sha: null });
}

function deviceName() {
  const ua = navigator.userAgent;
  if (window.Capacitor?.isNativePlatform?.()) return 'Android app';
  if (/Android/i.test(ua)) return 'Android browser';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Mac OS/i.test(ua)) return 'Mac';
  return 'Browser';
}

// ---------- Encoding (gzip + base64) ----------

async function gzip(text) {
  if (!('CompressionStream' in window)) throw new SyncError('This browser is too old for sync (no CompressionStream).');
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}
function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromBase64(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The remote document and its sha, or { doc: null } if there's none yet. */
async function pull(conf) {
  let meta;
  try {
    meta = await (await gh(conf, filePath(conf))).json();
  } catch (err) {
    if (err.status === 404) return { doc: null, sha: null };
    throw err;
  }
  let bytes;
  if (meta.content && meta.encoding === 'base64') bytes = fromBase64(meta.content);
  else bytes = new Uint8Array(await (await gh(conf, filePath(conf), { accept: 'application/vnd.github.raw+json' })).arrayBuffer());
  const doc = JSON.parse(await gunzip(bytes));
  if (doc.app !== 'watchlistd-sync') throw new SyncError('The sync file in that repository isn\'t one of ours.');
  return { doc, sha: meta.sha };
}

async function push(conf, doc, sha) {
  const content = toBase64(await gzip(JSON.stringify(doc)));
  const res = await gh(conf, filePath(conf), {
    method: 'PUT',
    body: { message: `Sync from ${conf.device || 'a device'}`, content, ...(sha ? { sha } : {}) },
  });
  return (await res.json()).content?.sha || null;
}

// ---------- Merging ----------

const STORES = db.STORES;
const stamp = (r) => r?.updatedAt || r?.addedAt || '';
/** When a title's details and scores were last downloaded (not an edit of yours). */
const detailsAt = (r) => [r?.detailsFetchedAt || '', r?.imdbCheckedAt || ''].sort().at(-1);

async function localDoc() {
  const stores = {};
  for (const s of STORES) stores[s] = await db.getAll(s);
  return {
    stores,
    tombstones: db.tombstones(),
    lists: customLists({ all: true }),
    listsAt: customListsAt(),
  };
}

/** Combine two copies of the same title (added separately on two devices). */
function combine(win, other, now) {
  const out = { ...win, updatedAt: now };
  out.favorite = Boolean(win.favorite || other.favorite);
  out.watched = Boolean(win.watched || other.watched);
  if (out.rating == null) out.rating = other.rating ?? null;
  if (!(out.review || '').trim()) out.review = other.review || '';
  if (out.watched) out.watchlist = false;
  else out.watchlist = Boolean(win.watchlist || other.watchlist);
  if (!out.plan && other.plan) out.plan = other.plan; // on the cinema planner
  if (win.seasons && other.seasons) {
    const theirs = new Map(other.seasons.flatMap((s) => s.episodes.map((e) => [`${s.number}x${e.number}`, e])));
    out.seasons = win.seasons.map((s) => ({
      ...s,
      episodes: s.episodes.map((e) => {
        const o = theirs.get(`${s.number}x${e.number}`);
        if (!o) return e;
        return {
          ...e,
          watched: Boolean(e.watched || o.watched),
          watchedAt: e.watchedAt || o.watchedAt || null,
          rating: e.rating ?? o.rating ?? null,
          note: e.note || o.note,
        };
      }),
    }));
  }
  return out;
}

const sameRecord = (a, b) => a === b || (a && b && stamp(a) === stamp(b) && JSON.stringify(a) === JSON.stringify(b));

/**
 * Merge local and remote. Returns the merged document plus what has to
 * change locally ({ puts, dels } per store) and whether remote is behind.
 */
export function merge(local, remote) {
  const now = new Date().toISOString();
  const tombs = new Map();
  for (const t of [...(remote?.tombstones || []), ...local.tombstones]) {
    const k = `${t.s}:${t.id}`;
    if (!tombs.has(k) || tombs.get(k).at < t.at) tombs.set(k, t);
  }
  const out = {};
  // 1. Newest copy of every record wins; tombstones win over older copies.
  for (const s of STORES) {
    const mine = new Map(local.stores[s].map((r) => [r.id, r]));
    const theirs = new Map((remote?.stores?.[s] || []).map((r) => [r.id, r]));
    out[s] = new Map();
    for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
      const a = mine.get(id);
      const b = theirs.get(id);
      const same = a && b && stamp(a) === stamp(b); // same edit: the fresher details and scores win
      let win = !b || (a && (same ? detailsAt(a) >= detailsAt(b) : stamp(a) > stamp(b))) ? a : b;
      const t = tombs.get(`${s}:${id}`);
      if (t && t.at >= stamp(win)) win = null;
      if (win) out[s].set(id, win);
    }
  }
  // 2. The same title saved separately on two devices: keep one, move the diary.
  const moved = new Map();
  for (const s of ['movies', 'shows']) {
    const bySource = new Map();
    for (const r of out[s].values()) {
      if (!r.sourceId) continue;
      if (!bySource.has(r.sourceId)) bySource.set(r.sourceId, []);
      bySource.get(r.sourceId).push(r);
    }
    for (const group of bySource.values()) {
      if (group.length < 2) continue;
      group.sort((x, y) => stamp(y).localeCompare(stamp(x)) || x.id.localeCompare(y.id));
      let keep = group[0];
      for (const dup of group.slice(1)) {
        keep = combine(keep, dup, now);
        out[s].delete(dup.id);
        tombs.set(`${s}:${dup.id}`, { s, id: dup.id, at: now });
        moved.set(dup.id, keep.id);
      }
      out[s].set(keep.id, keep);
    }
  }
  if (moved.size) {
    for (const [id, e] of out.diary) {
      if (moved.has(e.mediaId)) out.diary.set(id, { ...e, mediaId: moved.get(e.mediaId), updatedAt: now });
    }
  }
  // 3. What changes here, and whether the remote copy is behind.
  const merged = { stores: {}, tombstones: [...tombs.values()] };
  const localOps = {};
  let remoteBehind = !remote;
  let detailsBehind = false; // only downloaded details differ
  for (const s of STORES) {
    const mine = new Map(local.stores[s].map((r) => [r.id, r]));
    const theirs = new Map((remote?.stores?.[s] || []).map((r) => [r.id, r]));
    merged.stores[s] = [...out[s].values()];
    const ops = { puts: [], dels: [], details: 0 }; // details: puts that are only fresher details
    for (const [id, r] of out[s]) {
      const own = mine.get(id);
      if (!sameRecord(r, own)) {
        ops.puts.push(r);
        if (own && stamp(own) === stamp(r)) ops.details++;
      }
      const other = theirs.get(id);
      if (sameRecord(r, other)) continue;
      if (other && stamp(other) === stamp(r)) detailsBehind = true;
      else remoteBehind = true;
    }
    for (const id of mine.keys()) if (!out[s].has(id)) ops.dels.push(id);
    for (const id of theirs.keys()) if (!out[s].has(id)) remoteBehind = true;
    localOps[s] = ops;
  }
  // Your lists: the newest set wins
  const remoteListsNewer = Boolean(remote) && (remote.listsAt || '') > (local.listsAt || '');
  merged.lists = remoteListsNewer ? remote.lists || [] : local.lists;
  merged.listsAt = remoteListsNewer ? remote.listsAt : local.listsAt;
  if (!remoteListsNewer && (local.listsAt || '') !== (remote?.listsAt || '')) remoteBehind = true;
  if (merged.tombstones.length !== (remote?.tombstones || []).length) remoteBehind = true;
  return { merged, localOps, remoteListsNewer, remoteBehind, detailsBehind };
}

async function applyLocal({ localOps, remoteListsNewer, merged }) {
  let n = 0;
  for (const s of STORES) {
    for (const rec of localOps[s].puts) { await db.putRaw(s, rec); n++; }
    for (const id of localOps[s].dels) { await db.delRaw(s, id); n++; }
    n -= localOps[s].details; // not something you changed: no "synced" message
  }
  db.saveTombstones(merged.tombstones);
  if (remoteListsNewer) { replaceCustomLists(merged.lists, merged.listsAt); n++; }
  return n;
}

// ---------- Running ----------

let running = null;
let pending = false;

/**
 * Pull, merge and push. Resolves { pulled, pushed } (pulled = local changes
 * that came from other devices). Safe to call often; runs one at a time.
 */
export function syncNow({ reason = 'manual' } = {}) {
  const conf = getConfig();
  if (!conf) return Promise.resolve({ pulled: 0, pushed: false, skipped: true });
  if (running) { pending = true; return running; }
  running = (async () => {
    setState({ busy: true });
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const { doc: remote, sha } = await pull(conf);
          // Token expiry: read it (Android, once a day) or learn it from the sync file.
          const fp = await fingerprint(conf.token);
          let expiry = conf.expiry;
          const stale = !expiry?.checkedAt || Date.now() - Date.parse(expiry.checkedAt) > 864e5;
          if (stale || expiry?.source !== 'github') {
            const at = await readNativeExpiry(conf);
            if (at !== undefined) expiry = { at, source: 'github', checkedAt: new Date().toISOString() };
          }
          // Shared by another device (same token). GitHub's own date beats one
          // typed in by hand; between two typed-in dates (or clearing one) the newest wins.
          const shared = remote?.tokenExpiry?.fp === fp ? remote.tokenExpiry : null;
          if (shared && expiry?.source !== 'github' && (shared.source === 'github' || !expiry || (shared.setAt || '') > (expiry.setAt || ''))) {
            expiry = { at: shared.at, source: shared.source, setAt: shared.setAt, checkedAt: new Date().toISOString() };
          }
          if (JSON.stringify(expiry) !== JSON.stringify(conf.expiry)) setConfig({ ...getConfig(), expiry });
          const tokenExpiry = expiry ? { fp, at: expiry.at, source: expiry.source, setAt: expiry.setAt } : shared;
          const local = await localDoc();
          const result = merge(local, remote);
          // Share a newly learned (or changed) expiry date with the other devices.
          const sameAsShared = shared && tokenExpiry && shared.at === tokenExpiry.at && shared.source === tokenExpiry.source && (shared.setAt || '') === (tokenExpiry.setAt || '');
          if (tokenExpiry && !sameAsShared) result.remoteBehind = true;
          const pulled = await applyLocal(result);
          let pushed = false;
          // Fresher scores alone go along at most about once a day.
          const lastPush = Date.parse(remote?.updatedAt || '') || 0;
          if (result.remoteBehind || (result.detailsBehind && Date.now() - lastPush > 20 * 3600e3)) {
            const doc = {
              app: 'watchlistd-sync',
              v: 1,
              updatedAt: new Date().toISOString(),
              device: conf.device,
              tokenExpiry,
              ...result.merged,
            };
            await push(conf, doc, sha);
            pushed = true;
          }
          setState({ busy: false, lastSync: new Date().toISOString(), lastError: null });
          if (pulled) window.dispatchEvent(new CustomEvent('sync-pulled', { detail: { pulled, reason } }));
          return { pulled, pushed };
        } catch (err) {
          // Another device pushed between our pull and push: start over once.
          if (err.status === 409 && attempt < 2) continue;
          throw err;
        }
      }
    } catch (err) {
      setState({ busy: false, lastError: err.message || String(err) });
      throw err;
    }
  })().finally(() => {
    running = null;
    if (pending) {
      pending = false;
      schedule(2000);
    }
  });
  return running;
}

let timer = null;
function schedule(delay = PUSH_DELAY) {
  if (!isConnected()) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (navigator.onLine) syncNow({ reason: 'auto' }).catch(() => {});
  }, delay);
}

/** Start automatic syncing: at launch, when coming back to the app, after changes. */
export function startAutoSync() {
  window.addEventListener('db-changed', () => schedule());
  window.addEventListener('online', () => schedule(1500));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const last = Date.parse(getState().lastSync || 0);
    if (Date.now() - last > 60 * 1000) schedule(500);
  });
  // Leaving the app: push what's waiting right away.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer) {
      clearTimeout(timer);
      timer = null;
      if (navigator.onLine && isConnected()) syncNow({ reason: 'leaving' }).catch(() => {});
    }
  });
  schedule(2500);
}
