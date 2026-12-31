// The app shell: every page opens without errors, navigation, shortcuts.
import assert from 'node:assert/strict';
import { seed, go, text } from './helpers.mjs';

const PAGES = ['#/library', '#/diary', '#/search', '#/watchlist', '#/settings', '#/stats', '#/lists', '#/notifications', '#/achievements', '#/wrapped/2026'];

export const tests = {
  async 'desktop: nothing shows around the search button when it is pressed'({ page }) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await go(page, '#/diary', 700);
    const around = () => page.evaluate(() => {
      const [m, b] = ['.tab-indicator', '.tabbar a.active'].map((s) => document.querySelector(s).getBoundingClientRect());
      return m.left < b.left - 0.5 || m.right > b.right + 0.5 || m.top < b.top - 0.5 || m.bottom > b.bottom + 0.5;
    });
    await page.click('.tabbar .tab-add');
    await page.waitForTimeout(800);
    await page.mouse.down();
    await page.waitForTimeout(300);
    assert.equal(await around(), false);
    await page.mouse.up();
    // The other buttons keep their marker
    await page.click('.tabbar a[data-tab="diary"]');
    await page.waitForTimeout(800);
    const [w, bw] = await page.evaluate(() => ['.tab-indicator', '.tabbar a.active'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().height)));
    assert.equal(w, bw);
  },

  async 'every page opens without errors'({ page }) {
    await seed(page);
    for (const hash of PAGES) {
      await go(page, hash, 700);
      const html = await page.innerHTML('#view');
      assert.ok(html.length > 50, `${hash} rendered nothing`);
    }
  },

  async 'empty app opens without errors'({ page }) {
    for (const hash of PAGES) await go(page, hash, 500);
  },

  async 'library shows the seeded titles and opens one'({ page }) {
    const ids = await seed(page);
    await go(page, '#/library', 900);
    const titles = await page.$$eval('#lib-grid .tile-title', (els) => els.map((e) => e.textContent));
    assert.ok(titles.includes('Interstellar'), `library: ${titles}`);
    assert.ok(!titles.includes('Blade Runner 2049'), 'watchlist-only titles stay out of "All"');
    await page.click(`#lib-grid a[href="#/movie/${ids.movie}"]`);
    await page.waitForTimeout(900);
    assert.equal(await text(page, '.hero-title'), 'Interstellar');
  },

  async 'home screen shortcuts map to pages'({ page }) {
    const r = await page.evaluate(async () => {
      const { shortcutTarget } = await import('/js/native.js');
      return ['watchlistd://open/search', 'watchlistd://open/diary', 'watchlistd://open/evil', 'https://x.y/open/search', 'watchlistd://open/planner/m1abc', 'watchlistd://open/search/x'].map(shortcutTarget);
    });
    assert.deepEqual(r, ['#/search', '#/diary', null, null, '#/planner/m1abc', '#/search']);
  },
};
