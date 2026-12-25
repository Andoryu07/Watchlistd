import { setTopbar, icons, emptyState, renderInChunks } from '../ui.js';
import { wrappedYears, defaultYear, wrappedCardHTML, wrappedSeason } from '../wrapped.js';
import { esc, parseISODate, todayISO } from '../utils.js';
import * as db from '../db.js';
import { starsHTML } from '../components/rating.js';
import { openLogSheet, compareEntries } from '../components/log.js';
import { episodeEntries, episodeCode, findEpisode, openEpisodeLog } from '../components/episodelog.js';
import { countUp } from '../motion.js';
import { activityHTML, scrollActivityToEnd } from '../components/activity.js';
import { collectWatches, topMovies, topRatedShows } from '../stats.js';
import { scoreHTML } from '../components/rating.js';

const STATE_KEY = 'diary-state';
const FOLD_FROM = 4; // this many episodes of a show in a day become one row that unfolds

const LISTS_BUTTON = `
    <a class="lists-button" href="#/lists">
      <span class="lists-button-icon">${icons.list}</span>
      <span class="lists-button-text"><b>Lists</b><span>Franchises, studios, actors &amp; directors in release order</span></span>
      <span class="lists-button-go">›</span>
    </a>`;

export async function render(root) {
  setTopbar({ title: 'Diary', actions: `<a class="icon-btn" href="#/lists" aria-label="Lists">${icons.list}</a><a class="icon-btn" href="#/stats" aria-label="Stats">${icons.chart}</a>` });
  let state = { type: 'all', year: 'all' };
  try { state = { ...state, ...JSON.parse(localStorage.getItem(STATE_KEY)) }; } catch { /* ignore */ }
  const saveState = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { /* ignore */ } };

  const [entries, movies, shows] = await Promise.all([db.getAll('diary'), db.getAll('movies'), db.getAll('shows')]);
  const media = new Map([...movies, ...shows].map((m) => [m.id, m]));
  const valid = entries.filter((e) => media.has(e.mediaId));

  const episodes = episodeEntries(shows);
  const logged = [...valid, ...episodes];

  if (!logged.length) {
    root.innerHTML = LISTS_BUTTON + emptyState({
      icon: icons.calendar,
      title: 'Your diary is empty',
      text: 'Log a movie, a show or single episodes and they appear here by date.',
      action: `<a class="btn btn-primary" href="#/library">Go to library</a>`,
    });
    return;
  }

  const years = [...new Set(logged.map((e) => e.date.slice(0, 4)))].sort().reverse();
  if (state.year !== 'all' && !years.includes(state.year)) state.year = 'all';
  const thisYear = todayISO().slice(0, 4);

  const watches = collectWatches({ movies, shows, diary: valid });

  root.innerHTML = `
    <div class="diary-layout">
    <div class="narrow">
    <div class="diary-stats">
      <div><span class="big" data-count>${logged.filter((e) => e.date.startsWith(thisYear)).length}</span><span class="label">In ${thisYear}</span></div>
      <div><span class="big" data-count>${episodes.length}</span><span class="label">Episodes</span></div>
      <div><span class="big" data-count>${valid.filter((e) => e.mediaType === 'movie').length}</span><span class="label">Movies</span></div>
    </div>
    ${LISTS_BUTTON}
    <div id="d-wrapped"></div>
    <section class="card activity" id="d-activity"></section>
    <div class="search-box diary-search">${icons.search}<input id="d-q" type="search" autocomplete="off" placeholder="Search your diary: titles, notes…" aria-label="Search your diary"></div>
    <div class="toolbar diary-toolbar">
      <div class="chips" id="d-type">
        <button class="chip" data-type="all">All</button>
        <button class="chip" data-type="movie">Movies</button>
        <button class="chip" data-type="show">TV</button>
      </div>
      <select id="d-year" aria-label="Year">
        <option value="all">All years</option>
        ${years.map((y) => `<option value="${y}">${y}</option>`).join('')}
      </select>
    </div>
    <div id="d-list"></div>
    </div>
    <aside class="diary-aside" id="d-aside"></aside>
    </div>`;
  if (wrappedSeason()) {
    wrappedYears().then((ys) => {
      const el = root.querySelector('#d-wrapped');
      if (ys.length && el) el.innerHTML = wrappedCardHTML(defaultYear(ys), 'Your year is wrapped up: tap to watch the story');
    });
  }

  const list = root.querySelector('#d-list');
  let query = '';
  let qTimer = null;
  root.querySelector('#d-q').addEventListener('input', (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { query = e.target.value.trim(); draw(); }, 150);
  });
  const yearSel = root.querySelector('#d-year');
  yearSel.value = state.year;

  function drawActivity() {
    const kind = { movie: 'movie', show: 'episode' }[state.type];
    const events = kind ? watches.filter((w) => w.kind === kind) : watches;
    root.querySelector('#d-activity').innerHTML = activityHTML(events, state.year === 'all' ? null : state.year);
    scrollActivityToEnd(root);
  }

  function drawAside() {
    const inYear = (e) => state.year === 'all' || e.date.startsWith(state.year);
    const events = watches.filter((w) => (w.date ? inYear(w) : state.year === 'all'));
    const loggedShows = new Set(valid.filter((e) => e.mediaType === 'show' && inYear(e)).map((e) => e.mediaId));
    const when = state.year === 'all' ? 'ever' : `in ${esc(state.year)}`;
    const best = [
      ['movie', 'movies', topMovies(events)],
      ['show', 'shows', topRatedShows(events, shows.filter((s) => s.rating !== null && (state.year === 'all' || loggedShows.has(s.id))))],
    ].filter(([type, , list]) => list.length && (state.type === 'all' || state.type === type));
    const md = todayISO().slice(5);
    const onThisDay = valid.filter((e) => e.date.slice(5) === md && e.date.slice(0, 4) !== thisYear);
    const row = (e, sub) => {
      const item = media.get(e.mediaId);
      return bestRow(item, e.rating, sub);
    };
    const bestRow = (item, rating, sub) => `<li><a class="top-row" href="#/${item.type}/${item.id}" data-id="${item.id}">
        <div class="poster poster-xs">${item.poster ? `<img src="${esc(item.poster)}" alt="" loading="lazy">` : icons[item.type === 'movie' ? 'film' : 'tv']}</div>
        <div class="top-body"><div class="top-title">${esc(item.title)}</div><div class="faint small">${sub}</div></div>
        ${rating !== null ? scoreHTML(rating) : ''}</a></li>`;
    root.querySelector('#d-aside').innerHTML = `
      ${best.map(([, name, list]) => `<section class="card">
        <h2 class="card-title">Highest rated ${name} ${when}</h2>
        <ul class="aside-list">${list.map((x) => bestRow(x.item, x.rating, x.episodes ? `average of ${x.episodes} episodes` : esc(x.item.year || ''))).join('')}</ul>
      </section>`).join('')}
      <section class="card">
        <h2 class="card-title">On this day</h2>
        ${onThisDay.length
          ? `<ul class="aside-list">${onThisDay.map((e) => row(e, `${Number(thisYear) - Number(e.date.slice(0, 4))} year${Number(thisYear) - Number(e.date.slice(0, 4)) === 1 ? '' : 's'} ago`)).join('')}</ul>`
          : '<p class="faint small">Nothing logged on this date in earlier years — yet.</p>'}
      </section>`;
  }

  function draw() {
    drawActivity();
    drawAside();
    root.querySelectorAll('#d-type .chip').forEach((c) => c.classList.toggle('active', c.dataset.type === state.type));
    const words = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(Boolean);
    const haystack = (e) => {
      const item = media.get(e.mediaId);
      return [item.title, item.originalTitle, e.note, item.year, item.directors?.join(' '), e.season ? `season ${e.season}` : '', e.episode ? `${episodeCode(e.season, e.episode)} ${e.title || ''}` : '']
        .filter(Boolean).join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    };
    const shown = logged
      .filter((e) => state.type === 'all' || e.mediaType === state.type)
      .filter((e) => state.year === 'all' || e.date.startsWith(state.year))
      .filter((e) => !words.length || words.every((w) => haystack(e).includes(w)))
      .sort(compareEntries);

    if (!shown.length) {
      list.innerHTML = words.length
        ? emptyState({ icon: icons.search, title: 'No matches', text: `Nothing in your diary matches “${esc(query)}”${state.type !== 'all' || state.year !== 'all' ? ' with these filters' : ''}.` })
        : emptyState({ icon: icons.calendar, title: 'No entries', text: 'Nothing logged for this filter.' });
      return;
    }

    const groups = [];
    for (const e of shown) {
      const key = e.date.slice(0, 7);
      if (!groups.length || groups.at(-1).key !== key) groups.push({ key, items: [] });
      groups.at(-1).items.push(e);
    }

    list.innerHTML = '';
    renderInChunks(list, groups, (g) => {
      const label = parseISODate(`${g.key}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      return `
        <section class="diary-month">
          <h2 class="diary-month-title"><span>${esc(label)}</span><span class="faint">${g.items.length}</span></h2>
          <ul class="diary-list">${foldEpisodes(g.items).map((x) => (Array.isArray(x) ? foldHTML(x) : rowHTML(x, media.get(x.mediaId)))).join('')}</ul>
        </section>`;
    }, { size: 80, weight: (g) => g.items.length });
  }

  /** Several episodes of one show on one day, as an array in the place of the first. */
  function foldEpisodes(items) {
    const groups = new Map();
    const out = [];
    for (const e of items) {
      const key = e.episode ? `${e.date}|${e.mediaId}` : e.id;
      if (!groups.has(key)) { groups.set(key, []); out.push(groups.get(key)); }
      groups.get(key).push(e);
    }
    return out.flatMap((g) => (g.length >= FOLD_FROM ? [g] : g));
  }

  function foldHTML(eps) {
    const item = media.get(eps[0].mediaId);
    const d = parseISODate(eps[0].date);
    const order = [...eps].sort((a, b) => a.season - b.season || a.episode - b.episode);
    const code = (e) => episodeCode(e.season, e.episode);
    const rated = eps.filter((e) => e.rating !== null).map((e) => e.rating);
    const avg = rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : null;
    return `
      <li class="diary-fold">
        <details>
          <summary class="diary-row" data-id="${item.id}">
            <div class="diary-day"><span class="day-num">${d.getDate()}</span><span class="day-name">${d.toLocaleDateString(undefined, { weekday: 'short' })}</span></div>
            <div class="poster poster-xs">${item.poster ? `<img src="${esc(item.poster)}" alt="" loading="lazy">` : icons.tv}</div>
            <div class="diary-body">
              <div class="diary-title">${esc(item.title)}</div>
              <div class="diary-meta"><span class="tag">${eps.length} episodes</span><span class="faint small">${code(order[0])}–${code(order.at(-1))}</span>
                ${avg !== null ? `<span class="diary-score">avg ${avg.toFixed(1)}</span>` : ''}</div>
            </div>
            <svg class="fold-chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>
          </summary>
          <ul class="diary-eps">${eps.map((e) => `
            <li data-entry="${esc(e.id)}"><b>${code(e)}</b><span>${esc(e.title || `Episode ${e.episode}`)}</span>${scoreHTML(e.rating)}</li>`).join('')}</ul>
        </details>
      </li>`;
  }

  function rowHTML(e, item) {
    const d = parseISODate(e.date);
    return `
      <li class="diary-row" data-entry="${e.id}" data-id="${item.id}">
        <div class="diary-day">
          <span class="day-num">${d.getDate()}</span>
          <span class="day-name">${d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
          ${e.time ? `<span class="day-time">${esc(e.time)}</span>` : ''}
        </div>
        <div class="poster poster-xs">${item.poster ? `<img src="${esc(item.poster)}" alt="" loading="lazy">` : icons[item.type === 'movie' ? 'film' : 'tv']}</div>
        <div class="diary-body">
          <div class="diary-title">${esc(item.title)} ${item.year ? `<span class="faint">${item.year}</span>` : ''}</div>
          <div class="diary-meta">
            ${e.episode ? `<span class="tag">${episodeCode(e.season, e.episode)}</span>${e.title ? `<span class="diary-ep">${esc(e.title)}</span>` : ''}` : e.season ? `<span class="tag">Season ${e.season}</span>` : (item.type === 'show' ? '<span class="tag">TV</span>' : '')}
            ${e.rating !== null && !e.episode ? starsHTML(e.rating) : ''}
            ${e.rating !== null ? `<span class="diary-score">${e.rating.toFixed(1)}</span>` : ''}
          </div>
        </div>
        <div class="diary-icons">
          ${item.favorite ? `<span class="fav">${icons.heart}</span>` : ''}
          ${e.rewatch ? `<span class="rewatch-icon" title="Rewatch">${icons.repeat}</span>` : ''}
          ${e.note ? `<span title="Has note">${icons.text}</span>` : ''}
        </div>
      </li>`;
  }

  root.querySelector('#d-type').addEventListener('click', (ev) => {
    const c = ev.target.closest('.chip');
    if (!c) return;
    state.type = c.dataset.type;
    saveState();
    draw();
  });
  yearSel.addEventListener('change', () => { state.year = yearSel.value; saveState(); draw(); });

  list.addEventListener('click', async (ev) => {
    const row = ev.target.closest('[data-entry]');
    if (!row) return;
    const entry = logged.find((x) => x.id === row.dataset.entry);
    if (entry.episode) {
      const show = await db.get('shows', entry.mediaId);
      const found = findEpisode(show, entry.season, entry.episode);
      if (found && (await openEpisodeLog(show, found.season, found.ep, { openLink: true })) && location.hash === '#/diary') render(root);
      return;
    }
    const res = await openLogSheet(media.get(entry.mediaId), entry, { openLink: true });
    if (res && location.hash === '#/diary') render(root);
  });

  draw();
  countUp(root);
}
