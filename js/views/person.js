// Person page: photo, bio and full filmography, with how much of it you've
// watched (like Letterboxd). Needs an internet connection; cached per session.

import { setTopbar, icons, emptyState, toast, openSheet } from '../ui.js';
import { esc, formatDate, pluralize } from '../utils.js';
import * as db from '../db.js';
import { getPerson, getCreditEpisodes, MissingKeyError } from '../api.js';
import { addFromSearch } from '../media.js';
import { scoreHTML } from '../components/rating.js';

const CACHE_MS = 6 * 3600 * 1000;
const isSeen = (e) => e.watched || e.rating !== null;
const norm = (t) => (t || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

async function loadPerson(pid) {
  const key = `person:${pid}`;
  try {
    const cached = JSON.parse(sessionStorage.getItem(key));
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.person;
  } catch { /* ignore */ }
  const person = await getPerson(pid);
  try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), person })); } catch { /* quota: fine */ }
  return person;
}

function age(birthday, deathday) {
  if (!birthday) return null;
  const b = new Date(`${birthday}T00:00`);
  const e = deathday ? new Date(`${deathday}T00:00`) : new Date();
  let a = e.getFullYear() - b.getFullYear();
  if (e < new Date(e.getFullYear(), b.getMonth(), b.getDate())) a--;
  return a;
}

/** Find the library copy of a credit: same database id, else same title + year. */
function matcher(movies, shows) {
  const bySource = new Map();
  const byTitle = new Map();
  for (const x of [...movies, ...shows]) {
    if (x.sourceId) bySource.set(x.sourceId, x);
    byTitle.set(`${x.type}|${norm(x.title)}|${x.year || ''}`, x);
  }
  return (c) => bySource.get(c.sourceId) || byTitle.get(`${c.type}|${norm(c.title)}|${c.year || ''}`) || null;
}

function watchedState(item) {
  if (!item) return false;
  if (item.type === 'movie') return Boolean(item.watched || item.rating !== null);
  return Boolean(item.watched || item.rating !== null || item.seasons?.some((s) => s.episodes.some(isSeen)));
}

const DEPT_ORDER = ['Acting', 'Directing', 'Writing', 'Production', 'Creator', 'Camera', 'Editing', 'Sound', 'Art', 'Crew'];

function ringHTML(pct) {
  const C = 2 * Math.PI * 27;
  return `<div class="ring progress-ring" aria-hidden="true">
    <svg viewBox="0 0 64 64"><circle class="ring-track" cx="32" cy="32" r="27"/>
      <circle class="ring-bar" cx="32" cy="32" r="27" stroke="var(--accent)" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - pct / 100)).toFixed(2)}"/></svg>
    <div class="ring-value">${Math.round(pct)}<small>%</small></div>
  </div>`;
}

export async function render(root, pid) {
  setTopbar({ title: 'Loading…', back: true });
  root.innerHTML = `
    <div class="person-head skeleton"><div class="person-big-photo"></div><div><div class="sk-line"></div><div class="sk-line short"></div></div></div>
    <div class="grid" style="margin-top:24px">${'<div class="tile skeleton"><div class="poster"></div><div class="sk-line"></div></div>'.repeat(9)}</div>`;

  let person;
  try {
    person = await loadPerson(pid);
  } catch (err) {
    setTopbar({ title: 'Person', back: true });
    root.innerHTML = emptyState({
      icon: icons.search,
      title: navigator.onLine ? 'Couldn\'t load this person' : 'You\'re offline',
      text: err instanceof MissingKeyError ? err.message : 'Filmographies are loaded from the internet. Check your connection and try again.',
      action: '<button class="btn btn-primary" id="retry">Try again</button>',
    });
    root.querySelector('#retry')?.addEventListener('click', () => render(root, pid));
    return;
  }
  if (!location.hash.endsWith(pid)) return; // navigated away while loading

  setTopbar({ title: person.name, back: true });
  const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
  const find = matcher(movies, shows);
  const credits = person.credits.map((c) => ({ ...c, own: find(c) }));

  const depts = [...new Set(credits.map((c) => c.dept))]
    .sort((a, b) => (DEPT_ORDER.indexOf(a) + 1 || 99) - (DEPT_ORDER.indexOf(b) + 1 || 99));
  const today = new Date().toISOString().slice(0, 10);
  const state = {
    dept: depts.includes(person.knownFor) ? person.knownFor : depts[0],
    type: 'all',
    sort: 'newest',
    self: false,
  };

  const years = age(person.birthday, person.deathday);
  const meta = [
    person.knownFor,
    person.birthday ? `Born ${formatDate(person.birthday)}${!person.deathday && years !== null ? ` (${years})` : ''}` : '',
    person.deathday ? `Died ${formatDate(person.deathday)}${years !== null ? ` (${years})` : ''}` : '',
    person.place,
  ].filter(Boolean);

  root.innerHTML = `
    <header class="person-head">
      <div class="person-big-photo">${person.photo ? `<img src="${esc(person.photo)}" alt="">` : `<span>${esc(person.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span>`}</div>
      <div class="person-info">
        <h1 class="person-title">${esc(person.name)}</h1>
        <div class="person-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}</div>
      </div>
    </header>
    ${person.bio ? `<p class="overview clamped person-bio" id="bio">${esc(person.bio)}</p>` : ''}
    <section class="card watched-card" id="watched-card"></section>
    ${depts.length > 1 ? `<div class="segmented person-depts" id="p-dept">${depts.slice(0, 4).map((d) => `<button data-dept="${esc(d)}">${esc(d)}</button>`).join('')}</div>` : ''}
    <div class="toolbar person-toolbar">
      <div class="chips" id="p-type">
        <button class="chip" data-type="all">All</button>
        <button class="chip" data-type="movie">Movies</button>
        <button class="chip" data-type="show">TV</button>
        <button class="chip" data-type="unwatched">Not watched</button>
      </div>
      <select id="p-sort" aria-label="Sort">
        <option value="newest">Newest</option>
        <option value="oldest">Oldest</option>
        <option value="popular">Popular</option>
        <option value="rating">Rating</option>
      </select>
    </div>
    <label class="check self-toggle" id="self-row" hidden><input type="checkbox" id="p-self"> Include appearances as themselves (talk shows, documentaries…)</label>
    <div id="p-grid"></div>`;

  const bio = root.querySelector('#bio');
  if (bio) {
    requestAnimationFrame(() => {
      if (bio.scrollHeight <= bio.clientHeight + 2) bio.classList.remove('clamped');
      else bio.addEventListener('click', () => bio.classList.toggle('clamped'));
    });
  }

  let shown = [];
  function draw() {
    root.querySelectorAll('#p-dept button').forEach((b) => b.classList.toggle('active', b.dataset.dept === state.dept));
    root.querySelectorAll('#p-type .chip').forEach((b) => b.classList.toggle('active', b.dataset.type === state.type));

    const inDept = credits.filter((c) => c.dept === state.dept);
    const selfCount = inDept.filter((c) => c.self).length;
    root.querySelector('#self-row').hidden = !selfCount;
    const pool = inDept.filter((c) => state.self || !c.self);
    const released = pool.filter((c) => c.date && c.date <= today);
    const seen = released.filter((c) => watchedState(c.own));
    const pct = released.length ? (seen.length / released.length) * 100 : 0;
    const part = (t) => {
      const all = released.filter((c) => c.type === t);
      return all.length ? `${all.filter((c) => watchedState(c.own)).length} of ${all.length} ${t === 'movie' ? 'movies' : 'shows'}` : '';
    };
    root.querySelector('#watched-card').innerHTML = `
      ${ringHTML(pct)}
      <div class="watched-text">
        <div class="watched-big">You've watched ${seen.length} of ${released.length}</div>
        <div class="faint small">${[part('movie'), part('show')].filter(Boolean).join(' · ')}${pool.length > released.length ? ` · ${pool.length - released.length} upcoming not counted` : ''}</div>
      </div>`;

    shown = pool
      .filter((c) => (state.type === 'all' ? true : state.type === 'unwatched' ? !watchedState(c.own) : c.type === state.type))
      .sort({
        newest: (a, b) => (b.date || '9999').localeCompare(a.date || '9999'),
        oldest: (a, b) => (a.date || '9999').localeCompare(b.date || '9999'),
        popular: (a, b) => b.popularity - a.popularity,
        rating: (a, b) => (b.publicScore ?? 0) - (a.publicScore ?? 0),
      }[state.sort]);

    const grid = root.querySelector('#p-grid');
    grid.innerHTML = shown.length ? `<div class="grid credit-grid">${shown.map((c, i) => {
      const seenIt = watchedState(c.own);
      const upcoming = !c.date || c.date > today;
      return `
        <div class="rec credit" data-i="${i}">
          <button class="tile rec-open" type="button" data-id="${c.own ? c.own.id : ''}">
            <div class="poster">
              ${c.poster ? `<img src="${esc(c.poster)}" alt="" loading="lazy">` : `${icons[c.type === 'movie' ? 'film' : 'tv']}<span class="poster-title">${esc(c.title)}</span>`}
              ${c.own?.rating != null ? scoreHTML(c.own.rating, 'tile-score') : ''}
              ${seenIt ? `<span class="rec-own seen-badge" title="Watched">${icons.check}</span>` : c.own?.watchlist ? `<span class="rec-own" title="On watchlist">${icons.bookmark}</span>` : ''}
              ${upcoming ? '<span class="upcoming-badge">Upcoming</span>' : ''}
            </div>
            <div class="tile-title">${esc(c.title)}</div>
            <div class="tile-sub">${[c.year, c.type === 'show' ? 'TV' : ''].filter(Boolean).join(' · ')}</div>
            ${c.role ? `<div class="credit-role">${state.dept === 'Acting' ? 'as ' : ''}${esc(c.role)}</div>` : c.guest ? '<div class="credit-role">Guest star</div>' : ''}
          </button>
          ${c.type === 'show' && (c.episodes || c.creditId) ? `<button class="credit-eps" type="button" data-eps="${i}">${icons.tv}${c.episodes ? pluralize(c.episodes, 'episode') : 'Episodes'}</button>` : ''}
          ${c.own ? '' : `<button class="icon-btn rec-wl" type="button" aria-label="Add to watchlist" title="Add to watchlist">${icons.bookmark}</button>`}
        </div>`;
    }).join('')}</div>` : emptyState({ icon: icons.film, title: 'Nothing here', text: 'No credits match this filter.' });
  }

  root.querySelector('#p-dept')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-dept]');
    if (b) { state.dept = b.dataset.dept; draw(); }
  });
  root.querySelector('#p-type').addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]');
    if (b) { state.type = b.dataset.type; draw(); }
  });
  root.querySelector('#p-sort').addEventListener('change', (e) => { state.sort = e.target.value; draw(); });
  root.querySelector('#p-self').addEventListener('change', (e) => { state.self = e.target.checked; draw(); });

  root.querySelector('#p-grid').addEventListener('click', async (e) => {
    const box = e.target.closest('.credit');
    if (!box || box.classList.contains('busy')) return;
    const c = shown[Number(box.dataset.i)];
    if (e.target.closest('[data-eps]')) { openEpisodes(c); return; }
    const result = { type: c.type, sourceId: c.sourceId, title: c.title, year: c.year, poster: c.poster };
    box.classList.add('busy');
    try {
      if (e.target.closest('.rec-wl')) {
        c.own = await addFromSearch(result, { watchlist: true });
        toast(`Added “${c.title}” to watchlist`);
        draw();
      } else if (c.own) {
        location.hash = `#/${c.own.type}/${c.own.id}`;
      } else {
        const added = await addFromSearch(result);
        location.hash = `#/${added.type}/${added.id}`;
      }
    } catch (err) {
      toast(err.message);
    } finally {
      box.classList.remove('busy');
    }
  });

  /** Sheet listing the episodes this person appears in, ticked if you've seen them. */
  function openEpisodes(c) {
    openSheet(async (sheet) => {
      sheet.insertAdjacentHTML('beforeend', `
        <h2>${esc(c.title)}</h2>
        <p class="sheet-sub">${esc(person.name)}${c.role ? ` as ${esc(c.role)}` : c.guest ? ' · guest star' : ''}${c.episodes ? ` · ${pluralize(c.episodes, 'episode')}` : ''}</p>
        <div class="ep-list-body"><div class="spinner"></div></div>`);
      const body = sheet.querySelector('.ep-list-body');
      let list = c.episodeList;
      let seasons = [];
      if (!list && c.creditId) {
        try {
          const res = await getCreditEpisodes(c.creditId);
          list = res.episodes;
          seasons = res.seasons;
        } catch (err) {
          body.innerHTML = `<p class="hint error">${esc(err.message)}</p>`;
          return;
        }
      }
      const own = c.own;
      const lookup = (s, n) => own?.seasons?.find((x) => x.number === s)?.episodes.find((x) => x.number === n);
      if (list?.length) {
        const seenCount = list.filter((x) => { const e = lookup(x.season, x.number); return e && isSeen(e); }).length;
        body.innerHTML = `
          ${own ? `<p class="small muted">You've seen <b>${seenCount} of ${list.length}</b> of these episodes.</p>` : '<p class="small muted">Add the show to your library to track these episodes.</p>'}
          <ul class="ep-credit-list">${list.map((x) => {
            const e = lookup(x.season, x.number);
            const seenIt = e && isSeen(e);
            return `<li class="${seenIt ? 'seen' : ''}">
              <span class="ep-code">S${String(x.season).padStart(2, '0')}E${String(x.number).padStart(2, '0')}</span>
              <span class="ep-credit-title">${esc(x.title || e?.title || '')}<small class="faint">${x.airdate ? formatDate(x.airdate) : ''}</small></span>
              ${e?.rating != null ? scoreHTML(e.rating) : ''}
              <span class="ep-credit-check">${seenIt ? icons.check : ''}</span>
            </li>`;
          }).join('')}</ul>
          ${own ? `<a class="btn btn-block" href="#/show/${own.id}" style="margin-top:14px">Open ${esc(c.title)}</a>` : ''}`;
      } else {
        body.innerHTML = `<p class="muted">${seasons.length
          ? `Part of the main cast in season${seasons.length > 1 ? 's' : ''} ${seasons.join(', ')}.`
          : `The database doesn't list the individual episodes for this role${c.episodes ? ` — ${esc(person.name)} appears in ${pluralize(c.episodes, 'episode')}` : ''}.`}</p>
          ${own ? `<a class="btn btn-block" href="#/show/${own.id}" style="margin-top:14px">Open ${esc(c.title)}</a>` : ''}`;
      }
    });
  }

  draw();
}

