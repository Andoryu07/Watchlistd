// A search sheet for picking titles. Rows show "Added" once picked.

import { openSheet, icons, repaint } from '../ui.js';
import { esc, debounce, formatDate } from '../utils.js';
import { searchMovies, searchShows, hasTmdb } from '../api.js';
import { searchImdbMovies, notAmong } from '../imdbmovies.js';

/** TMDB's (or TVmaze's) results, then movies only IMDb has: mostly ones still in the making. */
async function search(type, q) {
  if (type === 'show') return (await searchShows(q)).map(({ raw, ...r }) => ({ ...r, date: raw?.first_air_date || '' }));
  const [main, imdb] = await Promise.allSettled([hasTmdb() ? searchMovies(q) : [], searchImdbMovies(q, 16)]);
  if (main.status === 'rejected' && !imdb.value?.length) throw main.reason;
  const movies = (main.value || []).slice(0, 12).map(({ raw, ...r }) => r);
  return [...movies, ...notAmong(movies, imdb.value || [])];
}

/**
 * openPickTitle({ title, sub, types: ['movie', 'show'], suggest, suggestLabel, has, allowed, onPick })
 *  - suggest(): titles to show before anything is typed (may reject)
 *  - has(title): already picked?
 *  - allowed(title): false for ones that can't be picked (may be async)
 *  - onPick(title): do it; may be async
 */
export function openPickTitle({ title, sub = '', types = ['movie'], suggest = null, suggestLabel = '', has = () => false, allowed = () => true, onPick }) {
  return openSheet((sheet) => {
    let type = types[0];
    let results = [];
    let barred = new Set(); // ids that can't be picked
    let label = '';
    let token = 0;
    sheet.insertAdjacentHTML('beforeend', `
      <h2>${esc(title)}</h2>
      ${sub ? `<p class="sheet-sub">${esc(sub)}</p>` : ''}
      ${types.length > 1 ? '<div class="segmented segmented-sm" id="pt-type"><button data-t="movie" class="active">Movies</button><button data-t="show">TV shows</button></div>' : ''}
      <div class="search-box">${icons.search}<input id="pt-q" type="search" autocomplete="off" placeholder="Search…"></div>
      ${hasTmdb() ? '' : '<p class="small warn">Without a TMDB API key (Settings → Movie database) only movies TMDB doesn\'t have are found.</p>'}
      <p class="mono-label" id="pt-label" hidden></p>
      <ul class="lb-results am-results" id="pt-results"></ul>`);
    const $ = (s) => sheet.querySelector(s);

    const draw = () => {
      $('#pt-label').hidden = !label || !results.length;
      $('#pt-label').textContent = label;
      repaint($('#pt-results'), results.map((r, i) => `
        <li data-key="${esc(r.sourceId)}"><span class="lb-thumb">${r.poster ? `<img src="${esc(r.poster)}" alt="">` : icons[r.type === 'movie' ? 'film' : 'tv']}</span>
          <span class="am-body"><b>${esc(r.title)}</b><span class="faint small">${esc(r.date ? formatDate(r.date) : [r.year || (r.type === 'movie' ? 'No release date yet' : ''), r.type === 'show' ? 'TV show' : '', r.sourceId.startsWith('imdb:') ? 'IMDb' : ''].filter(Boolean).join(' · '))}</span></span>
          ${has(r) ? '<span class="mono-label am-on">Added</span>' : barred.has(r.sourceId) ? '<span class="mono-label faint">Already out</span>' : `<button class="btn btn-primary btn-sm" data-add="${i}">${icons.plus} Add</button>`}</li>`).join(''));
      $('#pt-results').querySelectorAll('[data-add]').forEach((b) => {
        b.onclick = async () => {
          b.disabled = true;
          await onPick(results[Number(b.dataset.add)]);
          draw();
        };
      });
    };
    const run = async () => {
      const q = $('#pt-q').value.trim();
      const id = ++token;
      try {
        const found = q.length < 2
          ? (suggest && type === 'movie' ? await suggest() : [])
          : await search(type, q);
        const ok = await Promise.all(found.map((r) => allowed(r)));
        if (id !== token) return;
        barred = new Set(found.filter((r, i) => !ok[i]).map((r) => r.sourceId));
        // What can be picked comes first
        results = [...found.filter((r) => !barred.has(r.sourceId)), ...found.filter((r) => barred.has(r.sourceId))].slice(0, q.length < 2 ? 40 : 20);
        label = q.length < 2 ? suggestLabel : '';
        draw();
      } catch (err) {
        if (id === token && q.length >= 2) repaint($('#pt-results'), `<li class="faint small">${esc(err.message)}</li>`);
      }
    };
    $('#pt-q').addEventListener('input', debounce(run, 300));
    $('#pt-type')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      type = b.dataset.t;
      sheet.querySelectorAll('#pt-type button').forEach((x) => x.classList.toggle('active', x === b));
      results = [];
      draw();
      run();
    });
    run();
    if (matchMedia('(pointer: fine)').matches) setTimeout(() => $('#pt-q').focus(), 250);
  });
}
