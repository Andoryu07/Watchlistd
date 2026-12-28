// Programmes of the Czech cinemas for the planner, as small files:
//
//   index.json       { updatedAt, cinemas: [{ id, chain, name, city, lat, lon, buy, prices }] }
//   c/<id>.json      { updatedAt, prices, films: [{ t: [titles], k: [plain titles], d: premiere, len, url, s: [[start, id, language, formats]] }] }
//
//   node scripts/cinema.mjs <output folder> [--previous <folder>] [--only cc-1035,cs-hradec]
//
// Cinema City: the public programme data its website uses (no prices there).
// CineStar: the public pages of cinestar.cz, which carry their data with
// them, and the price list of each cinema. One request at a time per chain,
// with a pause, as these are ordinary websites. A cinema that can't be read
// keeps its file from the last run.

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bareTitle } from '../js/imdbindex.js';

const CC = 'https://www.cinemacity.cz/cz/data-api-service/v1/quickbook/10101';
const CS = 'https://cinestar.cz';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (t) => (t || '').replace(/\s+/g, ' ').trim();

async function get(url) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; watchlistd-planner)' }, signal: AbortSignal.timeout(30000) });
      if (res.ok) return await res.text();
      if (res.status === 404 || i >= 2) throw Object.assign(new Error(`${res.status} ${url}`), { final: true });
    } catch (err) {
      if (err.final || i >= 2) throw err;
    }
    await sleep(2000 * (i + 1));
  }
}

// ---------- Cinema City ----------

const CC_FORMATS = { '3d': '3d', imax: 'imax', '4dx': '4dx', screenx: 'screenx', vip: 'vip', 'dolby-atmos': 'atmos', superscreen: 'super', '70-mm': '70mm', 'infinity-vision': 'infinity' };

/** Language and formats of a Cinema City showing. */
export function ccVersion(attrs, auditorium = '') {
  const has = (a) => attrs.includes(a);
  const lang = has('dubbed-lang-uk') ? 'ua' : has('dubbed') ? 'dub' : has('subbed') ? 'sub' : 'orig';
  const formats = Object.keys(CC_FORMATS).filter(has).map((a) => CC_FORMATS[a]);
  if (/\bimax\b/i.test(auditorium) && !formats.includes('imax')) formats.push('imax');
  return [lang, formats.join(' ')];
}

async function cinemaCity(only, pause) {
  const body = async (path) => JSON.parse(await get(`${CC}/${path}`)).body;
  const until = `${new Date().getFullYear() + 1}-12-31`;
  const { cinemas } = await body(`cinemas/with-event/until/${until}?attr=&lang=cs_CZ`);
  const english = new Map((await body(`films/until/${until}?attr=&lang=en_GB`)).films.map((f) => [f.id.toLowerCase(), clean(f.name)]));
  const out = [];
  for (const c of cinemas) {
    const id = `cc-${c.id}`;
    if (only && !only.includes(id)) continue;
    const info = { id, chain: 'Cinema City', name: clean(c.displayName.split(',')[0]), city: clean(c.addressInfo?.city), lat: c.latitude, lon: c.longitude, buy: `https://www.cinemacity.cz/cz/booking-router/launch/${c.id}/{id}?lang=cs` };
    try {
      const films = new Map();
      const { dates } = await body(`dates/in-cinema/${c.id}/until/${until}?attr=&lang=cs_CZ`);
      for (const date of dates) {
        const day = await body(`film-events/in-cinema/${c.id}/at-date/${date}?attr=&lang=cs_CZ`);
        for (const f of day.films) {
          const key = f.id.toLowerCase();
          if (!films.has(key)) films.set(key, { t: [...new Set([clean(f.name), english.get(key)].filter(Boolean))], d: (f.releaseDate || '').slice(0, 10), len: f.length || null, url: f.link, s: [] });
        }
        for (const e of day.events) films.get(e.filmId.toLowerCase())?.s.push([e.eventDateTime.slice(0, 16), String(e.id), ...ccVersion(e.attributeIds, `${e.auditorium || ''} ${e.auditoriumTinyName || ''}`)]);
        await sleep(pause);
      }
      out.push({ info, prices: null, films: [...films.values()] });
    } catch (err) {
      out.push({ info, err });
    }
  }
  return out;
}

// ---------- CineStar ----------

/** The data a cinestar.cz page carries: a flat list whose entries point at each other. */
export function pageData(html) {
  const raw = /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!raw) throw new Error('No data in the page');
  const flat = JSON.parse(raw);
  const done = new Map(); // read each entry once: many are shared
  const at = (i) => {
    if (!Number.isInteger(i) || i < 0) return null;
    if (done.has(i)) return done.get(i);
    done.set(i, null); // entries that lead back to themselves end here
    const v = flat[i];
    let out = v;
    if (Array.isArray(v)) {
      if (typeof v[0] !== 'string') out = v.map(at);
      else out = /Ref$|Reactive$/.test(v[0]) ? at(v[1]) : null;
    } else if (v && typeof v === 'object') out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, at(x)]));
    done.set(i, out);
    return out;
  };
  return Object.values(at(0)?.data || {}).filter((x) => x && typeof x === 'object');
}
const part = (data, key) => data.find((x) => x[key])?.[key] || null;

const CS_FORMATS = [[/^3D/, '3d'], [/atmos/i, 'atmos'], [/^(TDL|THEATRE DELUXE)/i, 'deluxe'], [/^GOLD CLASS/i, 'gold'], [/^BOUTIQUE/i, 'boutique'], [/^MINI KINO/i, 'mini'], [/^Infinity/i, 'infinity'], [/^HIT$/i, 'hit'], [/^(Koncert|Opera|Alternativní)/i, 'event']];

/** Language ('' if not stated) and formats of a CineStar showing, from the names of its tags. */
export function csVersion(tags) {
  const has = (re) => tags.some((t) => re.test(t));
  const lang = has(/^UA( znění)?$/i) ? 'ua' : has(/^Dabing/i) ? 'dub' : has(/titulky/i) ? 'sub' : has(/^(orig|originální|CZ$|SK$)/i) ? 'orig' : '';
  return [lang, CS_FORMATS.filter(([re]) => has(re)).map(([, f]) => f).join(' ')];
}

const SEATS = [[/^MINI KINO VIP/i, 'minivip'], [/^MINI KINO/i, 'mini'], [/^THEATRE DELUXE/i, 'deluxe'], [/^GOLD CLASS/i, 'gold'], [/^BOUTIQUE/i, 'boutique'], [/^VIP/i, 'vip'], [/^STANDARD/i, 'std']];

/**
 * A cinema's price list: { basic, club: { adult, reduced: { std: [in the app, elsewhere], vip… } }, hit, d3, event }
 * in CZK. Null when the page doesn't look as expected.
 */
export function priceList(html) {
  const text = (s) => clean(s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&'));
  const out = { basic: {}, club: {} };
  let who = '';
  let card = '';
  const body = html.replace(/<(script|style|svg)[^>]*>[\s\S]*?<\/\1>/g, '');
  for (const [, tag, inner] of body.matchAll(/<(h[1-6]|tr)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    if (tag !== 'tr') {
      const t = text(inner);
      if (/základní ceník/i.test(t)) card = 'basic';
      else if (/ceník.*členy/i.test(t)) card = 'club';
      who = /^dospělý/i.test(t) ? 'adult' : /^dítě/i.test(t) ? 'reduced' : /HIT/.test(t) ? 'hit' : /3D/.test(t) ? 'd3' : /^vstup na akce/i.test(t) ? 'event' : '';
      continue;
    }
    if (!card || !who) continue;
    const cells = [...inner.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map((m) => text(m[1]));
    const sums = cells.slice(1).map((c) => Number(/(\d[\d ]*)\s*Kč/.exec(c)?.[1]?.replace(/ /g, ''))).filter(Boolean);
    if (!sums.length) continue;
    if (who === 'adult' || who === 'reduced') {
      const seat = SEATS.find(([re]) => re.test(cells[0]))?.[1];
      if (seat) ((out[card][who] ||= {})[seat] ||= sums.length > 1 ? sums.slice(0, 2) : [sums[0], sums[0]]);
    } else if (/dospělý/i.test(cells[0])) out[who] ??= sums[0];
  }
  return out.basic.adult?.std ? out : null;
}

async function cineStar(only, pause) {
  const load = async (path) => { const html = await get(`${CS}/${path}`); await sleep(pause); return html; };
  const sites = part(pageData(await load('cz/hradec/filmy')), 'cinemas') || [];
  const out = [];
  for (const c of sites) {
    const site = c.nodeUri.split('/').pop();
    const id = `cs-${site}`;
    if (only && !only.includes(id)) continue;
    const city = clean(c.title);
    const info = { id, chain: 'CineStar', name: [city, clean(c.location)].filter(Boolean).join(' '), city, lat: null, lon: null, buy: `https://websale.cinestar.cz/?eventid={id}&site=${encodeURIComponent(site)}` };
    try {
      // The film list has every version (dubbed, 3D…); a film's main page has the showings of all of them.
      const groups = new Map();
      for (const m of part(pageData(await load(`cz/${site}/filmy`)), 'moviesInCinemasAvailabilityEntries') || []) {
        const gid = Number(m.MovieGroupId) > 0 ? m.MovieGroupId : m.MovieId;
        const slug = m.movieGroup?.[0]?.slug || (gid === m.MovieId ? m.movie?.[0]?.slug : null);
        if (slug && !groups.has(gid)) groups.set(gid, slug);
      }
      if (!groups.size) throw new Error('No films in the list');
      const films = [];
      for (const [gid, slug] of groups) {
        const url = `${CS}/cz/${site}/filmy/movie/${gid}-${slug}`;
        const data = await load(url.slice(CS.length + 1)).then(pageData).catch(() => null);
        const entry = data && part(data, 'entry');
        const events = data && part(data, 'scheduledEventsEntries');
        if (!entry || !events?.length) continue;
        films.push({
          t: [...new Set([clean(entry.TitleArray), clean(entry.Title2Array)].filter(Boolean))],
          d: (entry.Premiere || '').slice(0, 10), len: Number(entry.movie?.[0]?.Duration) || null, url,
          s: events.map((e) => [e.Start.slice(0, 16), String(e.EventId), ...csVersion((e.Properties || []).map((p) => clean(p?.Name)))]),
        });
      }
      const prices = await load(`cz/${site}/cenik`).then(priceList).catch(() => null);
      out.push({ info, prices, films });
    } catch (err) {
      out.push({ info, err });
    }
  }
  return out;
}

// ---------- Output ----------

async function main() {
  const [dir, ...rest] = process.argv.slice(2);
  const opt = (name) => { const i = rest.indexOf(name); return i < 0 ? null : rest[i + 1]; };
  const only = opt('--only')?.split(',');
  const previous = opt('--previous');
  await mkdir(join(dir, 'c'), { recursive: true });
  const old = async (file) => { try { return JSON.parse(await readFile(join(previous || '', file), 'utf8')); } catch { return null; } };
  const before = (await old('index.json'))?.cinemas || [];

  const cinemas = [];
  const results = await Promise.all([['Cinema City', cinemaCity], ['CineStar', cineStar]].map(async ([chain, read]) => {
    try { return await read(only, 250); } catch (err) {
      console.error(`${chain}: ${err.message}`);
      return before.filter((c) => c.chain === chain).map((info) => ({ info, err }));
    }
  }));
  let fresh = 0;
  for (const { info, films, prices, err } of results.flat()) {
    const file = join('c', `${info.id}.json`);
    let doc;
    if (err) {
      console.error(`${info.id} ${info.name}: ${err.message}`);
      doc = await old(file);
      if (!doc) continue;
    } else {
      for (const f of films) f.s.sort((a, b) => a[0].localeCompare(b[0]));
      doc = { updatedAt: new Date().toISOString(), prices: prices || (await old(file))?.prices || null, films: films.filter((f) => f.s.length).map((f) => ({ ...f, k: [...new Set(f.t.map(bareTitle))] })) };
      fresh++;
      console.log(`${info.id} ${info.name}: ${doc.films.length} films, ${doc.films.reduce((n, f) => n + f.s.length, 0)} showings${prices ? `, adult ${prices.basic.adult.std.join('/')} CZK` : ''}`);
    }
    await writeFile(join(dir, file), JSON.stringify(doc));
    cinemas.push({ ...info, prices: Boolean(doc.prices) });
  }
  if (!fresh) throw new Error('No cinema could be read');
  await writeFile(join(dir, 'index.json'), JSON.stringify({ updatedAt: new Date().toISOString(), cinemas }));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
