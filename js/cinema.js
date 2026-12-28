// Showtimes and ticket prices of Cinema City and CineStar in Czechia. Their
// own sites don't let other pages read them, so a job
// (.github/workflows/cinema.yml) publishes a small file per cinema a few
// times a day; the format is described in scripts/cinema.mjs.

import { plain } from './imdbindex.js';
import { plannerPrefs } from './lists.js';

const BASE = 'https://raw.githubusercontent.com/Andoryu07/Watchlistd/cinema/';
const KEEP_MS = 30 * 60e3;
const files = new Map();

/** A published file: from memory, the network, or the copy kept for when you're offline. */
function load(path) {
  const have = files.get(path);
  if (have && Date.now() - have.at < KEEP_MS) return have.file;
  const file = (async () => {
    const store = await globalThis.caches?.open('cinema').catch(() => null);
    try {
      const res = await fetch(`${BASE}${path}`);
      if (!res.ok) throw new Error(`Showtimes unavailable (${res.status})`);
      await store?.put(`${BASE}${path}`, res.clone()).catch(() => {});
      return await res.json();
    } catch (err) {
      const kept = await store?.match(`${BASE}${path}`);
      if (kept) return kept.json();
      throw err;
    }
  })();
  file.catch(() => files.delete(path));
  files.set(path, { file, at: Date.now() });
  return file;
}

/** All cinemas: [{ id, chain, name, city, buy, prices }]. */
export const allCinemas = async () => (await load('index.json')).cinemas;

/** The ones you picked, as saved ({ id, chain, name }). */
export const myCinemas = () => plannerPrefs().cinemas || [];

// ---------- Finding a movie in a programme ----------

// Extra words cinemas put after a title: versions have their own entries.
const VERSION = /\s+(ukr|ua|ua zneni|3d|2d|imax|4dx|dabing|titulky|infinity vision|predpremiera|specialni projekce|extended|prodlouzena verze)$/;
export function bareTitle(t) {
  let s = plain(t);
  for (let next; (next = s.replace(VERSION, '')) !== s && next;) s = next;
  return s;
}

/** The programme's entries for a movie: same title (English, original or Czech), about the same time. */
export function findFilms(films, movie) {
  const names = new Set([movie.title, movie.originalTitle, movie.plan?.info?.title].filter(Boolean).map(bareTitle));
  const date = movie.plan?.info?.date || movie.releaseDate || '';
  return films.filter((f) => f.t.some((t) => names.has(bareTitle(t)))
    // A new movie can share its title with an old one
    && !(date && f.d && Math.abs(Date.parse(f.d) - Date.parse(date)) > 400 * 864e5));
}

const localNow = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16); };

/**
 * Showings still to come at your cinemas:
 * [{ cinema, chain, name, at: '2026-12-28T16:50', id, lang, formats: [], url, price }], soonest first.
 * `failed` counts cinemas whose programme couldn't be loaded.
 */
export async function showingsOf(movie, cinemas = myCinemas()) {
  const now = localNow();
  let failed = 0;
  let index = [];
  try { index = await allCinemas(); } catch { return { showings: [], failed: cinemas.length }; }
  const lists = await Promise.all(cinemas.map(async (mine) => {
    const c = index.find((x) => x.id === mine.id);
    if (!c) return [];
    try {
      const doc = await load(`c/${c.id}.json`);
      return findFilms(doc.films, movie).flatMap((f) => f.s.filter((s) => s[0] > now).map(([at, id, lang, formats]) => {
        const list = formats ? formats.split(' ') : [];
        return { cinema: c.id, chain: c.chain, name: c.name, at, id, lang, formats: list, url: c.buy.replace('{id}', id), price: priceOf(doc.prices, list) };
      }));
    } catch {
      failed++;
      return [];
    }
  }));
  return { showings: lists.flat().sort((a, b) => a.at.localeCompare(b.at) || a.name.localeCompare(b.name)), failed };
}

// ---------- Prices ----------

export const LANGS = { dub: 'Dubbed', sub: 'Subtitles', orig: 'Original', ua: 'Ukrainian' };
export const FORMATS = { '3d': '3D', imax: 'IMAX', '4dx': '4DX', screenx: 'ScreenX', vip: 'VIP', atmos: 'Atmos', super: 'Superscreen', '70mm': '70 mm', infinity: 'Infinity Vision', deluxe: 'Theatre Deluxe', gold: 'Gold Class', boutique: 'Boutique', mini: 'Mini kino', hit: 'HIT', event: 'Event' };
/** The kinds of ticket you can note your usual price for. */
export const USUAL = { std: 'Standard 2D', '3d': '3D', imax: 'IMAX', '4dx': '4DX', vip: 'VIP' };

/**
 * Price of a showing: { value, source: 'list' | 'usual' } or null.
 * 'list' comes from the cinema's own price list (CineStar), for the cheapest
 * seat in that hall; 'usual' is what you entered yourself.
 */
export function priceOf(prices, formats = [], prefs = plannerPrefs()) {
  const has = (f) => formats.includes(f);
  if (prices) {
    const list = prices[prefs.club ? 'club' : 'basic']?.[prefs.reduced ? 'reduced' : 'adult'] || {};
    const seat = ['gold', 'boutique', 'deluxe', 'mini'].find(has) || 'std';
    const base = list[seat]?.[prefs.inApp ? 0 : 1];
    if (!base) return null;
    return { value: base + (has('hit') ? prices.hit || 0 : 0) + (has('3d') ? prices.d3 || 0 : 0) + (has('event') ? prices.event || 0 : 0), source: 'list' };
  }
  const usual = prefs.usual || {};
  const value = usual[['4dx', 'imax', 'vip', '3d'].find((f) => has(f) && usual[f])] || usual.std;
  return value ? { value, source: 'usual' } : null;
}

/** What a ticket will roughly cost before you've picked a showing. */
export async function roughPrice() {
  for (const mine of myCinemas()) {
    if (mine.chain !== 'CineStar') continue;
    try {
      const price = priceOf((await load(`c/${mine.id}.json`)).prices);
      if (price) return price;
    } catch { /* offline */ }
  }
  return priceOf(null);
}

export const czk = (n) => `${n.toLocaleString('cs-CZ')} Kč`;
