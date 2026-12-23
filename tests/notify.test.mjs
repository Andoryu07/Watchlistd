// Release notifications: following, episode bells, the inbox and the bell.
import assert from 'node:assert/strict';
import { seed, go, inApp, text } from './helpers.mjs';

async function upcomingTitles(page) {
  return inApp(page, async ({ db, media, utils }) => {
    localStorage.setItem('notif-time', '00:00');
    const add = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
    const fresh = { detailsFetchedAt: new Date().toISOString(), cast: [], imdbId: null };
    const m = media.newMovie({ title: 'Future Film', year: 2027, sourceId: 'tmdb:1', releaseDate: add(9), ...fresh });
    m.watchlist = true;
    await db.put('movies', m);
    const ep = (n, d) => ({ number: n, title: `Episode ${n}`, airdate: d, rating: null, watched: false, watchedAt: null });
    const s = media.newShow({ title: 'Running Show', year: 2022, status: 'Returning Series', sourceId: 'tmdb:2', ...fresh, seasons: [] });
    s.seasons = [{ number: 3, episodes: [ep(1, utils.todayISO()), ep(2, add(3)), ep(3, add(3)), ep(4, add(10))] }];
    s.watched = true;
    await db.put('shows', s);
    return { movie: m.id, show: s.id };
  });
}

export const tests = {
  async 'Notify me on an unreleased movie'({ page }) {
    await seed(page);
    const ids = await upcomingTitles(page);
    await go(page, `#/movie/${ids.movie}`, 900);
    assert.match(await text(page, '#release-strip'), /Notify me/);
    await page.click('#rs-btn');
    await page.waitForTimeout(400);
    const m = await inApp(page, ({ db }, id) => db.get('movies', id), ids.movie);
    assert.ok(m.notify?.since, 'movie is followed');
    assert.match(await text(page, '#release-strip'), /On release day/);
  },

  async 'show: every new episode, mute one, inbox and bell'({ page }) {
    await seed(page);
    const ids = await upcomingTitles(page);
    await go(page, `#/show/${ids.show}`, 900);
    await page.click('#rs-btn');
    await page.waitForTimeout(300);
    await page.click('[data-mode="all"]');
    await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelectorAll('details.season').forEach((d) => { d.open = true; }));
    const bells = await page.$$eval('.ep-bell', (els) => els.map((e) => e.classList.contains('on')));
    assert.deepEqual(bells, [true, true, true], 'the three future episodes have bells, all on');
    await page.click('.episode[data-s="3"][data-e="4"] .ep-bell');
    await page.waitForTimeout(400);
    const s = await inApp(page, ({ db }, id) => db.get('shows', id), ids.show);
    assert.deepEqual(s.notify.muted, ['3x4']);

    // Episode 1 aired today: it lands in the inbox. (Releases from well before
    // you followed are skipped, so the follow is dated yesterday to make this
    // independent of the time of day the test runs.)
    await inApp(page, async ({ db }, id) => {
      const show = await db.get('shows', id);
      show.notify.since = new Date(Date.now() - 864e5).toISOString();
      await db.put('shows', show);
    }, ids.show);
    await page.evaluate(async () => (await import('/js/notify.js')).check({ refresh: false }));
    await go(page, '#/library', 700);
    assert.equal(await text(page, '.bell-badge'), '1');
    await page.click('#bell-btn');
    await page.waitForTimeout(900);
    const inbox = await page.$$eval('.notif[data-key]', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
    assert.equal(inbox.length, 1);
    assert.match(inbox[0], /Season 3 premiere/);
    const coming = await page.$$eval('.notif.upcoming', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
    assert.ok(coming.some((x) => /2 new episodes/.test(x)), `coming up: ${coming}`);
    assert.ok(!coming.some((x) => /S3E4/.test(x)), 'muted episode is not coming up');
    await go(page, '#/library', 600);
    assert.equal(await page.$eval('.bell-badge', (e) => e.hidden), true, 'visiting the page marks it read');
  },

  async 'phone notifications are scheduled in the Android app'({ page, context }) {
    await context.addInitScript(() => {
      window.__calls = [];
      window.Capacitor = {
        isNativePlatform: () => true, getPlatform: () => 'android', addListener: () => ({ remove() {} }),
        nativePromise: (plugin, method, o) => { window.__calls.push([plugin, method, o]); return Promise.resolve(/Permissions/.test(method) ? { display: 'granted' } : {}); },
      };
    });
    await page.reload();
    await page.waitForTimeout(400);
    await seed(page);
    const ids = await upcomingTitles(page);
    await inApp(page, async ({ db }, id) => { const n = await import('/js/notify.js'); await n.follow(await db.get('movies', id)); }, ids.movie);
    await page.waitForTimeout(500);
    const scheduled = await page.evaluate(() => window.__calls.filter((c) => c[1] === 'schedule').flatMap((c) => c[2].notifications.map((x) => [x.title, x.body, x.schedule.isExactNotification])));
    assert.deepEqual(scheduled.at(-1), ['Future Film', 'Out today', false]);
  },

  async 'test notification: inbox on the web, a phone notification in the app'({ page, context }) {
    await go(page, '#/notifications', 800);
    await page.click('#n-test');
    await page.waitForTimeout(500);
    assert.match(await text(page, '.notif[data-key]'), /Test notification/);

    await context.addInitScript(() => {
      window.__calls = [];
      window.Capacitor = {
        isNativePlatform: () => true, getPlatform: () => 'android', addListener: () => ({ remove() {} }),
        nativePromise: (plugin, method, o) => { window.__calls.push([plugin, method, o]); return Promise.resolve(/Permissions/.test(method) ? { display: 'granted' } : {}); },
      };
    });
    await page.reload();
    await go(page, '#/notifications', 900);
    await page.click('#n-test');
    await page.waitForTimeout(500);
    const sent = await page.evaluate(() => window.__calls.filter((c) => c[1] === 'schedule').map((c) => c[2].notifications[0].title));
    assert.deepEqual(sent, ['Watchlistd']);
  },
};
