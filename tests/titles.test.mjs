// Title pages: header layout, backdrop, seasons lined up with IMDb, and
// movies that are only on IMDb.
import assert from 'node:assert/strict';
import { seed, go, inApp, text } from './helpers.mjs';
import { bucketOf, pad3 } from '../js/imdbindex.js';

const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

/** Serve IMDb data files: { 'e/534.json': {...} }; everything else is a 404. */
const imdbFiles = (context, files) => context.route('https://raw.githubusercontent.com/**', (route) => {
  const path = new URL(route.request().url()).pathname.split('/imdb-ratings/')[1];
  return files[path] ? json(route, files[path]) : route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
});

// A 12 + 13 episode anime, filed as one season of 25 by its database
const RATINGS = {
  'e/534.json': { 12343534: { 1: Array.from({ length: 12 }, (_, i) => [i + 1, 8.1, 900, 1000 + i]), 2: Array.from({ length: 13 }, (_, i) => [i + 1, 9.2, 900, 2000 + i]), _: { 1: 12, 2: 13 } } },
};
const addAnime = (page) => inApp(page, async ({ db, media, utils }) => {
  const date = (i) => new Date(Date.UTC(2024, 0, 6 + i * 7 + (i >= 12 ? 200 : 0))).toISOString().slice(0, 10);
  const show = media.newShow({
    title: 'Lumped Anime', year: 2024, status: 'Ended', sourceId: 'tmdb:1', imdbId: 'tt12343534', imdbCheckedAt: new Date().toISOString(), detailsFetchedAt: new Date().toISOString(), cast: [],
    seasons: [{ number: 1, episodes: Array.from({ length: 25 }, (_, i) => ({ number: i + 1, title: `Part ${i + 1}`, airdate: date(i) })) }],
  });
  show.watched = true;
  show.epsVersion = 2; // no refresh on its own: the test does it
  for (const e of show.seasons[0].episodes.slice(0, 14)) { e.watched = true; e.rating = 8; }
  show.notify = { mode: 'picked', picked: ['1x20'], muted: [], since: new Date().toISOString() };
  await db.put('shows', show);
  await db.putRaw('diary', { id: utils.uid(), mediaType: 'show', mediaId: show.id, date: '2024-04-01', rating: 8, rewatch: false, note: '', season: 1, addedAt: new Date().toISOString() });
  return show.id;
});

export const tests = {
  async 'seasons follow IMDb, and what you tracked moves along'({ page, context }) {
    await imdbFiles(context, RATINGS);
    const id = await addAnime(page);
    const look = (own) => inApp(page, async ({ db, media }, [id, own]) => {
      const show = await db.get('shows', id);
      await media.setSeasonSplit(show, own);
      const s = await db.get('shows', id);
      return {
        sizes: s.seasons.map((x) => x.episodes.length), seen: s.seasons.map((x) => x.episodes.filter((e) => e.watched).length),
        picked: s.notify.picked, first2: s.seasons.at(-1).episodes[0], rated: s.seasons.flatMap((x) => x.episodes).filter((e) => e.imdb).length,
      };
    }, [id, own]);
    const imdb = await look(false);
    assert.deepEqual(imdb.sizes, [12, 13]);
    assert.deepEqual(imdb.seen, [12, 2], 'watched episodes keep their mark');
    assert.deepEqual(imdb.picked, ['2x8'], 'a picked notification follows its episode');
    assert.equal(imdb.first2.title, 'Part 13');
    assert.equal(imdb.first2.imdb, 9.2);
    assert.equal(imdb.first2.imdbId, 'tt0002000');
    const own = await look(true);
    assert.deepEqual([own.sizes, own.seen, own.picked, own.rated], [[25], [14], ['1x20'], 25], 'back to the database\'s split, ratings still found by running order');
  },

  async 'updating a split show keeps everything, also when IMDb can\'t be reached'({ page, context }) {
    await imdbFiles(context, RATINGS);
    const id = await addAnime(page);
    const r = await inApp(page, async ({ db, media }, id) => {
      const { alignSeasons } = await import('/js/seasons.js');
      const show = await db.get('shows', id);
      await media.setSeasonSplit(show, false);
      const fresh = (n) => [{ number: 1, episodes: Array.from({ length: n }, (_, i) => ({ number: i + 1, title: `Part ${i + 1}`, airdate: '2024-01-01' })) }];
      const shape = () => [show.seasons.map((s) => s.episodes.length), show.seasons.map((s) => s.episodes.filter((e) => e.watched).length)];
      const offlineAdded = media.mergeEpisodes(show, fresh(26), { aligned: false });
      const offline = shape();
      const data = (await (await fetch('https://raw.githubusercontent.com/Andoryu07/Watchlistd/imdb-ratings/e/534.json')).json())[12343534];
      const added = media.mergeEpisodes(show, alignSeasons(fresh(26), data), { aligned: true });
      return { offlineAdded, offline, added, online: shape() };
    }, id);
    assert.deepEqual(r, { offlineAdded: 1, offline: [[12, 14], [12, 2]], added: 0, online: [[12, 14], [12, 2]] });
  },

  async 'episode sheet links to the episode on IMDb'({ page, context }) {
    await imdbFiles(context, RATINGS);
    const id = await addAnime(page);
    await inApp(page, async ({ db, media }, id) => media.setSeasonSplit(await db.get('shows', id), false), id);
    await go(page, `#/show/${id}`, 1000);
    await page.evaluate(() => document.querySelectorAll('details.season').forEach((d) => { d.open = true; }));
    await page.click('.episode[data-s="2"][data-e="3"] .ep-title');
    await page.waitForTimeout(400);
    assert.equal(await page.getAttribute('.ep-imdb-link', 'href'), 'https://www.imdb.com/title/tt0002002/');
  },

  async 'long titles take two lines and long director lists are cut short'({ page }) {
    const id = await inApp(page, async ({ db, media }) => {
      const m = media.newMovie({ title: 'The Angry Birds Movie', year: 2016, runtime: 97, directors: Array.from({ length: 12 }, (_, i) => `Director Number${i}`) });
      await db.put('movies', m);
      return m.id;
    });
    await page.setViewportSize({ width: 384, height: 860 });
    await go(page, `#/movie/${id}`, 1000);
    const lines = await page.$eval('.hero-title', (el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    assert.ok(lines <= 2, `${lines} lines`);
    // One long word shrinks instead of being cut in two
    const word = await inApp(page, async ({ db, media }) => { const m = media.newMovie({ title: 'Interstellar', year: 2014 }); m.rating = 9; await db.put('movies', m); return m.id; });
    await go(page, `#/movie/${word}`, 900);
    assert.equal(await page.$eval('.hero-title', (el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))), 1);
    await go(page, `#/movie/${id}`, 900);
    assert.match(await text(page, '.hero-meta'), /Number0, Director Number1 \+10$/);
    assert.match(await text(page, '#view'), /Director Number11/, 'the full list is under Details');
  },

  async 'nothing in the header pushes the title off the top'({ page }) {
    const ids = await inApp(page, async ({ db, media }) => {
      const long = (w, n) => Array.from({ length: n }, (_, i) => `${w} ${i}`).join(', ');
      const show = media.newShow({ title: 'The Dangers in My Heart', originalTitle: long('Original', 30), tagline: long('Tag', 60), year: 2023, status: 'Returning Series', network: long('Asahi Broadcasting', 30), seasons: media.seasonsFromCounts([12, 13]) });
      const movie = media.newMovie({ title: long('Very Long Title', 12), originalTitle: long('Original', 30), tagline: long('Tag', 60), year: 2020, runtime: 90, directors: Array.from({ length: 3 }, () => 'A Director With Quite A Long Name Indeed') });
      await db.put('shows', show);
      await db.put('movies', movie);
      return { show: show.id, movie: movie.id };
    });
    for (const [w, h] of [[360, 740], [384, 860], [1400, 900]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const [type, id] of Object.entries(ids)) {
        await go(page, `#/${type}/${id}`, 700);
        const m = await page.evaluate(() => {
          const r = (s) => document.querySelector(s).getBoundingClientRect();
          return { title: r('.hero-title').top, bar: r('#topbar').bottom, text: r('.hero-text').height, bottom: r('.hero-main').bottom, screen: innerHeight };
        });
        assert.ok(m.title >= m.bar && m.bottom < m.screen, `${type} at ${w}px: ${JSON.stringify(m)}`);
      }
    }
    await go(page, `#/show/${ids.show}`, 700);
    assert.match(await text(page, '.hero-meta'), /^2023– · Asahi Broadcasting 0, Asahi Broadcasting 1 \+28 · Returning Series · 2 seasons, 25 episodes$/);
  },

  async 'shows say how long they take to watch'({ page }) {
    const r = await page.evaluate(async () => {
      const { showTime } = await import('/js/stats.js');
      const ep = (runtime, o = {}) => ({ number: 1, airdate: '2020-01-01', runtime, rating: null, watched: false, ...o });
      const show = (episodes, runtime = null) => ({ runtime, seasons: [{ number: 1, episodes }] });
      return [
        showTime(show([ep(60), ep(30, { watched: true }), ep(45, { airdate: '2999-01-01' })])),
        showTime(show([ep(60), ep(null), ep(30, { rating: 8 })])),
        showTime(show([ep(null), ep(null)], 24)), showTime(show([ep(null)])), showTime(show([])),
      ];
    });
    assert.deepEqual(r, [{ total: 90, left: 60, about: false }, { total: 135, left: 105, about: true }, { total: 48, left: 48, about: true }, null, null]);
    const ids = await seed(page);
    await go(page, `#/show/${ids.show}`, 900);
    assert.match(await text(page, '.hero-meta'), /2 seasons, 20 episodes · about 15h 40m total$/);
    assert.match(await text(page, '#ep-summary'), /Time left ?2h 21m\/16h/);
    assert.match(await text(page, '.facts'), /Watch it all in ?About 15h 40m/);
  },

  async 'a backdrop isn\'t left faded out by the previous page'({ page }) {
    const ids = await inApp(page, async ({ db, media }) => {
      const out = [];
      for (const title of ['One', 'Two']) {
        const m = media.newMovie({ title, backdrop: 'https://image.tmdb.org/t/p/w780/x.jpg', overview: 'Long. '.repeat(400) });
        await db.put('movies', m);
        out.push(m.id);
      }
      return out;
    });
    const fade = () => page.$eval('.hero-backdrop', (el) => Number(getComputedStyle(el).opacity));
    await go(page, `#/movie/${ids[0]}`, 800);
    await page.click('#overview');
    await page.evaluate(() => window.scrollTo(0, 2000));
    await page.waitForTimeout(300);
    assert.equal(await fade(), 0, 'faded away when scrolled down');
    await go(page, `#/movie/${ids[1]}`, 900);
    assert.equal(await fade(), 1);
  },

  async 'movies only on IMDb: search, open and save'({ page, context }) {
    const file = `m/${pad3(bucketOf('zorblax'))}.json`;
    await imdbFiles(context, {
      [file]: [[7654321, 'Zorblax Returns', 1987, 40], [7654322, 'Zorblax', 1985, 90, 'Zorblaks'], [7654323, 'Known Zorblax', 2001, 500]],
      'mi/321.json': { 7654321: ['Zorblax Returns', 1987, 88, 'Horror,Sci-Fi', 'Jane Doe', ''] },
      'r/321.json': { 7654321: [6.7, 40] },
    });
    await context.route('https://api.themoviedb.org/**', (route) => json(route, route.request().url().includes('/search/movie')
      ? { results: [{ id: 5, title: 'Known Zorblax', release_date: '2001-02-03', overview: '', vote_count: 0 }] } : { movie_results: [], tv_results: [], results: [] }));
    await page.evaluate(() => localStorage.setItem('tmdbKey', 'test'));
    await go(page, '#/search', 600);
    await page.fill('#q', 'zorblax');
    await page.waitForTimeout(1300);
    const rows = await page.$$eval('.result-title', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(rows, ['Known Zorblax 2001', 'Zorblax 1985', 'Zorblax Returns 1987'], 'TMDB first, no doubles, best match first');
    await page.click('.result-title >> text=Zorblax Returns');
    await page.waitForTimeout(1200);
    assert.equal(await text(page, '.hero-title'), 'Zorblax Returns');
    assert.match(await text(page, '#view'), /88 min.*Jane Doe/);
    await page.click('[data-toggle="watchlist"]');
    await page.waitForTimeout(400);
    const m = await inApp(page, ({ db }) => db.findBySource('movies', 'imdb:tt7654321'));
    assert.deepEqual([m.watchlist, m.imdbRating?.value, m.genres], [true, 6.7, ['Horror', 'Science Fiction']]);
    // The same title by its pasted link
    await go(page, '#/search', 500);
    await page.fill('#q', 'https://www.imdb.com/title/tt7654321/?ref_=x');
    await page.waitForTimeout(1300);
    assert.equal(await page.$$eval('#results .result', (e) => e.length), 1);
  },

  async 'search box stays in view under the top bar'({ page }) {
    await seed(page);
    await go(page, '#/search', 600);
    await page.evaluate(() => { document.querySelector('#results').innerHTML = '<div style="height:3000px"></div>'; window.scrollTo(0, 900); });
    await page.waitForTimeout(300);
    const pos = () => page.evaluate(() => [document.querySelector('#q').getBoundingClientRect().top, document.getElementById('topbar').getBoundingClientRect().bottom]);
    const [top, bar] = await pos();
    assert.ok(top >= bar, `box at ${top}, bar ends at ${bar}`);
    await page.click('#q');
    await page.keyboard.type('a');
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'typing goes back to the top of the results');
  },
};
