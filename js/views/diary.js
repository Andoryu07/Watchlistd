import { setTopbar, icons, emptyState, renderInChunks } from '../ui.js';
import { wrappedYears, defaultYear, wrappedCardHTML, wrappedSeason } from '../wrapped.js';
import { esc, parseISODate, todayISO } from '../utils.js';
import * as db from '../db.js';
import { starsHTML } from '../components/rating.js';
import { openLogSheet, compareEntries } from '../components/log.js';
import { countUp } from '../motion.js';
import { activityHTML, scrollActivityToEnd } from '../components/activity.js';
import { collectWatches } from '../stats.js';
import { scoreHTML } from '../components/rating.js';

const STATE_KEY = 'diary-state';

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

  if (!valid.length) {
    root.innerHTML = LISTS_BUTTON + emptyState({
      icon: icons.calendar,
      title: 'Your diary is empty',
      text: 'Open a movie or show and tap “Log” to record when you watched it.',
      action: `<a class="btn btn-primary" href="#/library">Go to library</a>`,
    });
    return;
  }

  const years = [...new Set(valid.map((e) => e.date.slice(0, 4)))].sort().reverse();
  if (state.year !== 'all' && !years.includes(state.year)) state.year = 'all';
  const thisYear = todayISO().slice(0, 4);

  const watches = collectWatches({ movies, shows, diary: valid });

  root.innerHTML = `
    <div class="diary-layout">
    <div class="narrow">
    <div class="diary-stats">
      <div><span class="big" data-count>${valid.length}</span><span class="label">Entries</span></div>
      <div><span class="big" data-count>${valid.filter((e) => e.date.startsWith(thisYear)).length}</span><span class="label">In ${thisYear}</span></div>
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
    const ofType = (e) => state.type === 'all' || e.mediaType === state.type;
    const best = [...new Map(valid.filter((e) => inYear(e) && ofType(e) && e.rating !== null)
      .sort((a, b) => b.rating - a.rating).map((e) => [e.mediaId, e])).values()].slice(0, 5);
    const md = todayISO().slice(5);
    const onThisDay = valid.filter((e) => e.date.slice(5) === md && e.date.slice(0, 4) !== thisYear);
    const row = (e, sub) => {
      const item = media.get(e.mediaId);
      return `<li><a class="top-row" href="#/${item.type}/${item.id}" data-id="${item.id}">
        <div class="poster poster-xs">${item.poster ? `<img src="${esc(item.poster)}" alt="" loading="lazy">` : icons[item.type === 'movie' ? 'film' : 'tv']}</div>
        <div class="top-body"><div class="top-title">${esc(item.title)}</div><div class="faint small">${sub}</div></div>
        ${e.rating !== null ? scoreHTML(e.rating) : ''}</a></li>`;
    };
    root.querySelector('#d-aside').innerHTML = `
      ${best.length ? `<section class="card">
        <h2 class="card-title">Highest rated ${state.year === 'all' ? 'ever' : `in ${esc(state.year)}`}</h2>
        <ul class="aside-list">${best.map((e) => row(e, esc(media.get(e.mediaId).year || ''))).join('')}</ul>
      </section>` : ''}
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
      return [item.title, item.originalTitle, e.note, item.year, item.directors?.join(' '), e.season ? `season ${e.season}` : '']
        .filter(Boolean).join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    };
    const shown = valid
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
          <ul class="diary-list">${g.items.map((e) => rowHTML(e, media.get(e.mediaId))).join('')}</ul>
        </section>`;
    }, { size: 80, weight: (g) => g.items.length });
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
            ${e.season ? `<span class="tag">Season ${e.season}</span>` : (item.type === 'show' ? '<span class="tag">TV</span>' : '')}
            ${e.rating !== null ? starsHTML(e.rating) : ''}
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
    const entry = valid.find((x) => x.id === row.dataset.entry);
    const res = await openLogSheet(media.get(entry.mediaId), entry, { openLink: true });
    if (res && location.hash === '#/diary') render(root);
  });

  draw();
  countUp(root);
}
