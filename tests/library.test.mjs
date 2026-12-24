// Rating, watchlist, episodes, diary.
import assert from 'node:assert/strict';
import { seed, go, inApp, text } from './helpers.mjs';

export const tests = {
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

  async 'ticking an episode marks it watched with today\'s date'({ page }) {
    const ids = await seed(page);
    await go(page, `#/show/${ids.show}`, 1000);
    await page.evaluate(() => document.querySelectorAll('details.season').forEach((d) => { d.open = true; }));
    await page.click('.episode[data-s="2"][data-e="12"] [data-check]');
    await page.waitForTimeout(400);
    const ep = await inApp(page, async ({ db }, id) => (await db.get('shows', id)).seasons[1].episodes[11], ids.show);
    assert.equal(ep.watched, true);
    assert.equal(ep.watchedAt, await inApp(page, ({ utils }) => utils.todayISO()));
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
