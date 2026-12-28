// The cinema planner: planning, the ring, "see before", showtimes and prices.
import assert from 'node:assert/strict';
import { go, inApp, text, sleep } from './helpers.mjs';
import { ccVersion, csVersion, pageData, priceList } from '../scripts/cinema.mjs';

const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

const PRICES = { basic: { adult: { std: [199, 239], deluxe: [279, 319] }, reduced: { std: [169, 209] } }, club: { adult: { std: [179, 219] } }, hit: 20, d3: 30, event: 50 };

/** TMDB (a series of three, the third not out yet) and two cinemas. */
async function outside(context) {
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
    return json(route, { prices: file.includes('cs-a') ? PRICES : null, films: [{ t: ['Sága: část třetí'], d: inDays(5), len: 120, url: '', s }, { t: ['Saga One'], d: inDays(5), len: 90, url: '', s: [[`${inDays(5)}T10:00`, '99', 'dub', '']] }] });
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
