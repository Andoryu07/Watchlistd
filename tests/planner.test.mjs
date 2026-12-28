// The cinema planner: planning, the ring, "see before", showtimes and prices.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { bucketOf, pad3 } from '../js/imdbindex.js';
import { go, inApp, text, sleep } from './helpers.mjs';
import { ccVersion, csVersion, pageData, priceList } from '../scripts/cinema.mjs';

const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

const PRICES = { basic: { adult: { std: [199, 239], deluxe: [279, 319] }, reduced: { std: [169, 209] } }, club: { adult: { std: [179, 219] } }, hit: 20, d3: 30, event: 50 };

/** TMDB (a series of three, the third not out yet) and two cinemas. */
async function outside(context, on = () => true) {
  await context.route('https://api.themoviedb.org/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('/collection/')) return json(route, { id: 9, name: 'Saga', parts: [['Saga Three', inDays(10), 3], ['Saga One', '2010-01-01', 1], ['Saga Two', '2015-01-01', 2], ['Saga Four', '', 4]].map(([title, release_date, id]) => ({ id, title, release_date })) });
    const id = Number(url.pathname.split('/').pop());
    const released = { 1: '2010-01-01', 3: inDays(10), 5: inDays(40) }[id] || '';
    return json(route, { id, release_date: released, title: id === 3 ? 'Sága: Část třetí' : `Movie ${id}`, belongs_to_collection: id === 3 ? { id: 9, name: 'Saga' } : null, release_dates: { results: [{ iso_3166_1: 'CZ', release_dates: id === 3 ? [{ type: 3, release_date: `${inDays(5)}T00:00:00.000Z` }] : [] }] } });
  });
  const cinema = (id, chain, name, prices) => ({ id, chain, name, city: name, buy: `https://${chain === 'CineStar' ? 'cs' : 'cc'}.example/{id}`, prices });
  await context.route('https://raw.githubusercontent.com/**/cinema/**', (route) => {
    const file = route.request().url().split('/cinema/')[1];
    if (file === 'index.json') return json(route, { cinemas: [cinema('cc-1', 'Cinema City', 'Flora', false), cinema('cs-a', 'CineStar', 'Anděl', true)] });
    const s = file.includes('cs-a')
      ? [[`${inDays(5)}T18:00`, '11', 'dub', '3d hit'], [`${inDays(5)}T20:30`, '12', 'sub', ''], [`${inDays(-3)}T20:30`, '13', 'sub', '']]
      : [[`${inDays(6)}T19:00`, '21', 'sub', 'imax']];
    return json(route, { prices: file.includes('cs-a') ? PRICES : null, films: !on(file) ? [] : [{ t: ['Sága: část třetí'], d: inDays(5), len: 120, url: '', s }, { t: ['Saga One'], d: inDays(5), len: 90, url: '', s: [[`${inDays(5)}T10:00`, '99', 'dub', '']] }] });
  });
}

/** Three movies and a show; `plan` puts them on the planner. */
const add = (page, { plan = true } = {}) => inApp(page, async ({ db, media }, { plan, d10, d40 }) => {
  localStorage.setItem('tmdbKey', 'test');
  const planner = await import('/js/planner.js');
  const movie = async (title, id, releaseDate, more = {}) => {
    const m = Object.assign(media.newMovie({ title, sourceId: `tmdb:${id}`, releaseDate, year: Number(releaseDate.slice(0, 4)) || null, detailsFetchedAt: new Date().toISOString() }), more);
    await db.put('movies', m);
    return m;
  };
  const saga = await movie('Saga Three', 3, d10);
  const later = await movie('Later', 5, d40);
  const undated = await movie('Someday', 6, '');
  await movie('Saga One', 1, '2010-01-01', { watched: true });
  const show = media.newShow({ title: 'Series', sourceId: 'tmdb:70', year: 2020, status: 'Returning Series', seasons: media.seasonsFromCounts([2, 2]), detailsFetchedAt: new Date().toISOString() });
  show.seasons.forEach((s, i) => s.episodes.forEach((e) => { e.airdate = i ? d40 : '2020-01-01'; e.watched = i === 0 && e.number === 1; }));
  await db.put('shows', show);
  if (plan) {
    for (const m of [undated, later, saga]) { await planner.addPlan(m); await planner.enrich(m); }
    await planner.addPlan(show, { season: 2 });
  }
  return { saga: saga.id, later: later.id, undated: undated.id, show: show.id };
}, { plan, d10: inDays(10), d40: inDays(40) });
const stored = (page, store, id) => inApp(page, ({ db }, [s, i]) => db.get(s, i), [store, id]);

export const tests = {
  async 'cinema sites are read correctly'() {
    assert.deepEqual(ccVersion(['3d', 'dubbed', 'dubbed-lang-cs'], 'IMAX VOLVO'), ['dub', '3d imax']);
    assert.deepEqual(ccVersion(['2d', 'dubbed', 'dubbed-lang-uk']), ['ua', '']);
    assert.deepEqual(csVersion(['3D', 'Titulky', 'TDL', 'HIT']), ['sub', '3d deluxe hit']);
    assert.deepEqual(csVersion(['Standard']), ['', '']);
    const flat = [['Reactive', 1], { data: 2 }, ['ShallowReactive', 3], { a: 4 }, { list: 5, self: 4 }, [6, 6], { name: 7 }, 'x'];
    assert.deepEqual(pageData(`<script type="application/json" id="d">${JSON.stringify(flat)}</script>`), [{ list: [{ name: 'x' }, { name: 'x' }], self: null }]);
    const row = (name, ...sums) => `<tr><td>${name}</td>${sums.map((n) => `<td><div>${n}</div></td>`).join('')}</tr>`;
    const table = (std) => `<h3>Dospělý</h3><table>${row('STANDARD sedačka', `${std} Kč`, `${std + 40}&nbsp;Kč`)}${row('GOLD CLASS sál', 'není')}</table><h3>Speciální představení HIT</h3>${row('Dospělý, dítě', '+ 20 Kč')}`;
    assert.deepEqual(priceList(`<h2>Ceník vstupenek do kina pro členy CineStar Clubu</h2>${table(179)}<h2>Základní ceník</h2>${table(199)}`), { basic: { adult: { std: [199, 239] } }, club: { adult: { std: [179, 219] } }, hit: 20 });
    assert.equal(priceList('<h2>Something else</h2>'), null);
  },

  async 'adding an unreleased movie to the watchlist asks about the planner'({ page, context }) {
    await outside(context);
    const ids = await add(page, { plan: false });
    await go(page, `#/movie/${ids.saga}`, 900);
    await page.click('[data-toggle="watchlist"]');
    await page.click('[data-act="no"]');
    assert.equal((await stored(page, 'movies', ids.saga)).plan, undefined);
    await page.waitForTimeout(400);
    await page.click('[data-toggle="watchlist"]'); // off: no question
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.sheet-backdrop').count(), 0);
    await page.click('[data-toggle="watchlist"]');
    await page.click('[data-act="yes"]');
    await page.waitForTimeout(500);
    const m = await stored(page, 'movies', ids.saga);
    assert.ok(m.plan && m.watchlist);
    assert.match(await text(page, '#plan-strip'), /On your planner/);
    // Out for years: nothing to ask, and nothing to plan
    const old = await inApp(page, async ({ db }) => (await db.findBySource('movies', 'tmdb:1')).id);
    await go(page, `#/movie/${old}`, 900);
    await page.click('[data-toggle="watchlist"]');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.sheet-backdrop').count(), 0);
    assert.equal(await page.locator('#plan-btn').count(), 0);
  },

  async 'the ring goes by date, all the way round'({ page, context }) {
    await outside(context);
    await add(page);
    await go(page, '#/watchlist', 700);
    assert.match(await text(page, '.pl-link'), /Saga Three.*in 5 days.*4$/); // the Czech premiere, not the world one
    await page.click('.pl-link');
    await page.waitForSelector('.wheel-card');
    await page.waitForTimeout(400);
    const seen = [await text(page, '.pl-title')];
    for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowRight'); await sleep(620); seen.push(await text(page, '.pl-title')); }
    assert.deepEqual(seen, ['Saga Three', 'Later', 'Series', 'Someday', 'Saga Three']);
    await page.keyboard.press('ArrowLeft');
    await sleep(620);
    assert.equal(await text(page, '.pl-title'), 'Someday');
    // Drag two cards' width to the right, starting on the card in front
    const box = await page.locator('.wheel-card.front').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + 60];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y, { steps: 5 });
    await page.mouse.move(x + box.width, y, { steps: 5 });
    await sleep(150);
    await page.mouse.up();
    await sleep(700);
    assert.equal(await text(page, '.pl-title'), 'Series');
    assert.match(await page.evaluate(() => location.hash), /planner/, 'dragging opens nothing');
    assert.match(await text(page, '#pl-before'), /1 of 1 left Season 1 ?1\/2 episodes/);
  },

  async 'see before: the series, your changes, and what is seen'({ page, context }) {
    await outside(context);
    const ids = await add(page);
    await go(page, '#/planner', 900);
    const list = () => page.$$eval('#pl-before .am-body b', (b) => b.map((x) => x.textContent));
    assert.deepEqual(await list(), ['Saga One', 'Saga Two']);
    assert.match(await text(page, '#pl-before'), /1 of 2 left/);
    await page.click('[data-drop="tmdb:2"]');
    await page.waitForTimeout(200);
    assert.deepEqual(await list(), ['Saga One']);
    assert.match(await text(page, '#pl-before'), /All seen/);
    await page.click('#pl-before-back');
    await page.waitForTimeout(200);
    assert.deepEqual(await list(), ['Saga One', 'Saga Two']);
    // Seen it: off the ring, into "Seen"
    await inApp(page, async ({ db }, id) => { const m = await db.get('movies', id); m.watched = true; await db.put('movies', m); }, ids.saga);
    await go(page, '#/watchlist', 400);
    await go(page, '#/planner', 700);
    assert.equal(await page.locator('.wheel-card').count(), 3);
    assert.match(await text(page, '.pl-done'), /Seen ?1 ?Saga Three/);
  },

  async 'showtimes at your cinemas, with prices and a link to buy'({ page, context }) {
    await outside(context);
    const ids = await add(page);
    await go(page, '#/planner', 700);
    await page.click('#pl-times'); // no cinemas yet: pick them
    await page.check('[data-id="cs-a"]');
    await page.check('[data-id="cc-1"]');
    await inApp(page, async () => (await import('/js/lists.js')).savePlannerPrefs({ usual: { std: 210, imax: 330 } }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(900);
    assert.match(await text(page, '#pl-status'), /3 showings at 2 cinemas.*18:00\. Tickets from 239 Kč/);
    await page.click('#pl-times');
    await page.waitForSelector('.pl-time');
    assert.deepEqual((await page.$$eval('.pl-time', (b) => b.map((x) => x.textContent.replace(/\s+/g, ' ').trim()))), ['18:00Dubbed3DHITfrom 289 Kč', '20:30Subtitlesfrom 239 Kč']);
    await page.click('.pl-day >> nth=1');
    assert.match(await text(page, '.pl-times'), /19:00SubtitlesIMAX~330 Kč/);
    await page.click('.pl-day >> nth=0');
    await page.click('.pl-time >> nth=0');
    await page.waitForTimeout(700);
    assert.match(await text(page, '#pl-ticket'), /CineStar · Anděl.*18:00.*from 289 Kč/);
    assert.equal(await page.getAttribute('#pl-ticket a', 'href'), 'https://cs.example/11');
    assert.equal((await stored(page, 'movies', ids.saga)).plan.showing.at, `${inDays(5)}T18:00`);
    // Club member buying in the app
    const value = await inApp(page, async (_, p) => { const c = await import('/js/cinema.js'); return [c.priceOf(p, ['hit'], { club: true, inApp: true }).value, c.priceOf(p, [], { reduced: true }).value, c.priceOf(null, ['3d'], {})]; }, PRICES);
    assert.deepEqual(value, [199, 209, null]);
  },

  async 'showtimes that come out later are news, ones already on are not'({ page, context }) {
    const programme = { 'c/cs-a.json': false, 'c/cc-1.json': false };
    await outside(context, (file) => programme[file]);
    const ids = await add(page);
    const look = () => page.evaluate(async () => { const c = await import('/js/cinema.js'); c.forgetProgrammes(); return (await import('/js/cinemawatch.js')).checkShowtimes(); });
    const inbox = () => page.evaluate(async () => (await import('/js/notify.js')).inbox());
    const prefs = (p) => inApp(page, async (_, x) => (await import('/js/lists.js')).savePlannerPrefs(x), p);
    await prefs({ cinemas: [{ id: 'cs-a', chain: 'CineStar', name: 'Anděl' }, { id: 'cc-1', chain: 'Cinema City', name: 'Flora' }] });
    assert.equal(await look(), 0, 'nothing on yet');
    programme['c/cs-a.json'] = programme['c/cc-1.json'] = true;
    assert.equal(await look(), 1);
    const [news] = await inbox();
    assert.equal(news.title, 'Saga Three');
    assert.match(news.text, /^Showtimes are out at CineStar Anděl and 1 more cinema\. First one: .*, 18:00$/);
    assert.equal(await look(), 0, 'only once');
    // Tapping it: the planner with that movie in front
    await inApp(page, async ({ db }) => { const p = await import('/js/planner.js'); const m = (await db.getAll('movies')).find((x) => x.title === 'Later'); await p.updatePlan(m, { showing: { own: true, at: '2020-01-01', formats: [] } }); });
    await go(page, '#/notifications', 700);
    await page.click('.notif[data-key]');
    await page.waitForSelector('.wheel-card');
    await sleep(500);
    assert.equal(await text(page, '.pl-title'), 'Saga Three');
    // Planned again while it's already on: not news. Other cinemas: neither.
    const replan = () => inApp(page, async ({ db }, id) => { const p = await import('/js/planner.js'); const m = await db.get('movies', id); await p.removePlan(m); await (await import('/js/cinemawatch.js')).checkShowtimes(); await p.addPlan(m); }, ids.saga);
    await replan();
    assert.equal(await look(), 0);
    assert.equal((await stored(page, 'movies', ids.saga)).plan.wasOn, true);
    await prefs({ cinemas: [{ id: 'cs-a', chain: 'CineStar', name: 'Anděl' }] });
    assert.equal(await look(), 0);
    assert.equal((await inbox()).length, 1);
  },

  async 'Android: the background check gets what to look for, and its finds land in the inbox'({ page, context, base }) {
    await outside(context, () => false);
    await context.addInitScript(() => {
      window.phone = { watch: null, found: [] };
      window.Capacitor = { isNativePlatform: () => true, addListener: () => {}, nativePromise: async (plugin, method, o) => {
        if (plugin === 'CinemaWatch' && method === 'watch') window.phone.watch = o;
        if (plugin === 'CinemaWatch' && method === 'take') return { found: window.phone.found.splice(0) };
        if (method === 'checkPermissions') return { display: 'denied' };
        return {};
      } };
    });
    await page.goto(`${base}?native#/library`);
    const ids = await add(page);
    await inApp(page, async () => (await import('/js/lists.js')).savePlannerPrefs({ cinemas: [{ id: 'cs-a', chain: 'CineStar', name: 'Anděl' }] }));
    const look = () => page.evaluate(async () => { const n = await (await import('/js/cinemawatch.js')).checkShowtimes(); return { n, watch: window.phone.watch }; });
    const { watch } = await look();
    assert.deepEqual(watch.cinemas, [{ id: 'cs-a', name: 'CineStar Anděl' }]);
    assert.deepEqual(watch.movies.find((m) => m.id === ids.saga), { id: ids.saga, title: 'Saga Three', names: ['saga three', 'saga cast treti'], date: inDays(5) });
    assert.equal(watch.movies.length, 3, 'movies only');
    await page.evaluate((id) => { window.phone.found = [{ id, at: new Date().toISOString(), text: 'Showtimes are out at CineStar Anděl' }]; }, ids.saga);
    const after = await look();
    assert.equal(after.n, 1);
    assert.ok(!after.watch.movies.some((m) => m.id === ids.saga), 'no longer looked for');
    assert.equal(await page.evaluate(async () => (await import('/js/notify.js')).inbox()[0].title), 'Saga Three');
    await inApp(page, async () => (await import('/js/lists.js')).savePlannerPrefs({ alerts: false }));
    assert.deepEqual((await look()).watch, { cinemas: [], movies: [] });
  },

  async 'tickets by month: every month with a movie, also without prices'({ page, context }) {
    await outside(context, () => false);
    const names = await inApp(page, async ({ db, media }) => {
      const { addPlan } = await import('/js/planner.js');
      (await import('/js/lists.js')).savePlannerPrefs({ cinemas: [{ id: 'cc-1', chain: 'Cinema City', name: 'Flora' }] }); // no price known
      const out = [];
      const now = new Date();
      for (let i = -1; i < 8; i++) { // last month to seven months from now, two movies each
        const day = new Date(Date.UTC(now.getFullYear(), now.getMonth() + i, 28)).toISOString().slice(0, 10);
        out.push(new Date(`${day}T12:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));
        for (const n of [1, 2]) { const m = media.newMovie({ title: `M${i} ${n}`, sourceId: null, releaseDate: day, year: Number(day.slice(0, 4)) }); await db.put('movies', m); await addPlan(m); }
      }
      return out;
    });
    await go(page, '#/planner', 900);
    const rows = () => page.$$eval('#pl-total dt', (d) => d.map((x) => `${x.textContent}: ${x.nextElementSibling.textContent}`));
    assert.deepEqual(await rows(), names.map((n) => `${n}: 2 movies`));
    await page.click('#pl-usual');
    await page.fill('[data-usual="std"]', '210');
    await page.press('[data-usual="std"]', 'Tab');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    assert.deepEqual(await rows(), names.map((n) => `${n}: 2 movies · about 420 Kč`));
  },

  async 'only new and upcoming titles can be planned, also ones just on IMDb'({ page, context }) {
    await outside(context);
    await context.route('https://api.themoviedb.org/3/search/movie**', (route) => json(route, { results: [
      { id: 50, title: 'Saga Origins', release_date: '2015-05-05' }, { id: 51, title: 'Saga Abroad', release_date: inDays(-120) },
      { id: 52, title: 'Saga Fresh', release_date: inDays(-20) }, { id: 53, title: 'Saga Later', release_date: '' }] }));
    await context.route('https://api.themoviedb.org/3/movie/51?**', (route) => json(route, { id: 51, title: 'Saga Abroad', release_date: inDays(-120), release_dates: { results: [{ iso_3166_1: 'CZ', release_dates: [{ type: 3, release_date: `${inDays(8)}T00:00:00.000Z` }] }] } }));
    await context.route('https://raw.githubusercontent.com/**/imdb-ratings/**', (route) => {
      const url = route.request().url();
      if (url.includes('/mi/')) return json(route, { 900: ['Saga Untold', null, null, 'Action', 'Someone', ''] });
      return url.includes('/m/') ? json(route, [[900, 'Saga Untold', null, 0], [901, 'Saga Later', new Date().getFullYear() + 2, 0], [902, 'Saga of Old', 1950, 80]]) : json(route, {});
    });
    await inApp(page, () => localStorage.setItem('tmdbKey', 'test'));
    await go(page, '#/planner', 600);
    await page.click('#pl-first');
    await page.fill('#pt-q', 'saga');
    await page.waitForSelector('#pt-results li');
    await page.waitForTimeout(400);
    const list = await page.$$eval('#pt-results li', (l) => l.map((x) => `${x.querySelector('b').textContent}: ${x.lastElementChild.textContent.trim()}`));
    assert.deepEqual(list, ['Saga Abroad: Add', 'Saga Fresh: Add', 'Saga Later: Add', 'Saga Untold: Add', 'Saga Origins: Already out', 'Saga of Old: Already out']);
    await page.click('[data-add="3"]');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
    assert.equal(await text(page, '.pl-title'), 'Saga Untold');
    assert.match(await text(page, '.pl-facts'), /No date announced yet/);
    // Seasons that aired long ago neither
    const seasons = await inApp(page, async ({ media }, soon) => {
      const { plannableSeasons } = await import('/js/planner.js');
      const show = (status, ...dates) => ({ type: 'show', status, seasons: dates.map((d, i) => ({ number: i + 1, episodes: [{ number: 1, airdate: d, watched: false, rating: null }] })) });
      return [show('Ended', '2010-01-01', '2011-01-01'), show('Running', '2010-01-01'), show('Running', '2010-01-01', soon)].map((s) => plannableSeasons(s).map((x) => x.number));
    }, inDays(9));
    assert.deepEqual(seasons, [[], [2], [2]]);
  },

  async 'the IMDb index has movies in the making'() {
    const dir = await mkdtemp(join(tmpdir(), 'imdb-'));
    const year = new Date().getUTCFullYear();
    const row = (id, type, title, y, adult = 0) => ['tt' + id, type, title, title, adult, y, '\\N', '\\N', 'Drama'].join('\t');
    await writeFile(join(dir, 'b.gz'), gzipSync(['tconst', row('0000001', 'movie', 'Zorro Next', '\\N'), row('0000002', 'movie', 'Zorro Soon', year + 1), row('0000003', 'movie', 'Zorro Obscure', 1990), row('0000004', 'movie', 'Zorro Known', 1990), row('0000005', 'short', 'Zorro Short', year + 1), row('0000006', 'movie', 'Zorro Linked', year + 1)].join('\n')));
    await writeFile(join(dir, 'r.gz'), gzipSync('tconst\ntt0000004\t6.1\t50\n'));
    await writeFile(join(dir, 'l.tsv'), 'tt0000006\t1');
    await promisify(execFile)(process.execPath, ['scripts/imdb-movies.mjs', join(dir, 'out'), '--basics', join(dir, 'b.gz'), '--ratings', join(dir, 'r.gz'), '--linked', join(dir, 'l.tsv')], { cwd: new URL('..', import.meta.url) });
    const found = JSON.parse(await readFile(join(dir, 'out', 'm', `${pad3(bucketOf('zorro'))}.json`), 'utf8'));
    assert.deepEqual(found.map((r) => [r[1], r[2], r[3]]), [['Zorro Next', null, 0], ['Zorro Soon', year + 1, 0], ['Zorro Known', 1990, 50]]);
    await rm(dir, { recursive: true });
  },

  async 'plans sync, also for a title added on both devices'({ page }) {
    const plan = await inApp(page, async () => {
      const { merge } = await import('/js/sync.js');
      const rec = (id, at, more) => ({ id, type: 'movie', sourceId: 'tmdb:3', title: 'Saga', rating: null, updatedAt: at, ...more });
      const doc = (r) => ({ stores: { movies: [r], shows: [], diary: [] }, tombstones: [], lists: [], listsAt: '' });
      const out = merge(doc(rec('a', '2026-12-02', {})), doc(rec('b', '2026-12-01', { plan: { since: '2026-12-01' } })));
      return out.merged.stores.movies.map((m) => m.plan);
    });
    assert.deepEqual(plan, [{ since: '2026-12-01' }]);
  },
};
