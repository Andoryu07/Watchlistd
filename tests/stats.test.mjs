// Stats, Wrapped and the share images.
import assert from 'node:assert/strict';
import { seed, go, text, inApp } from './helpers.mjs';

export const tests = {
  async 'stats page shows totals and the new cards'({ page }) {
    const ids = await seed(page);
    // a watch from the year before, for "Genres over the years"
    await inApp(page, ({ db, utils }, id) => db.putRaw('diary', { id: utils.uid(), mediaType: 'movie', mediaId: id, date: '2025-05-01', rating: 9, rewatch: false, note: '', season: null, addedAt: new Date().toISOString() }), ids.movie);
    await page.evaluate(() => sessionStorage.setItem('stats-period', JSON.stringify({ mode: 'all' })));
    await go(page, '#/stats', 1000);
    await page.click('[data-mode="all"]');
    await page.waitForTimeout(700);
    const body = await text(page, '#view');
    for (const t of ['Highest rated movies', 'Your ratings', 'Watch habits', 'Genres over the years']) assert.ok(body.toLowerCase().includes(t.toLowerCase()), `missing ${t}`);
  },

  async 'Wrapped: numbers and every slide'({ page }) {
    await seed(page);
    const w = await page.evaluate(async () => {
      const x = await (await import('/js/wrapped.js')).buildWrapped('2026');
      return { movies: x.movieCount, episodes: x.episodeCount, binge: x.binge?.episodes, top: x.movies[0].item.title, critic: x.personality.name };
    });
    assert.deepEqual(w, { movies: 7, episodes: 17, binge: 6, top: 'Interstellar', critic: 'The Enthusiast' });
    await go(page, '#/wrapped/2026', 900);
    const total = await page.$$eval('.wr-slide', (e) => e.length);
    assert.ok(total >= 8, `${total} slides`);
    for (let i = 1; i < total; i++) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    assert.match(await text(page, '.wr-slide.active'), /That was 2026/);
    await page.click('.wr-close');
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => document.body.classList.contains('story-mode')), false);
  },

  async 'share images render'({ page }) {
    const ids = await seed(page);
    const sizes = await page.evaluate(async (id) => {
      const db = await import('/js/db.js');
      const wr = await import('/js/wrapped.js');
      const a = await (await import('/js/components/wrappedcard.js')).renderWrappedImage(await wr.buildWrapped('2026'));
      const b = await (await import('/js/components/sharecard.js')).renderTitleCard(await db.get('movies', id));
      return [a.width, a.height, b.width, b.height];
    }, ids.movie);
    assert.deepEqual(sizes, [1080, 1920, 1080, 1080]);
  },
};
