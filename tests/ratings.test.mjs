// Keeping scores fresh: the background update, by hand, and through sync.
import assert from 'node:assert/strict';
import { seed, go, inApp, text } from './helpers.mjs';

const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

/** TMDB, TVmaze and IMDb with today's scores; counts the TMDB requests. */
async function databases(context, scores) {
  const asked = [];
  await context.route('https://api.themoviedb.org/**', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').pop());
    asked.push(id);
    json(route, { id, title: `Movie ${id}`, release_date: id === 2 ? new Date().toISOString().slice(0, 10) : '1999-01-01', imdb_id: `tt000000${id}`, vote_average: scores.tmdb, vote_count: 50, genres: [] });
  });
  await context.route('https://api.tvmaze.com/**', (route) => json(route, { id: 7, name: 'Running Show', premiered: '2025-01-01', status: 'Running', rating: { average: scores.tvmaze }, externals: { imdb: 'tt0000007' }, genres: [], _embedded: { episodes: [{ season: 1, number: 1, name: 'One', airdate: '2025-01-01', rating: { average: 7 } }] } }));
  await context.route('https://raw.githubusercontent.com/**', (route) => {
    const path = new URL(route.request().url()).pathname.split('/imdb-ratings/')[1];
    if (path === 'meta.json') return json(route, { updatedAt: scores.published || new Date(Date.now() - 864e5).toISOString(), dataAt: '2026-12-25T00:48:04Z' });
    const [kind, file] = path.split('/');
    const id = Number(file.replace('.json', ''));
    return json(route, kind === 'r' ? { [id]: [scores.imdb, 1000] } : { [id]: { 1: [[1, scores.imdb, 90, 70001]], _: { 1: 1 } } });
  });
  return asked;
}

/** Three titles last updated `days` ago: an old movie, a new one and a running show. */
const addOld = (page, days) => inApp(page, async ({ db, media, utils }, days) => {
  localStorage.setItem('tmdbKey', 'test');
  const at = new Date(Date.now() - days * 864e5).toISOString();
  const old = { detailsFetchedAt: at, imdbCheckedAt: at, cast: [], imdbRating: { value: 5, votes: 1 }, watched: true };
  const add = async (store, record) => (await db.put(store, Object.assign(record, old))).id;
  return {
    settled: await add('movies', media.newMovie({ title: 'Old', year: 1999, releaseDate: '1999-01-01', sourceId: 'tmdb:1', imdbId: 'tt0000001', publicRating: { value: 5, votes: 1, source: 'TMDB' } })),
    fresh: await add('movies', media.newMovie({ title: 'New', year: 2099, releaseDate: utils.todayISO(), sourceId: 'tmdb:2', imdbId: 'tt0000002', publicRating: { value: 5, votes: 1, source: 'TMDB' } })),
    show: await add('shows', media.newShow({ title: 'Running Show', year: 2025, status: 'Running', sourceId: 'tvmaze:7', imdbId: 'tt0000007', epsVersion: 2, publicRating: { value: 5, votes: null, source: 'TVmaze' }, seasons: [{ number: 1, episodes: [{ number: 1, title: 'One', airdate: '2025-01-01' }] }] })),
  };
}, days);
const scoresOf = (page, ids) => inApp(page, async ({ db }, ids) => {
  const out = {};
  for (const [k, id] of Object.entries(ids)) { const x = await db.get(k === 'show' ? 'shows' : 'movies', id); out[k] = [x.imdbRating?.value, x.publicRating?.value]; }
  return out;
}, ids);
const update = (page) => page.evaluate(async () => { await (await import('/js/imdb.js')).syncImdb(); return (await import('/js/media.js')).refreshLibrary({ pause: 0 }); });

export const tests = {
  async 'new and running titles update daily without being opened, settled ones later'({ page, context }) {
    const asked = await databases(context, { tmdb: 8.2, tvmaze: 8.4, imdb: 8.6 });
    const ids = await addOld(page, 2);
    assert.equal(await update(page), 2);
    assert.deepEqual(await scoresOf(page, ids), { settled: [5, 5], fresh: [8.6, 8.2], show: [8.6, 8.4] });
    assert.equal(await update(page), 0, 'nothing is due right after');
    assert.deepEqual(asked, [2]);
  },

  async 'IMDb scores follow each new file, and an open page shows them'({ page, context }) {
    const scores = { tmdb: 7, tvmaze: 7, imdb: 5.6, published: new Date(Date.now() - 5 * 3600e3).toISOString() };
    await databases(context, scores);
    const ids = await addOld(page, 0.25); // checked 6 hours ago, a new file came 5 hours ago
    const sync = () => page.evaluate(async () => (await import('/js/imdb.js')).syncImdb());
    assert.equal(await sync(), 2, 'the new movie and the running show');
    assert.equal(await sync(), 0, 'nothing newer published');
    await go(page, `#/movie/${ids.fresh}`, 1200);
    assert.match(await text(page, '.facts'), /IMDb figures from ?December 25, 2026|IMDb figures from ?25 December 2026/);
    Object.assign(scores, { imdb: 5.9, published: new Date().toISOString() });
    await page.evaluate(async () => {
      const m = await import('/js/imdb.js');
      m.forgetFiles();
      await m.syncImdb();
      window.dispatchEvent(new Event('ratings-updated'));
    });
    await page.waitForTimeout(300);
    assert.match(await text(page, '.score-chips'), /IMDb ?5\.9/);
  },

  async 'after weeks everything updates, and a rating given meanwhile is kept'({ page, context }) {
    await databases(context, { tmdb: 6.1, tvmaze: 6.2, imdb: 6.3 });
    const ids = await addOld(page, 30);
    await page.evaluate(async (id) => {
      const db = await import('/js/db.js');
      const run = (await import('/js/media.js')).refreshLibrary({ pause: 60 });
      await new Promise((r) => setTimeout(r, 40));
      const show = await db.get('shows', id);
      show.seasons[0].episodes[0].rating = 9.5;
      show.rating = 9;
      await db.put('shows', show);
      await run;
      await (await import('/js/imdb.js')).syncImdb();
    }, ids.show);
    assert.deepEqual(await scoresOf(page, ids), { settled: [6.3, 6.1], fresh: [6.3, 6.1], show: [6.3, 6.2] });
    const show = await inApp(page, ({ db }, id) => db.get('shows', id), ids.show);
    assert.deepEqual([show.rating, show.seasons[0].episodes[0].rating, show.seasons[0].episodes[0].imdb], [9, 9.5, 6.3]);
  },

  async 'by hand from the menu, with the files downloaded anew'({ page, context }) {
    const scores = { tmdb: 7, tvmaze: 7, imdb: 7 };
    await databases(context, scores);
    const ids = await addOld(page, 0);
    await go(page, `#/movie/${ids.settled}`, 900);
    for (const now of [7, 7.7]) {
      Object.assign(scores, { tmdb: now, imdb: now });
      await page.click('#more');
      await page.waitForTimeout(300);
      await page.click('.sheet .menu-item >> text=Update details & ratings');
      await page.waitForTimeout(1200);
      assert.deepEqual((await scoresOf(page, ids)).settled, [now, now]);
    }
    assert.match(await text(page, '.facts'), /Ratings checked ?Today/);
  },

  async 'sync passes fresher scores on without counting them as changes'({ page }) {
    const r = await page.evaluate(async () => {
      const { merge } = await import('/js/sync.js');
      const doc = (movie) => ({ stores: { movies: [movie], shows: [], diary: [] }, tombstones: [], lists: [], listsAt: '' });
      const mine = { id: 'a', title: 'Heat', updatedAt: '2026-01-01', detailsFetchedAt: '2026-01-02', publicRating: { value: 7 } };
      const theirs = { ...mine, detailsFetchedAt: '2026-01-09', publicRating: { value: 8 } };
      const look = (m) => [m.merged.stores.movies[0].publicRating.value, m.localOps.movies.puts.length, m.localOps.movies.details, m.remoteBehind, m.detailsBehind];
      return [look(merge(doc(mine), doc(theirs))), look(merge(doc(theirs), doc(mine)))];
    });
    assert.deepEqual(r, [[8, 1, 1, false, false], [8, 0, 0, false, true]]);
  },

  async 'highest rated shows in the diary and stats'({ page }) {
    await seed(page);
    await inApp(page, async ({ db, media }) => {
      const s = media.newShow({ title: 'Episodes Only', year: 2020, seasons: media.seasonsFromCounts([4]) });
      s.seasons[0].episodes.forEach((e, i) => Object.assign(e, { rating: 7 + i, watched: true, watchedAt: '2025-06-01' }));
      s.watched = true;
      await db.put('shows', s);
    });
    await go(page, '#/diary', 900);
    assert.match(await text(page, '#d-aside'), /Highest rated movies ever.*Interstellar.*Highest rated shows ever.*Breaking Bad2008 ?9\.6 ?Episodes Onlyaverage of 4 episodes ?8\.5/);
    await page.click('#d-type [data-type="show"]');
    const tv = await text(page, '#d-aside');
    assert.ok(/Highest rated shows ever/.test(tv) && !/movies ever/.test(tv), tv.slice(0, 200));
    await page.selectOption('#d-year', '2025');
    assert.match(await text(page, '#d-aside'), /Highest rated shows in 2025 ?Episodes Only/);
    assert.ok(!(await text(page, '#d-aside')).includes('Breaking Bad'), 'not watched that year');
    await go(page, '#/stats', 900);
    await page.click('[data-mode="all"]');
    await page.waitForTimeout(500);
    assert.match(await text(page, '#view'), /Highest rated shows ?Breaking Bad/);
  },
};
