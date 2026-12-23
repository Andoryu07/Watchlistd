// Hand-made lists.
import assert from 'node:assert/strict';
import { seed, go, text } from './helpers.mjs';

export const tests = {
  async 'make a list, add from the ⋮ menu and the hold menu, remove again'({ page }) {
    const ids = await seed(page);
    await go(page, '#/lists', 800);
    await page.click('#new-list-card');
    await page.waitForTimeout(400);
    await page.fill('#lb-own-name', 'Christmas movies');
    await page.click('#lb-own-go');
    await page.waitForTimeout(800);
    const listHash = await page.evaluate(() => location.hash);
    assert.match(listHash, /^#\/list\/own-/);

    await go(page, `#/movie/${ids.movie}`, 900);
    await page.click('#more');
    await page.waitForTimeout(300);
    await page.click('[data-act="lists"]');
    await page.waitForTimeout(300);
    await page.click('.atl-item input');
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');

    // a second title, by holding its poster in the library
    await go(page, '#/library', 900);
    await (await page.$$('#lib-grid .tile'))[1].click({ button: 'right' });
    await page.waitForTimeout(400);
    await page.click('.menu-item[data-a="lists"]');
    await page.waitForTimeout(300);
    await page.click('.atl-item input');
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');

    await go(page, listHash, 1000);
    let titles = await page.$$eval('.rec .tile-title', (els) => els.map((e) => e.textContent));
    assert.equal(titles.length, 2, `list: ${titles}`);
    assert.equal(titles[0], 'Interstellar', 'kept in the order added');

    await page.click('.rec >> nth=0', { button: 'right' });
    await page.waitForTimeout(400);
    await page.click('.menu-item[data-a="lists"]');
    await page.waitForTimeout(300);
    await page.click('.atl-item input:checked');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(900);
    titles = await page.$$eval('.rec .tile-title', (els) => els.map((e) => e.textContent));
    assert.equal(titles.length, 1, `after removing: ${titles}`);
    assert.ok((await text(page, '#view')).length);
  },

  async 'add a missing title to a premade list; it survives other list changes'({ page, context }) {
    await context.route('https://api.themoviedb.org/**', (route) => route.fulfill({
      status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ results: [{ id: 5001, title: 'Rogue One: A Star Wars Story', release_date: '2016-12-14', poster_path: null, vote_count: 9, vote_average: 7.8 }] }),
    }));
    await seed(page);
    await page.evaluate(() => {
      localStorage.setItem('tmdbKey', 'test');
      const items = [['A New Hope', '1977-05-25', 11], ['The Force Awakens', '2015-12-15', 140607], ['The Last Jedi', '2017-12-13', 181808]]
        .map(([title, date, id]) => ({ type: 'movie', sourceId: `tmdb:${id}`, title, year: +date.slice(0, 4), date, poster: null }));
      localStorage.setItem('list-cache-v2:star-wars', JSON.stringify({ at: Date.now(), items }));
    });
    await go(page, '#/list/star-wars', 1000);
    await page.click('[data-add-missing]');
    await page.waitForTimeout(300);
    await page.fill('#am-q', 'rogue');
    await page.waitForTimeout(900);
    await page.click('#am-results [data-add="0"]');
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(900);
    let titles = await page.$$eval('.rec .tile-title', (els) => els.map((e) => e.textContent));
    assert.deepEqual(titles, ['A New Hope', 'The Force Awakens', 'Rogue One: A Star Wars Story', 'The Last Jedi'], 'added in release order');

    // making, renaming and deleting other lists keeps it
    await page.evaluate(async () => {
      const l = await import('/js/lists.js');
      const a = l.createManualList('Temp');
      l.renameList(a.key, 'Temp 2');
      l.deleteList(a.key);
    });
    await go(page, '#/lists', 400);
    await go(page, '#/list/star-wars', 1000);
    titles = await page.$$eval('.rec .tile-title', (els) => els.map((e) => e.textContent));
    assert.equal(titles.length, 4);
    // the lists page doesn't show the hidden record as a list
    await go(page, '#/lists', 800);
    assert.ok(!(await text(page, '#view')).includes('__extras'));
  },
};
