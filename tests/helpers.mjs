// Shared test helpers: seed a small library and move around the app.

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Go to a route and wait for it to render. */
export async function go(page, hash, wait = 600) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForTimeout(wait);
}

/** Run code in the page with the app's modules: fn({ db, media, utils }). */
export function inApp(page, fn, arg) {
  return page.evaluate(async ([src, a]) => {
    const mods = {
      db: await import('/js/db.js'),
      media: await import('/js/media.js'),
      utils: await import('/js/utils.js'),
    };
    // eslint-disable-next-line no-new-func
    return new Function('mods', 'arg', `return (${src})(mods, arg);`)(mods, a);
  }, [fn.toString(), arg]);
}

/**
 * A small library: 7 rated movies with diary entries (2026), one on the
 * watchlist, and Breaking Bad with most episodes watched and dated.
 * Resolves { movie, show, watchlist } ids.
 */
export function seed(page) {
  return inApp(page, async ({ db, media, utils }) => {
    localStorage.setItem('lastBackup', new Date().toISOString());
    const movies = [
      ['Interstellar', 2014, 9.4, true, ['Drama', 'Science Fiction']],
      ['The Matrix', 1999, 8.8, true, ['Action', 'Science Fiction']],
      ['Dune: Part Two', 2024, 8.6, false, ['Science Fiction']],
      ['Parasite', 2019, 9.1, true, ['Drama', 'Thriller']],
      ['Whiplash', 2014, 8.9, false, ['Drama']],
      ['Oppenheimer', 2023, 7.9, false, ['Drama', 'History']],
      ['Arrival', 2016, 8.1, false, ['Drama', 'Science Fiction']],
    ];
    const ids = [];
    let day = 3;
    for (const [title, year, rating, favorite, genres] of movies) {
      const m = media.newMovie({ title, year, runtime: 130, genres, directors: ['Someone'], sourceId: null });
      Object.assign(m, { rating, watched: true, favorite });
      await db.put('movies', m);
      ids.push(m.id);
      await db.putRaw('diary', { id: utils.uid(), mediaType: 'movie', mediaId: m.id, date: `2026-10-${String(day).padStart(2, '0')}`, rating, rewatch: false, note: '', season: null, addedAt: new Date().toISOString() });
      day += 3;
    }
    const w = media.newMovie({ title: 'Blade Runner 2049', year: 2017 });
    w.watchlist = true;
    await db.put('movies', w);
    const show = media.newShow({ title: 'Breaking Bad', year: 2008, endYear: 2013, status: 'Ended', network: 'AMC', genres: ['Drama', 'Crime'], runtime: 47, seasons: media.seasonsFromCounts([7, 13]) });
    show.seasons.forEach((s, si) => s.episodes.forEach((e, ei) => {
      e.title = `Episode ${ei + 1}`;
      e.airdate = '2010-01-01';
      if (si === 1 && ei > 9) return;
      e.watched = true;
      e.rating = 8 + ((ei % 3) / 2);
      e.watchedAt = si === 1 && ei < 6 ? '2026-03-14' : `2026-0${1 + (ei % 8)}-1${si}`;
    }));
    show.rating = 9.6;
    show.watched = true;
    await db.put('shows', show);
    return { movie: ids[0], show: show.id, watchlist: w.id };
  });
}

/** Open every Settings section (they start collapsed). */
export const openSettings = (page) => page.evaluate(() => localStorage.setItem('settings-open', JSON.stringify(['stats', 'appearance', 'sync', 'backup', 'letterboxd', 'snapshots', 'offline', 'tmdb', 'danger'])));

export const text = async (page, sel) => ((await page.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
