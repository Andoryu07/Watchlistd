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
};
