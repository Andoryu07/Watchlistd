// Lists index: your own lists and the premade ones, with progress.
// Opened from the Diary.

import { setTopbar, icons, openSheet, toast } from '../ui.js';
import { esc, debounce } from '../utils.js';
import * as db from '../db.js';
import { PREMADE, KINDS, customLists, cachedItems, createList, searchSources, createManualList, listIdOf } from '../lists.js';
import { statusOf } from '../components/quick.js';
import { hasTmdb } from '../api.js';

const isDone = (own) => ['watched', 'rewatched'].includes(statusOf(own)?.kind);

/** Watched / total for a list's cached items, or null if it was never opened. */
function progressOf(list, library) {
  const items = cachedItems(list.key);
  if (!items) return null;
  const done = items.filter((x) => isDone(library.get(x.sourceId))).length;
  return { done, total: items.length, posters: items.filter((x) => x.poster).slice(0, 4).map((x) => x.poster) };
}

function cardHTML(list, library) {
  const p = progressOf(list, library);
  const posters = p?.posters || [];
  const cover = posters.length >= 3
    ? `<div class="list-cover fan">${posters.slice(0, 3).map((src, i) => `<img src="${esc(src)}" alt="" loading="lazy" style="--i:${i}">`).join('')}</div>`
    : `<div class="list-cover type" style="--lc:${list.color || '#c6f432'}"><span>${esc(list.name)}</span></div>`;
  const pct = p && p.total ? Math.round((p.done / p.total) * 100) : 0;
  return `
    <a class="list-card ${p && p.total && p.done === p.total ? 'complete' : ''}" href="#/list/${encodeURIComponent(list.key)}" style="--lc:${list.color || '#c6f432'}">
      ${cover}
      <div class="list-card-body">
        <div class="list-card-title">${esc(list.name)}</div>
        ${list.blurb ? `<div class="faint small">${esc(list.blurb)}</div>` : ''}
        ${p ? `
          <div class="list-progress"><div class="progress"><i style="width:${pct}%"></i></div>
          <span class="mono-label">${p.done}/${p.total} watched</span></div>` : '<span class="mono-label list-new">Not opened yet</span>'}
      </div>
    </a>`;
}

export async function render(root) {
  setTopbar({ title: 'Lists', back: true, actions: `<button class="icon-btn" id="new-list" aria-label="New list">${icons.plus}</button>` });
  const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
  const library = new Map([...movies, ...shows].map((x) => [listIdOf(x), x]));
  const mine = customLists();

  root.innerHTML = `
    <p class="muted small lists-intro">Your own lists, plus franchises, studios and people in release order, with how far you've got through each.</p>
    <h2 class="section-title">Your lists</h2>
    <div class="list-grid">
      ${mine.map((l) => cardHTML(l, library)).join('')}
      <button class="list-card list-card-new" id="new-list-card" type="button">
        <span class="list-new-icon">${icons.plus}</span>
        <div class="list-card-body">
          <div class="list-card-title">New list</div>
          <div class="faint small">Pick titles yourself, or everything with an actor, by a director, from a studio or a collection.</div>
        </div>
      </button>
    </div>
    <h2 class="section-title">Premade</h2>
    <div class="list-grid">${PREMADE.map((l) => cardHTML(l, library)).join('')}</div>`;

  const open = () => openBuilder();
  document.getElementById('new-list').onclick = open;
  root.querySelector('#new-list-card').onclick = open;
}

/** Sheet for making a list: pick a kind, search, pick a result, set options. */
function openBuilder() {
  openSheet((sheet, close) => {
    let kind = 'person';
    let picked = null;
    sheet.insertAdjacentHTML('beforeend', `
      <h2>New list</h2>
      <div class="lb-own">
        <p class="mono-label">Your own list</p>
        <p class="faint small">Name it, then add titles from a title's ⋮ menu or by holding a poster.</p>
        <div class="atl-new"><input type="text" id="lb-own-name" placeholder="e.g. Christmas movies" maxlength="60">
          <button class="btn btn-primary btn-sm" id="lb-own-go">${icons.plus} Create</button></div>
      </div>
      <p class="mono-label lb-or">Or build one from TMDB, in release order</p>
      ${hasTmdb() ? '' : '<p class="small warn">This needs a TMDB API key (Settings → Movie database).</p>'}
      <div class="segmented segmented-sm" id="lb-kind">
        ${Object.entries(KINDS).map(([k, label]) => `<button data-kind="${k}">${label}</button>`).join('')}
      </div>
      <div class="search-box">${icons.search}<input id="lb-q" type="search" autocomplete="off" placeholder="Search…"></div>
      <ul class="lb-results" id="lb-results"></ul>
      <div class="lb-options" id="lb-options" hidden></div>`);
    const $ = (s) => sheet.querySelector(s);
    const ownName = $('#lb-own-name');
    const makeOwn = () => {
      if (!ownName.value.trim()) { ownName.focus(); return; }
      const list = createManualList(ownName.value);
      close();
      location.hash = `#/list/${encodeURIComponent(list.key)}`;
    };
    $('#lb-own-go').onclick = makeOwn;
    ownName.onkeydown = (e) => { if (e.key === 'Enter') makeOwn(); };
    const input = $('#lb-q');
    const out = $('#lb-results');
    const opts = $('#lb-options');
    let results = [];
    let token = 0;

    const placeholders = { person: 'An actor or director, e.g. Keanu Reeves…', collection: 'e.g. Shrek, Indiana Jones…', company: 'e.g. A24, DreamWorks…', keyword: 'e.g. time travel, heist…' };
    const setKind = (k) => {
      kind = k;
      picked = null;
      opts.hidden = true;
      sheet.querySelectorAll('#lb-kind button').forEach((b) => b.classList.toggle('active', b.dataset.kind === k));
      input.placeholder = placeholders[k];
      run();
    };

    const run = debounce(async () => {
      const q = input.value.trim();
      const id = ++token;
      if (!q) { out.innerHTML = ''; return; }
      out.innerHTML = '<li class="faint small">Searching…</li>';
      try {
        const list = await searchSources(kind, q);
        if (id !== token) return;
        results = list.slice(0, 12);
        out.innerHTML = results.length ? results.map((r, i) => `
          <li><button type="button" class="lb-result" data-i="${i}">
            <span class="lb-thumb ${kind}">${r.image ? `<img src="${esc(r.image)}" alt="">` : icons[kind === 'person' ? 'star' : 'list']}</span>
            <span class="lb-text"><b>${esc(r.name)}</b>${r.sub ? `<span class="faint small">${esc(r.sub)}</span>` : ''}</span>
          </button></li>`).join('') : '<li class="faint small">Nothing found.</li>';
      } catch (err) {
        if (id === token) out.innerHTML = `<li class="small warn">${esc(err.message)}</li>`;
      }
    }, 350);

    out.addEventListener('click', (e) => {
      const b = e.target.closest('.lb-result');
      if (!b) return;
      picked = results[Number(b.dataset.i)];
      out.querySelectorAll('.lb-result').forEach((x) => x.classList.toggle('picked', x === b));
      const director = kind === 'person' && /direct/i.test(picked.dept || '');
      opts.hidden = false;
      opts.innerHTML = `
        ${kind === 'person' ? `
          <div class="segmented segmented-sm" id="lb-role">
            <button data-role="Acting" class="${director ? '' : 'active'}">Acted in</button>
            <button data-role="Directing" class="${director ? 'active' : ''}">Directed</button>
          </div>` : ''}
        ${kind === 'collection' ? '' : `
          <label class="check-row"><input type="checkbox" id="lb-movies" checked> Movies</label>
          <label class="check-row"><input type="checkbox" id="lb-tv" ${kind === 'keyword' ? 'checked' : ''}> TV shows</label>`}
        <div class="field"><label for="lb-name">List name</label><input id="lb-name" type="text"></div>
        <button class="btn btn-primary btn-block" id="lb-create">${icons.plus} Create list</button>`;
      const role = () => opts.querySelector('#lb-role .active')?.dataset.role || 'Acting';
      const nameFor = () => (kind === 'person'
        ? `${picked.name}${role() === 'Directing' ? ' · directed' : ''}`
        : picked.name.replace(/ Collection$/i, ''));
      opts.querySelector('#lb-name').value = nameFor();
      opts.querySelector('#lb-role')?.addEventListener('click', (e2) => {
        const rb = e2.target.closest('[data-role]');
        if (!rb) return;
        opts.querySelectorAll('#lb-role button').forEach((x) => x.classList.toggle('active', x === rb));
        opts.querySelector('#lb-name').value = nameFor();
      });
      opts.querySelector('#lb-create').onclick = () => {
        const types = kind === 'collection' ? ['movie'] : [
          ...(opts.querySelector('#lb-movies').checked ? ['movie'] : []),
          ...(opts.querySelector('#lb-tv').checked ? ['show'] : []),
        ];
        if (!types.length) { toast('Pick movies, TV shows or both'); return; }
        const list = createList({
          name: opts.querySelector('#lb-name').value.trim() || nameFor(),
          kind,
          id: picked.id,
          role: kind === 'person' ? role() : undefined,
          types,
          blurb: kind === 'person' ? `Everything ${picked.name} ${role() === 'Directing' ? 'directed' : 'appeared in'}.` : (KINDS[kind] || ''),
        });
        close();
        location.hash = `#/list/${encodeURIComponent(list.key)}`;
      };
      opts.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });

    $('#lb-kind').addEventListener('click', (e) => { const b = e.target.closest('[data-kind]'); if (b) setKind(b.dataset.kind); });
    input.addEventListener('input', run);
    setKind('person');
    if (matchMedia('(pointer: fine)').matches) setTimeout(() => ownName.focus(), 250); // no keyboard pop-up on phones
  });
}
