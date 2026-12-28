// The cinema planner: what you're going to see, as a ring you turn, with the
// showing, the price and what to see before under the one in front.

import { setTopbar, icons, emptyState, toast, openSheet } from '../ui.js';
import { esc, placeholderPosterHTML, formatDate, parseISODate, todayISO } from '../utils.js';
import * as db from '../db.js';
import { haptic } from '../motion.js';
import { addFromSearch, titleHref, loadTitle } from '../media.js';
import { upcomingMovies } from '../api.js';
import { planned, whenOf, countdown, seeBefore, checkCanPlan, hiddenCount, updatePlan, enrich } from '../planner.js';
import { myCinemas, showingsOf, roughPrice, czk } from '../cinema.js';
import { planIt, unplan, openShowings, openOwnShowing, openCinemas, openPrices, tagsHTML, dayLabel } from '../components/plan.js';
import { savePlannerPrefs } from '../lists.js';
import { ensurePermission } from '../notify.js';
import { alertsOn } from '../cinemawatch.js';
import { openPickTitle } from '../components/picktitle.js';
import { openLogSheet } from '../components/log.js';
import { mountRing } from '../components/ring.js';

const FRONT_KEY = 'planner-front';
const KIND = { premiere: 'In Czech cinemas', release: 'Comes out', season: 'Starts' };

/** Short label on the card's stub. */
const stubDate = (w) => (w.date ? dayLabel(w.date) : 'No date yet');

/** `id`: the title to put in front (from a notification). */
export async function render(root, id = null) {
  if (id) sessionStorage.setItem(FRONT_KEY, id);
  setTopbar({ title: 'Planner', back: true, actions: `<button class="icon-btn" id="pl-settings" aria-label="Cinemas and prices">${icons.pin}</button><button class="icon-btn" id="pl-add" aria-label="Add to planner">${icons.plus}</button>` });
  let data = await planned();
  let ring = null;
  let gone = false;
  let rough = null; // rough ticket price, for the total

  const draw = (keep = sessionStorage.getItem(FRONT_KEY)) => {
    ring?.destroy();
    ring = null;
    const { next, done } = data;
    const start = Math.max(0, next.findIndex((x) => x.id === keep));
    root.innerHTML = `
      ${next.length ? `
        <div class="pl-road" id="pl-road" data-noswipe>${next.map((x, i) => roadStopHTML(x, i)).join('')}</div>
        <div class="wheel-wrap">
          <div class="wheel" id="ring" role="group" aria-label="Planned titles">${next.map(cardHTML).join('')}</div>
          ${next.length > 1 ? `<button class="icon-btn wheel-btn prev" id="ring-prev" aria-label="Previous">${icons.back}</button><button class="icon-btn wheel-btn next" id="ring-next" aria-label="Next">${icons.next}</button>` : ''}
        </div>
        <div id="pl-panel"></div>
        <div id="pl-total"></div>` : emptyState({
    icon: icons.ticket,
    title: 'Nothing planned yet',
    text: 'Add movies you want to see in the cinema, or seasons you\'re waiting for. You\'ll see when they come out, what to watch before, and showtimes at your cinemas.',
    action: `<button class="btn btn-primary" id="pl-first">${icons.plus} Add a movie</button>`,
  })}
      ${done.length ? `<details class="season pl-done"><summary><span class="season-name">Seen</span><span class="faint small">${done.length}</span></summary><ul class="pl-list">${done.map((x) => `
        <li><a href="#/${x.type}/${x.id}"><span class="lb-thumb">${thumb(x)}</span><span class="am-body"><b>${esc(x.title)}</b><span class="faint small">${esc([x.plan.season ? `Season ${x.plan.season}` : '', whenOf(x).date ? formatDate(whenOf(x).date) : ''].filter(Boolean).join(' · '))}</span></span></a><button class="icon-btn sm" data-unplan="${esc(x.id)}" aria-label="Remove">${icons.x}</button></li>`).join('')}</ul></details>` : ''}`;
    root.querySelector('#pl-first')?.addEventListener('click', openAdd);
    root.querySelectorAll('[data-unplan]').forEach((b) => {
      b.onclick = async () => { await unplan(done.find((x) => x.id === b.dataset.unplan)); reload(); };
    });
    if (!next.length) return;
    ring = mountRing(root.querySelector('#ring'), {
      count: next.length,
      start,
      onSettle: (i) => { haptic(8); front(i); },
      onOpen: (i) => { location.hash = `#/${next[i].type}/${next[i].id}`; },
    });
    root.querySelector('#ring-prev')?.addEventListener('click', () => ring.turn(-1));
    root.querySelector('#ring-next')?.addEventListener('click', () => ring.turn(1));
    root.querySelector('#pl-road').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) ring.go(Number(b.dataset.i)); };
    front(start);
    total();
  };

  const reload = async (keep) => {
    data = await planned();
    if (!gone) draw(keep);
  };

  // ---------- The title in front ----------

  function front(i) {
    const item = data.next[i];
    sessionStorage.setItem(FRONT_KEY, item.id);
    const road = root.querySelector('#pl-road');
    road.querySelectorAll('.pl-stop').forEach((s, k) => { s.classList.toggle('active', k === i); s.setAttribute('aria-pressed', String(k === i)); });
    const stop = road.children[i];
    road.scrollTo({ left: stop.offsetLeft - (road.clientWidth - stop.offsetWidth) / 2, behavior: 'smooth' });
    drawPanel(item);
  }

  function drawPanel(item) {
    const panel = root.querySelector('#pl-panel');
    const w = whenOf(item);
    const past = w.date && (w.time ? `${w.date}T${w.time}` : w.date) < (w.time ? `${todayISO()}T${new Date().toTimeString().slice(0, 5)}` : todayISO());
    const s = item.plan.showing;
    const facts = [
      item.plan.season ? `Season ${item.plan.season}` : '',
      item.type === 'movie' && item.runtime ? `${item.runtime} min` : '',
      w.kind === 'none' ? 'No date announced yet' : w.kind === 'showing' ? '' : `${past ? (item.type === 'movie' ? 'In cinemas since' : 'Out since') : KIND[w.kind]} ${formatDate(w.date)}`,
    ].filter(Boolean).join(' · ');
    const before = seeBefore(item, data.library);
    const left = before.filter((x) => !x.seen).length;
    panel.innerHTML = `
      <div class="pl-head">
        <h2 class="pl-title"><a href="#/${item.type}/${item.id}">${esc(item.title)}</a></h2>
        <p class="pl-facts">${esc(facts)}${w.date ? ` <span class="pl-count ${past ? 'past' : ''}">${esc(countdown(w.date))}</span>` : ''}</p>
      </div>
      <div class="pl-cols">
        ${item.type === 'movie' ? `<section class="card pl-ticket" id="pl-ticket">${ticketHTML(item, past)}</section>` : ''}
        <section class="card" id="pl-before">
          <h2 class="card-title">See before</h2>
          ${before.length ? `<p class="small faint">${left ? `${left} of ${before.length} left` : 'All seen, you\'re ready'}</p>
          <ul class="pl-list">${before.map((x) => `
            <li class="${x.seen ? 'seen' : ''}">
              <a href="${x.season ? `#/show/${esc(item.id)}` : esc(titleHref(x, x.own))}">
                <span class="lb-thumb">${thumb(x)}</span>
                <span class="am-body"><b>${esc(x.title)}</b><span class="faint small">${esc(x.note || [x.year, x.type === 'show' ? 'TV show' : ''].filter(Boolean).join(' · '))}</span></span>
              </a>
              ${x.seen ? `<span class="pl-seen" title="Seen">${icons.check}</span>` : ''}
              <button class="icon-btn sm" data-drop="${esc(x.id)}" aria-label="Not needed">${icons.x}</button>
            </li>`).join('')}</ul>` : `<p class="small faint">${item.type === 'movie' && item.sourceId?.startsWith('tmdb:') && !item.plan.infoAt ? 'Looking up the series…' : 'Nothing needed. Add a title if there\'s something you want to watch first.'}</p>`}
          <div class="btn-row">
            <button class="btn btn-sm" id="pl-before-add">${icons.plus} Add a title</button>
            ${hiddenCount(item) ? `<button class="btn btn-sm btn-ghost" id="pl-before-back">Bring back ${hiddenCount(item)} removed</button>` : ''}
          </div>
        </section>
      </div>
      <button class="btn btn-ghost btn-block" id="pl-remove">${icons.trash} Remove from planner</button>`;
    const $ = (sel) => panel.querySelector(sel);

    panel.querySelectorAll('[data-drop]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.drop;
        const mine = (item.plan.add || []).filter((x) => x.sourceId !== id);
        if (mine.length < (item.plan.add || []).length) await updatePlan(item, { add: mine });
        else await updatePlan(item, { hide: [...(item.plan.hide || []), id] });
        drawPanel(item);
      };
    });
    $('#pl-before-back')?.addEventListener('click', async () => { await updatePlan(item, { hide: null }); drawPanel(item); });
    $('#pl-before-add').onclick = async () => {
      await openPickTitle({
        title: 'See before',
        sub: `What do you want to watch before “${item.title}”?`,
        types: ['movie', 'show'],
        has: (r) => r.sourceId === item.sourceId || seeBefore(item, data.library).some((x) => x.sourceId === r.sourceId),
        onPick: async ({ type, sourceId, title, year, date, poster }) => {
          const hide = (item.plan.hide || []).filter((x) => x !== sourceId);
          const inSeries = (item.plan.series || []).some((x) => x.sourceId === sourceId);
          await updatePlan(item, { hide: hide.length ? hide : null, ...(inSeries && hide.length < (item.plan.hide || []).length ? {} : { add: [...(item.plan.add || []), { type, sourceId, title, year, date, poster }] }) });
        },
      });
      if (panel.isConnected && data.next[ring.index()] === item) drawPanel(item);
    };
    $('#pl-remove').onclick = async () => { await unplan(item); reload(); };
    bindTicket(item);
    if (item.type === 'movie' && !s) lookUp(item);
  }

  // ---------- Showing and price ----------

  function ticketHTML(item, past) {
    const s = item.plan.showing;
    if (!s) {
      return `<h2 class="card-title">Showtimes</h2>
        <p class="pl-status" id="pl-status">${myCinemas().length ? 'Checking your cinemas…' : 'Pick your cinemas to see when it\'s on and what a ticket costs.'}</p>
        <div class="btn-row"><button class="btn btn-primary btn-sm" id="pl-times">${myCinemas().length ? `${icons.clock} Showtimes` : `${icons.pin} Pick cinemas`}</button><button class="btn btn-sm" id="pl-own">${icons.edit} Type it in</button></div>`;
    }
    const time = s.at.slice(11, 16);
    return `<span class="mono-label">${esc([s.chain, s.name].filter(Boolean).join(' · ') || 'Your showing')}</span>
      <div class="pl-when"><b>${esc(dayLabel(s.at.slice(0, 10)))}</b>${time ? `<b class="pl-clock">${esc(time)}</b>` : ''}</div>
      <div class="pl-tags">${tagsHTML(s)}${s.price ? `<span class="pl-price">${s.price.source === 'list' ? 'from ' : s.price.source === 'usual' ? '~' : ''}${esc(czk(s.price.value))}</span>` : ''}</div>
      <div class="btn-row">
        ${past ? `<button class="btn btn-primary btn-sm" id="pl-log">${icons.check} I saw it</button>` : s.url ? `<a class="btn btn-primary btn-sm" href="${esc(s.url)}" target="_blank" rel="noopener">${icons.ticket} Buy tickets</a>` : ''}
        <button class="btn btn-sm" id="pl-times">${icons.edit} Change</button>
      </div>`;
  }

  function bindTicket(item) {
    const box = root.querySelector('#pl-ticket');
    if (!box) return;
    const on = (sel, fn) => box.querySelector(sel)?.addEventListener('click', fn);
    on('#pl-times', async () => {
      if (!item.plan.showing && !myCinemas().length) { await openCinemas(); reload(item.id); return; }
      const own = item.plan.showing?.own ? await openOwnShowing(item) : await openShowings(item);
      if (own) reload(item.id);
    });
    on('#pl-own', async () => { if (await openOwnShowing(item)) reload(item.id); });
    on('#pl-log', async () => { if ((await openLogSheet(item)) === 'saved') reload(); });
  }

  /** Is it on the programme already? */
  async function lookUp(item) {
    if (!myCinemas().length) return;
    const { showings, failed } = await showingsOf(item);
    const el = root.querySelector('#pl-status');
    if (!el || data.next[ring?.index()] !== item) return;
    if (showings.length) {
      const first = showings[0];
      const places = new Set(showings.map((s) => s.cinema)).size;
      const cheapest = showings.filter((s) => s.price).sort((a, b) => a.price.value - b.price.value)[0]?.price;
      el.innerHTML = `<b>${showings.length} showing${showings.length === 1 ? '' : 's'}</b>${places > 1 ? ` at ${places} cinemas` : ` at ${esc(first.chain)} ${esc(first.name)}`}, first ${esc(dayLabel(first.at.slice(0, 10)))} ${esc(first.at.slice(11))}${cheapest ? `. Tickets ${cheapest.source === 'list' ? 'from' : 'about'} ${esc(czk(cheapest.value))}` : ''}.`;
      root.querySelector('#pl-ticket').classList.add('on-sale');
    } else {
      el.textContent = failed ? 'The showtimes couldn\'t be loaded right now.' : `Not on the programme at your cinemas yet.${alertsOn() ? ' You\'ll be told when it is.' : ''}`;
    }
  }

  /**
   * Tickets per month: picked showings with their price, the rest roughly.
   * Every month with a movie still to see is listed, also without a price;
   * ones you've seen count along in those months and in this one.
   */
  async function total() {
    rough ??= await roughPrice();
    const box = root.querySelector('#pl-total');
    if (!box) return;
    const months = new Map();
    const count = (x, todo) => {
      const key = whenOf(x).date.slice(0, 7);
      if (!todo && !months.has(key) && key !== todayISO().slice(0, 7)) return;
      const price = x.plan.showing?.price || rough;
      const m = months.get(key) || { n: 0, sum: 0, unpriced: 0 };
      months.set(key, { n: m.n + 1, sum: m.sum + (price?.value || 0), unpriced: m.unpriced + (price ? 0 : 1) });
    };
    const movies = (list) => list.filter((x) => x.type === 'movie');
    movies(data.next).forEach((x) => count(x, true));
    movies(data.done).forEach((x) => count(x, false));
    const rows = [...months].sort((a, b) => (a[0] || '9').localeCompare(b[0] || '9'));
    const name = (key) => (key ? parseISODate(`${key}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'No date yet');
    box.innerHTML = rows.length ? `
      <section class="card"><h2 class="card-title">Tickets by month</h2>
        <dl class="facts">${rows.map(([k, m]) => `<dt>${esc(name(k))}</dt><dd>${m.n} movie${m.n === 1 ? '' : 's'}${m.sum ? ` · ${m.unpriced ? 'at least' : 'about'} ${esc(czk(m.sum))}` : ''}</dd>`).join('')}</dl>
        ${rows.some(([, m]) => m.unpriced) ? `<p class="small faint">Some movies have no price yet. Enter what you usually pay to see the cost.</p><button class="btn btn-sm" id="pl-usual">${icons.ticket} Ticket prices</button>` : ''}
      </section>` : '';
    box.querySelector('#pl-usual')?.addEventListener('click', async () => { await openPrices(); rough = null; if (!gone) total(); });
  }

  // ---------- Adding ----------

  async function openAdd() {
    let last = null;
    let upcoming = null;
    await openPickTitle({
      title: 'Add to planner',
      sub: 'Movies for the cinema, or shows with a new season on the way.',
      types: ['movie', 'show'],
      suggest: () => (upcoming ||= upcomingMovies()),
      suggestLabel: 'Coming to Czech cinemas',
      has: (r) => Boolean(data.library.get(r.sourceId)?.plan),
      allowed: checkCanPlan,
      onPick: async (r) => {
        try {
          const item = await db.findBySource(r.type === 'movie' ? 'movies' : 'shows', r.sourceId) || (r.type === 'movie' ? await addFromSearch(r) : await loadTitle('show', r.sourceId));
          if (await planIt(item)) { last = item.id; data = await planned(); }
        } catch (err) { toast(err.message); }
      },
    });
    if (last && !gone) reload(last);
  }

  document.getElementById('pl-add').onclick = openAdd;
  document.getElementById('pl-settings').onclick = async () => {
    const what = await openSheet((sheet, close) => {
      sheet.insertAdjacentHTML('beforeend', `<h2>Planner</h2><div class="menu">
        <button class="menu-item" data-a="cinemas">${icons.pin}<span>My cinemas</span></button>
        <button class="menu-item" data-a="prices">${icons.ticket}<span>Ticket prices</span></button></div>
        <label class="check pl-alerts"><input type="checkbox" id="pl-alerts" ${alertsOn() ? 'checked' : ''}><span><b>Tell me when showtimes are out</b><br><small class="faint">When a planned movie first appears at your cinemas</small></span></label>`);
      sheet.querySelector('#pl-alerts').onchange = (e) => { savePlannerPrefs({ alerts: e.target.checked }); if (e.target.checked) ensurePermission(); };
      sheet.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => close(b.dataset.a); });
    });
    if (!what) return;
    await (what === 'cinemas' ? openCinemas() : openPrices());
    rough = null;
    if (!gone) draw();
  };
  const onChange = () => reload();
  window.addEventListener('planner-changed', onChange);

  draw();

  // Czech premieres and the series, for titles that don't have them yet
  (async () => {
    let found = false;
    for (const x of data.next.filter((y) => y.type === 'movie')) {
      if (gone) return;
      try { found = await enrich(x) || found; } catch { /* offline */ }
    }
    if (found && !gone && !document.querySelector('.sheet-backdrop')) reload();
  })();

  return () => {
    gone = true;
    ring?.destroy();
    window.removeEventListener('planner-changed', onChange);
  };
}

const thumb = (x) => (x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy">` : icons[x.type === 'show' ? 'tv' : 'film']);

function cardHTML(item) {
  const w = whenOf(item);
  return `
    <a class="wheel-card" href="#/${item.type}/${item.id}" draggable="false" aria-label="${esc(item.title)}">
      <span class="wheel-poster">${item.poster ? `<img src="${esc(item.poster)}" alt="" draggable="false">` : placeholderPosterHTML(item.title, item.year)}${item.plan.season ? `<span class="wheel-season">Season ${item.plan.season}</span>` : ''}</span>
      <span class="wheel-stub"><b>${esc(stubDate(w))}</b>${w.time ? `<span>${esc(w.time)}</span>` : ''}</span>
    </a>`;
}

function roadStopHTML(item, i) {
  const w = whenOf(item);
  return `<button class="pl-stop ${item.plan.showing ? 'booked' : ''}" data-i="${i}" title="${esc(item.title)}"><i></i><span>${esc(w.date ? formatDate(w.date, { day: 'numeric', month: 'short' }) : 'TBA')}</span></button>`;
}
