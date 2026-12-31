// Rating, watchlist, episodes, diary.
import assert from 'node:assert/strict';
import { seed, go, inApp, text } from './helpers.mjs';

const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

export const tests = {
  async 'search shows its results once, and later details without redrawing them'({ page, context }) {
    const asked = [];
    const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
    await context.route('https://api.themoviedb.org/**', async (route) => {
      const url = new URL(route.request().url());
      if (!url.pathname.endsWith('/search/movie')) return json(route, { results: [], imdb_id: null });
      asked.push(url.searchParams.get('query'));
      await wait(100);
      return json(route, { results: [1, 2, 3].map((id) => ({ id, title: `Dune ${id}`, release_date: '2020-01-01', vote_average: 7, vote_count: 9, poster_path: `/${id}.svg` })) });
    });
    await context.route('https://image.tmdb.org/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"/>' }));
    await context.route('https://raw.githubusercontent.com/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/m/')) return json(route, [[900, 'Dune Forgotten', 1970, 80]]);
      await wait(900); // scores come late
      return json(route, url.includes('/x/') ? { 1: [8.1, 10], 2: [8.2, 10], 3: [8.3, 10] } : {});
    });
    await page.evaluate(() => localStorage.setItem('tmdbKey', 'test'));
    await go(page, '#/search', 500);
    await page.type('#q', 'dune', { delay: 40 });
    await page.waitForSelector('#results .result:not(.skeleton)');
    const titles = () => page.$$eval('#results .result-title', (t) => t.map((x) => x.textContent.trim().split(' ')[1]));
    assert.deepEqual(await titles(), ['1', '2', '3', 'Forgotten'], 'all there at once');
    await page.evaluate(() => { document.querySelectorAll('#results img').forEach((i) => { i.kept = true; }); });
    await page.press('#q', 'Enter');
    await page.waitForFunction(() => /8\.3/.test(document.querySelector('#results').textContent));
    assert.ok(await page.$$eval('#results img', (l) => l.length === 3 && l.every((i) => i.kept)), 'the pictures are the same ones');
    assert.equal(await page.locator('#results .result:not(.still)').count(), 0, 'nothing comes in again');
    assert.deepEqual(asked, ['dune'], 'Enter doesn\'t search for the same again');
    // The next search: the old results stay until the new ones are here
    await page.press('#q', 'End');
    await page.keyboard.type(' 2');
    await page.waitForFunction(() => document.querySelector('#results.waiting'));
    assert.equal(await page.locator('#results .result').count(), 4);
    assert.equal(await page.locator('#results .skeleton').count(), 0);
    await page.waitForFunction(() => !document.querySelector('#results.waiting'));
    assert.deepEqual(asked, ['dune', 'dune 2']);
  },

  async 'a finished show fills its progress bars to the end'({ page }) {
    const ids = await seed(page);
    await inApp(page, async ({ db }, id) => { const s = await db.get('shows', id); s.seasons.forEach((x) => x.episodes.forEach((e) => { e.watched = true; })); await db.put('shows', s); }, ids.show);
    await go(page, `#/show/${ids.show}`, 1900);
    const gaps = await page.$$eval('#ep-progress, .season-bar', (bars) => bars.map((b) => {
      const fill = b.querySelector('i');
      return Math.round(b.clientWidth - fill.getBoundingClientRect().width) + parseFloat(getComputedStyle(fill).borderRightWidth);
    }));
    assert.deepEqual(gaps, [0, 0, 0]);
  },
  async 'last watched goes by day, time and when it was logged'({ page }) {
    await inApp(page, async ({ db, media }) => {
      let n = 0;
      const movie = async (title, addedAt, ...watches) => {
        const m = media.newMovie({ title, year: 2000 });
        Object.assign(m, { watched: true, addedAt });
        await db.put('movies', m);
        for (const [date, time, logged] of watches) await db.putRaw('diary', { id: `d${n++}`, mediaType: 'movie', mediaId: m.id, date, time, rating: null, addedAt: logged });
      };
      await movie('Alpha', '2026-01-01', ['2026-12-20', '18:00', '2026-12-20T18:00Z']);
      await movie('Bravo', '2026-01-01', ['2026-12-20', '21:30', '2026-12-20T21:30Z'], ['2025-01-01', '23:00', '2025-01-01T23:00Z']);
      await movie('Charlie', '2026-01-01', ['2026-12-20', '', '2026-12-21T09:00Z']);
      await movie('Delta', '2026-01-01', ['2026-12-20', '', '2026-12-21T10:00Z']);
      await movie('Echo', '2026-01-01', ['2026-12-29', '', '2026-12-29T10:00Z']);
      await movie('Foxtrot', '2026-02-01'); // no watch date: last added first
      await movie('Golf', '2026-03-01');
      const show = async (title, time) => {
        const s = media.newShow({ title, year: 2020, seasons: media.seasonsFromCounts([3]) });
        Object.assign(s.seasons[0].episodes[0], { watched: true, watchedAt: '2026-12-28', watchedTime: time });
        await db.put('shows', s);
      };
      await show('Show A', '19:00');
      await show('Show B', '22:00');
      localStorage.setItem('library-state', JSON.stringify({ sort: 'watched' }));
    });
    await go(page, '#/diary', 300);
    await go(page, '#/library', 700);
    const tiles = () => page.$$eval('#lib-grid .tile', (t) => t.map((x) => x.querySelector('.tile-title').textContent));
    assert.deepEqual(await tiles(), ['Echo', 'Bravo', 'Alpha', 'Delta', 'Charlie', 'Golf', 'Foxtrot']);
    assert.match(await text(page, '#lib-grid .tile:nth-child(2) .tile-hint'), / · 21:30$/);
    assert.deepEqual(await page.$$eval('.cw-show', (s) => s.map((x) => x.textContent)), ['Show B', 'Show A']);
    await page.click('#lib-dir');
    assert.deepEqual(await tiles(), ['Charlie', 'Delta', 'Alpha', 'Bravo', 'Echo', 'Foxtrot', 'Golf']);
    await page.click('#lib-dir');
    await page.click('#lib-type [data-type="show"]');
    assert.deepEqual(await tiles(), ['Show B', 'Show A']);
  },

  async 'rating a watchlist movie marks it watched and takes it off the watchlist'({ page }) {
    const ids = await seed(page);
    await go(page, `#/movie/${ids.watchlist}`, 900);
    assert.match(await text(page, '#hero-ring'), /Rate/);
    await page.click('#hero-ring');
    await page.waitForTimeout(300);
    await page.fill('.sheet .rating-number', '8.4');
    await page.press('.sheet .rating-number', 'Enter');
    await page.waitForTimeout(400);
    assert.match(await text(page, '#hero-ring'), /8\.4/, 'the ring shows the new score');
    await page.click('.sheet [data-done]');
    const m = await inApp(page, ({ db }, id) => db.get('movies', id), ids.watchlist);
    assert.equal(m.rating, 8.4);
    assert.equal(m.watched, true);
    assert.equal(m.watchlist, false);
  },

  async 'favourite and watchlist toggles save'({ page }) {
    const ids = await seed(page);
    await go(page, `#/movie/${ids.movie}`, 900);
    await page.click('[data-toggle="favorite"]');
    await page.waitForTimeout(300);
    const m = await inApp(page, ({ db }, id) => db.get('movies', id), ids.movie);
    assert.equal(m.favorite, false, 'Interstellar starts as a favourite and was toggled off');
  },

  async 'ticking an episode asks for a rating, then saves and shows it'({ page }) {
    const ids = await seed(page);
    await go(page, `#/show/${ids.show}`, 1000);
    await page.evaluate(() => document.querySelectorAll('details.season').forEach((d) => { d.open = true; }));
    const row = '.episode[data-s="2"][data-e="12"]';
    const stored = () => inApp(page, async ({ db }, id) => (await db.get('shows', id)).seasons[1].episodes[11], ids.show);
    await page.click(`${row} [data-check]`);
    await page.waitForTimeout(400);
    assert.equal(await page.$eval('#el-save', (b) => b.disabled), true, 'can\'t save before rating');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    assert.equal((await stored()).watched, false, 'closing the window logs nothing');

    await page.click(`${row} [data-check]`);
    await page.waitForTimeout(400);
    await page.fill('.sheet .rating-number', '7.5');
    await page.press('.sheet .rating-number', 'Enter');
    await page.fill('#el-note', 'Good one');
    await page.click('#el-save');
    await page.waitForTimeout(500);
    const ep = await stored();
    assert.deepEqual([ep.watched, ep.rating, ep.note, ep.watchedAt], [true, 7.5, 'Good one', await inApp(page, ({ utils }) => utils.todayISO())]);
    assert.match(await text(page, `${row} .score`), /7\.5/);
  },

  async 'a rating given while the show updates in the background is kept'({ page }) {
    const ids = await seed(page);
    await go(page, `#/show/${ids.show}`, 1000);
    await page.evaluate(() => document.querySelectorAll('details.season').forEach((d) => { d.open = true; }));
    // Stand in for the refresh: the page's own show object gets fresh details while the sheet is open
    await page.evaluate(async () => {
      const db = await import('/js/db.js');
      window.addEventListener('db-saved', (e) => { if (e.detail.store === 'shows') window.__show = e.detail.record; });
      window.__merge = (await import('/js/media.js')).mergeEpisodes;
      await db.getAll('shows');
    });
    const row = '.episode[data-s="2"][data-e="13"]';
    await page.click('.episode[data-s="2"][data-e="1"] .ep-title');
    await page.waitForTimeout(300);
    await page.fill('.sheet .rating-number', '6');
    await page.press('.sheet .rating-number', 'Enter');
    await page.waitForTimeout(300);
    assert.match(await text(page, '.episode[data-s="2"][data-e="1"] .score'), /6\.0/, 'shown right away, with the sheet still open');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.click(`${row} .ep-title`);
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__merge(window.__show, window.__show.seasons.map((s) => ({ number: s.number, episodes: s.episodes.map((e) => ({ number: e.number, title: `New ${e.number}`, airdate: e.airdate })) }))));
    await page.fill('.sheet .rating-number', '9.2');
    await page.press('.sheet .rating-number', 'Enter');
    await page.click('.ep-save');
    await page.waitForTimeout(500);
    const ep = await inApp(page, async ({ db }, id) => (await db.get('shows', id)).seasons[1].episodes[12], ids.show);
    assert.deepEqual([ep.rating, ep.watched, ep.title], [9.2, true, 'New 13']);
    assert.match(await text(page, `${row} .score`), /9\.2/);
  },

  async 'Continue watching: rate the episode, then the next one is up'({ page }) {
    const ids = await seed(page);
    await go(page, '#/diary', 300);
    await go(page, '#/library', 1000);
    assert.match(await text(page, '.cw-ep'), /S02E11/);
    await page.click('.cw-check');
    await page.waitForTimeout(400);
    assert.match(await text(page, '.sheet'), /Rate it to save/);
    await page.fill('.sheet .rating-number', '8');
    await page.press('.sheet .rating-number', 'Enter');
    await page.click('#el-save');
    await page.waitForTimeout(900);
    assert.match(await text(page, '.cw-ep'), /S02E12/);
    const ep = await inApp(page, async ({ db }, id) => (await db.get('shows', id)).seasons[1].episodes[10], ids.show);
    assert.deepEqual([ep.rating, ep.watched], [8, true]);
  },

  async 'diary shows single episodes, folds a binge and edits an entry'({ page }) {
    const ids = await seed(page);
    await go(page, '#/diary', 900);
    const fold = await text(page, '.diary-fold');
    assert.match(fold, /Breaking Bad 6 episodes ?S02E01–S02E06/);
    const single = await page.$$eval('.diary-row[data-entry^="ep:"]', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
    assert.equal(single.length, 11, 'the other 11 watched episodes have a row each');
    await page.fill('#d-q', 's01e03');
    await page.waitForTimeout(500);
    await page.click('.diary-row[data-entry^="ep:"]');
    await page.waitForTimeout(400);
    await page.fill('.sheet .rating-number', '4.5');
    await page.press('.sheet .rating-number', 'Enter');
    await page.click('#el-save');
    await page.waitForTimeout(700);
    const ep = await inApp(page, async ({ db }, id) => (await db.get('shows', id)).seasons[0].episodes[2], ids.show);
    assert.equal(ep.rating, 4.5);
  },

  async 'diary lists the logged movies'({ page }) {
    await seed(page);
    await go(page, '#/diary', 900);
    const body = await text(page, '#view');
    for (const t of ['Interstellar', 'Parasite', 'Arrival']) assert.ok(body.includes(t), `diary is missing ${t}`);
  },

  async 'diary search finds titles and notes'({ page }) {
    await seed(page);
    await go(page, '#/diary', 900);
    await page.fill('#d-q', 'parasite');
    await page.waitForTimeout(500);
    const body = await text(page, '#d-list');
    assert.ok(body.includes('Parasite') && !body.includes('Interstellar'), body.slice(0, 120));
    await page.fill('#d-q', 'nothing like this');
    await page.waitForTimeout(500);
    assert.match(await text(page, '#d-list'), /No matches/);
  },

  async 'search: "In your library" folds and stays folded'({ page }) {
    await seed(page);
    await go(page, '#/search', 700);
    await page.fill('#q', 'inter');
    await page.waitForTimeout(1000);
    await page.click('.lib-hits-sum');
    await page.fill('#q', 'matr');
    await page.waitForTimeout(1000);
    assert.equal(await page.$eval('.lib-hits-box', (e) => e.open), false);
  },
};
