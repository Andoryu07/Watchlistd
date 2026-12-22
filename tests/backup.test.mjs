// Backup export and import (Settings → Backup).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { seed, go, openSettings, inApp } from './helpers.mjs';

export const tests = {
  async 'export, wipe and import restore everything'({ page }) {
    await seed(page);
    await openSettings(page);
    await go(page, '#/settings', 900);
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
    const file = await download.path();
    const data = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(data.movies.length, 8);
    assert.equal(data.shows.length, 1);
    assert.equal(data.diary.length, 7);

    await page.click('#wipe');
    await page.click('.sheet [data-act=ok]');
    await page.waitForTimeout(600);
    const empty = await inApp(page, async ({ db }) => (await db.getAll('movies')).length);
    assert.equal(empty, 0);

    await page.setInputFiles('#import-file', file);
    await page.click('.sheet [data-mode=replace]');
    await page.waitForTimeout(900);
    const counts = await inApp(page, async ({ db }) => [(await db.getAll('movies')).length, (await db.getAll('shows')).length, (await db.getAll('diary')).length]);
    assert.deepEqual(counts, [8, 1, 7]);
  },
};
