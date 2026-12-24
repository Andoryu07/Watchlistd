// Updates: version logic, the window and the automatic flow (Android bridge simulated).
import assert from 'node:assert/strict';
import { go, text } from './helpers.mjs';

const RELEASE = {
  tag_name: 'v1.0.40', body: "## What's new\n- Rate episodes\n- Fix titles\n\n## Installing\n- not this",
  assets: [{ name: 'Watchlistd.apk', browser_download_url: 'https://example.test/a.apk', size: 5500000, digest: `sha256:${'a'.repeat(64)}` }],
};

/** Reload the page as the Android app, version 1.0.33. */
async function asApp(page, context, { silent = false, metered = false, allowed = true, auto = false, tag } = {}) {
  await context.route('https://api.github.com/repos/Andoryu07/Watchlistd/releases/latest', (route) => route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ...RELEASE, ...(tag ? { tag_name: tag } : {}) }),
  }));
  await context.addInitScript(([info, auto]) => {
    localStorage.setItem('updates-auto', auto ? '1' : '0');
    window.__calls = [];
    window.Capacitor = {
      isNativePlatform: () => true, getPlatform: () => 'android', addListener: () => ({ remove() {} }),
      nativePromise: (plugin, method, o) => { if (plugin === 'AppUpdate' && method !== 'info') window.__calls.push([method, o]); return Promise.resolve(plugin === 'AppUpdate' && method === 'info' ? { version: '1.0.33', ...info } : {}); },
    };
  }, [{ silent, metered, allowed }, auto]);
  await page.reload();
  await page.waitForTimeout(5000); // the first check waits a few seconds
}
const calls = (page) => page.evaluate(() => window.__calls.map(([m, o]) => (o.whenIdle ? `${m} when idle` : m)));

export const tests = {
  async 'versions and release notes'({ page }) {
    const r = await page.evaluate(async (body) => {
      const u = await import('/js/updates.js');
      return [u.isNewer('v1.0.10', '1.0.9'), u.isNewer('1.0.9', '1.0.10'), u.isNewer('1.1.0', '1.0.99'), u.isNewer('1.0.33', '1.0.33'), u.changesIn(body), u.changesIn('')];
    }, RELEASE.body);
    assert.deepEqual(r, [true, false, true, false, ['Rate episodes', 'Fix titles'], []]);
  },

  async 'a new version is offered in a window'({ page, context }) {
    await asApp(page, context);
    const sheet = await text(page, '.update-sheet');
    assert.match(sheet, /New version available Watchlistd 1\.0\.40 · you have 1\.0\.33 · 5\.5 MB What's new ?Rate episodes ?Fix titles/);
    assert.deepEqual(await calls(page), [], 'nothing happens before you say so');
    await page.click('#up-go');
    await page.waitForTimeout(400);
    assert.deepEqual(await calls(page), ['download', 'install']);
    await page.click('#up-later');
    await page.reload();
    await page.waitForTimeout(5000);
    assert.equal(await page.$('.update-sheet'), null, 'not asked again right after "Later"');
  },

  async 'without Android\'s permission it is asked for first'({ page, context }) {
    await asApp(page, context, { allowed: false });
    await page.click('#up-go');
    await page.waitForTimeout(300);
    assert.deepEqual(await calls(page), ['openSettings']);
  },

  async 'automatic: installs once the app is left, and waits for Wi-Fi'({ page, context }) {
    await asApp(page, context, { auto: true, silent: true });
    assert.deepEqual(await calls(page), ['download', 'install when idle']);
    assert.equal(await page.$('.update-sheet'), null);
  },

  async 'automatic on mobile data does nothing yet'({ page, context }) {
    await asApp(page, context, { auto: true, silent: true, metered: true });
    assert.deepEqual(await calls(page), []);
  },

  async 'up to date: no window, and Settings says so'({ page, context }) {
    await asApp(page, context, { tag: 'v1.0.33' });
    assert.equal(await page.$('.update-sheet'), null);
    await go(page, '#/settings/updates', 800);
    assert.equal(await text(page, '#up-version'), '1.0.33');
    await page.click('#check-update');
    await page.waitForTimeout(400);
    assert.match(await text(page, '#toast'), /newest version/);
  },
};
