// A search sheet for picking titles. Rows show "Added" once picked.

import { openSheet, icons } from '../ui.js';
import { esc, debounce, formatDate } from '../utils.js';
import { searchMovies, searchShows, hasTmdb } from '../api.js';

/**
 * openPickTitle({ title, sub, types: ['movie', 'show'], suggest, suggestLabel, has, onPick })
 *  - suggest(): titles to show before anything is typed (may reject)
 *  - has(title): already picked?
 *  - onPick(title): do it; may be async
 */
export function openPickTitle({ title, sub = '', types = ['movie'], suggest = null, suggestLabel = '', has = () => false, onPick }) {
  return openSheet((sheet) => {
    let type = types[0];
    let results = [];
    let label = '';
    let token = 0;
    sheet.insertAdjacentHTML('beforeend', `
      <h2>${esc(title)}</h2>
      ${sub ? `<p class="sheet-sub">${esc(sub)}</p>` : ''}
      ${types.length > 1 ? '<div class="segmented segmented-sm" id="pt-type"><button data-t="movie" class="active">Movies</button><button data-t="show">TV shows</button></div>' : ''}
      <div class="search-box">${icons.search}<input id="pt-q" type="search" autocomplete="off" placeholder="Search…"></div>
      ${hasTmdb() ? '' : '<p class="small warn">Searching movies needs a TMDB API key (Settings → Movie database).</p>'}
      <p class="mono-label" id="pt-label" hidden></p>
      <ul class="lb-results am-results" id="pt-results"></ul>`);
    const $ = (s) => sheet.querySelector(s);

    const draw = () => {
      $('#pt-label').hidden = !label || !results.length;
      $('#pt-label').textContent = label;
      $('#pt-results').innerHTML = results.map((r, i) => `
        <li><span class="lb-thumb">${r.poster ? `<img src="${esc(r.poster)}" alt="">` : icons[r.type === 'movie' ? 'film' : 'tv']}</span>
          <span class="am-body"><b>${esc(r.title)}</b><span class="faint small">${esc(r.date ? formatDate(r.date) : [r.year, r.type === 'movie' ? 'Movie' : 'TV show'].filter(Boolean).join(' · '))}</span></span>
          ${has(r) ? '<span class="mono-label am-on">Added</span>' : `<button class="btn btn-primary btn-sm" data-add="${i}">${icons.plus} Add</button>`}</li>`).join('');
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
          : (type === 'movie' ? await searchMovies(q) : await searchShows(q)).map(({ raw, ...r }) => ({ ...r, date: raw?.release_date || raw?.first_air_date || '' }));
        if (id !== token) return;
        results = found.slice(0, q.length < 2 ? 40 : 12);
        label = q.length < 2 ? suggestLabel : '';
        draw();
      } catch (err) {
        if (id === token && q.length >= 2) $('#pt-results').innerHTML = `<li class="faint small">${esc(err.message)}</li>`;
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
