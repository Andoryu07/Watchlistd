// "Add a missing title" on a list page: search TMDB (or TVmaze for shows
// without a key) and add a title the list doesn't have. On premade / TMDB
// lists the additions are kept apart and shown at the top to remove again;
// on hand-made lists it simply adds the title.

import { openSheet, toast, icons } from '../ui.js';
import { esc, debounce } from '../utils.js';
import { searchMovies, searchShows, hasTmdb } from '../api.js';
import { addExtra, removeExtra, extrasOf, addToList, customLists } from '../lists.js';

const asEntry = (r) => ({ ...r, date: r.raw?.release_date || r.raw?.first_air_date || '' });

/** Resolves true when something was added or removed. */
export function openAddMissing(list, items) {
  let changed = false;
  return openSheet((sheet) => {
    let results = [];
    let token = 0;
    sheet.insertAdjacentHTML('beforeend', `
      <h2>${list.manual ? 'Add a title' : 'Add a missing title'}</h2>
      <p class="sheet-sub">${list.manual ? `Search for a movie or show to put on “${esc(list.name)}”.` : `Something not on “${esc(list.name)}” that belongs there? It's added in release order and stays when the list updates.`}</p>
      <div class="segmented segmented-sm" id="am-type"><button data-t="movie" class="active">Movies</button><button data-t="show">TV shows</button></div>
      <div class="search-box">${icons.search}<input id="am-q" type="search" autocomplete="off" placeholder="Search…"></div>
      ${hasTmdb() || list.manual ? '' : '<p class="small warn">Searching needs a TMDB API key (Settings → Movie database).</p>'}
      <div id="am-added"></div>
      <ul class="lb-results am-results" id="am-results"></ul>`);
    const $ = (s) => sheet.querySelector(s);
    let type = 'movie';
    const have = () => new Set([
      ...items.map((x) => x.sourceId),
      ...(list.manual ? (customLists().find((l) => l.key === list.key)?.items || []).map((x) => x.sourceId) : extrasOf(list.key).map((x) => x.sourceId)),
    ]);

    const drawAdded = () => {
      if (list.manual) return;
      const extra = extrasOf(list.key);
      $('#am-added').innerHTML = extra.length ? `
        <p class="mono-label">Added by you</p>
        <ul class="lb-results am-results">${extra.map((x) => `
          <li><span class="lb-thumb">${x.poster ? `<img src="${esc(x.poster)}" alt="">` : icons[x.type === 'movie' ? 'film' : 'tv']}</span>
            <span class="am-body"><b>${esc(x.title)}</b><span class="faint small">${[x.year, x.type === 'movie' ? 'Movie' : 'TV show'].filter(Boolean).join(' · ')}</span></span>
            <button class="btn btn-ghost btn-sm" data-remove="${esc(x.sourceId)}">Remove</button></li>`).join('')}</ul>` : '';
      $('#am-added').querySelectorAll('[data-remove]').forEach((b) => {
        b.onclick = () => { removeExtra(list.key, b.dataset.remove); changed = true; toast('Removed from the list'); drawAdded(); drawResults(); };
      });
    };

    const drawResults = () => {
      const got = have();
      $('#am-results').innerHTML = results.map((r, i) => `
        <li><span class="lb-thumb">${r.poster ? `<img src="${esc(r.poster)}" alt="">` : icons[r.type === 'movie' ? 'film' : 'tv']}</span>
          <span class="am-body"><b>${esc(r.title)}</b><span class="faint small">${[r.year, r.type === 'movie' ? 'Movie' : 'TV show'].filter(Boolean).join(' · ')}</span></span>
          ${got.has(r.sourceId) ? '<span class="mono-label am-on">On the list</span>' : `<button class="btn btn-primary btn-sm" data-add="${i}">${icons.plus} Add</button>`}</li>`).join('');
      $('#am-results').querySelectorAll('[data-add]').forEach((b) => {
        b.onclick = () => {
          const r = asEntry(results[Number(b.dataset.add)]);
          const ok = list.manual ? Boolean(addToList(list.key, r)) : addExtra(list.key, r);
          if (ok) { changed = true; toast(`Added “${r.title}”`); }
          drawAdded();
          drawResults();
        };
      });
    };

    const run = debounce(async () => {
      const q = $('#am-q').value.trim();
      const id = ++token;
      if (q.length < 2) { results = []; drawResults(); return; }
      try {
        const found = type === 'movie' ? await searchMovies(q) : await searchShows(q);
        if (id !== token) return;
        // TMDB lists only hold TMDB titles
        results = found.filter((r) => list.manual || r.sourceId.startsWith('tmdb:')).slice(0, 12);
        drawResults();
      } catch (err) {
        if (id === token) $('#am-results').innerHTML = `<li class="faint small">${esc(err.message)}</li>`;
      }
    }, 300);

    $('#am-q').addEventListener('input', run);
    $('#am-type').onclick = (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      type = b.dataset.t;
      sheet.querySelectorAll('#am-type button').forEach((x) => x.classList.toggle('active', x === b));
      run();
    };
    drawAdded();
    if (matchMedia('(pointer: fine)').matches) setTimeout(() => $('#am-q').focus(), 250);
  }).then(() => changed);
}
