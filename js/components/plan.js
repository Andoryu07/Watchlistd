// Everything around the cinema planner outside its own page: the strip on
// title pages, the question after adding to the watchlist, and the sheets
// for picking a season, a showing, your cinemas and your ticket prices.

import { openSheet, toast, icons } from '../ui.js';
import { esc, formatDate, todayISO, parseISODate } from '../utils.js';
import { haptic } from '../motion.js';
import { plannerPrefs, savePlannerPrefs } from '../lists.js';
import { canPlan, checkCanPlan, addPlan, removePlan, updatePlan, plannableSeasons, whenOf } from '../planner.js';
import { allCinemas, myCinemas, showingsOf, LANGS, FORMATS, USUAL, czk } from '../cinema.js';
import { isUnreleased, ensurePermission } from '../notify.js';

/** "Thu 17 Dec" (with the year if it isn't this one). */
export const dayLabel = (date) => formatDate(date, { weekday: 'short', day: 'numeric', month: 'short', year: parseISODate(date).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });

// ---------- On title pages ----------

export function planStripHTML(item) {
  if (!canPlan(item)) return '<div id="plan-strip"></div>';
  const on = Boolean(item.plan);
  const when = on ? whenOf(item) : null;
  return `
    <div class="release-strip plan-strip ${on ? 'on' : ''}" id="plan-strip">
      <div class="rs-when">${icons.ticket}<span>${on ? `<b>On your planner</b>${item.plan.season ? ` · season ${item.plan.season}` : ''}${when.kind === 'showing' ? ` · ${esc(dayLabel(when.date))} ${esc(when.time)}` : ''}` : 'Cinema planner'}</span></div>
      ${on ? `<a class="btn btn-sm rs-btn" href="#/planner">Open</a>` : `<button class="btn btn-sm rs-btn" id="plan-btn">${icons.plus}<span>Plan it</span></button>`}
    </div>`;
}

export function bindPlanStrip(root, item) {
  const btn = root.querySelector('#plan-btn');
  if (!btn) {
    // Out elsewhere, but maybe not in Czech cinemas yet
    if (!canPlan(item)) checkCanPlan(item).then((ok) => { if (ok) redrawPlanStrip(root, item); });
    return;
  }
  btn.onclick = async () => {
    if (await planIt(item)) redrawPlanStrip(root, item);
  };
}

export function redrawPlanStrip(root, item) {
  const old = root.querySelector('#plan-strip');
  if (!old) return;
  old.outerHTML = planStripHTML(item);
  bindPlanStrip(root, item);
}

/** Put a saved title or a preview on the planner, asking which season if needed. Resolves true when added. */
export async function planIt(item) {
  let season = null;
  if (!await checkCanPlan(item)) { toast(item.type === 'movie' ? 'It came out more than a month ago' : 'This show has ended'); return false; }
  if (item.type === 'show') {
    const seasons = plannableSeasons(item);
    if (!seasons.length) { toast('No season left to plan'); return false; }
    season = seasons.length === 1 ? seasons[0].number : await pickSeason(item, seasons);
    if (!season) return false;
  }
  await addPlan(item, { season });
  haptic();
  toast(season ? `Season ${season} is on your planner` : 'Added to your planner');
  return true;
}

function pickSeason(show, seasons) {
  return openSheet((sheet, close) => {
    sheet.insertAdjacentHTML('beforeend', `
      <h2>Which season?</h2>
      <p class="sheet-sub">${esc(show.title)}</p>
      <div class="menu follow-menu">${[...seasons].reverse().map((s) => `
        <button class="menu-item" data-s="${s.number}">${icons.tv}<span>Season ${s.number}<small class="faint">${s.date ? (s.date > todayISO() ? `Starts ${esc(formatDate(s.date))}` : `Out since ${esc(formatDate(s.date))}`) : 'Not announced yet'}</small></span></button>`).join('')}
      </div>`);
    sheet.querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => close(Number(b.dataset.s)); });
  });
}

/** After an unreleased movie went on the watchlist: also plan the cinema? Resolves true when added. */
export async function offerPlan(movie) {
  if (movie.type !== 'movie' || movie.plan || !movie.sourceId || !isUnreleased(movie)) return false;
  document.getElementById('toast').classList.remove('show'); // "Added to watchlist" would cover the question, which says so too
  const yes = await openSheet((sheet, close) => {
    sheet.insertAdjacentHTML('beforeend', `
      <h2>Seeing it in the cinema?</h2>
      <p class="sheet-sub">“${esc(movie.title)}” is on your watchlist and ${movie.releaseDate ? `comes out ${esc(formatDate(movie.releaseDate))}` : 'has no release date yet'}. Put it on your cinema planner too?</p>
      <div class="btn-row">
        <button class="btn" data-act="no">Not this one</button>
        <button class="btn btn-primary" data-act="yes">${icons.ticket} Plan it</button>
      </div>`);
    sheet.querySelector('[data-act="no"]').onclick = () => close(false);
    sheet.querySelector('[data-act="yes"]').onclick = () => close(true);
  });
  if (!yes) return false;
  await addPlan(movie);
  haptic();
  toast('Added to your planner');
  return true;
}

// ---------- Showings ----------

const tags = (s) => [LANGS[s.lang], ...s.formats.map((f) => FORMATS[f])].filter(Boolean);
export const tagsHTML = (s) => tags(s).map((t) => `<span class="pl-tag">${esc(t)}</span>`).join('');

/** Pick a showing at one of your cinemas, or type one in. Resolves true when it changed. */
export function openShowings(movie) {
  return openSheet(async (sheet, close) => {
    sheet.classList.add('pl-sheet');
    const state = { day: null, cinema: '', lang: '' };
    const pick = async (showing) => {
      await updatePlan(movie, { showing });
      haptic();
      toast(showing ? 'Showing saved' : 'Showing removed');
      close(true);
    };
    const head = `<div class="sheet-handle"></div><h2>Showtimes</h2><p class="sheet-sub">${esc(movie.title)}</p>`;
    const foot = `<div class="btn-row pl-foot"><button class="btn" id="sh-cinemas">${icons.pin} My cinemas</button><button class="btn" id="sh-own">${icons.edit} Type it in</button></div>
      ${movie.plan.showing ? '<button class="btn btn-ghost btn-block" id="sh-clear">Remove the picked showing</button>' : ''}`;
    const bindFoot = () => {
      sheet.querySelector('#sh-cinemas').onclick = async () => { close(false); await openCinemas(); openShowings(movie).then((r) => r && window.dispatchEvent(new Event('planner-changed'))); };
      sheet.querySelector('#sh-own').onclick = async () => { close(false); if (await openOwnShowing(movie)) window.dispatchEvent(new Event('planner-changed')); };
      sheet.querySelector('#sh-clear')?.addEventListener('click', () => pick(null));
    };
    const message = (html) => { sheet.innerHTML = `${head}<p class="hint">${html}</p>${foot}`; bindFoot(); };

    if (!myCinemas().length) { message('Pick the cinemas you go to, and their showtimes appear here.'); return; }
    sheet.innerHTML = `${head}<p class="hint">Loading showtimes…</p>`;
    const { showings, failed } = await showingsOf(movie);
    if (!sheet.isConnected) return;
    if (!showings.length) {
      message(failed ? 'The showtimes couldn\'t be loaded. Check your connection and try again.' : `Not on the programme of ${esc(myCinemas().map((c) => `${c.chain} ${c.name}`).join(', '))} yet. Cinemas usually publish showtimes a week or two ahead.`);
      return;
    }
    const days = [...new Set(showings.map((s) => s.at.slice(0, 10)))];
    const cinemas = [...new Map(showings.map((s) => [s.cinema, `${s.chain} ${s.name}`]))];
    const langs = [...new Set(showings.map((s) => s.lang))].filter((l) => LANGS[l]);
    state.day = days.includes(movie.plan.showing?.at.slice(0, 10)) ? movie.plan.showing.at.slice(0, 10) : days[0];

    const chip = (key, value, label) => `<button class="chip ${state[key] === value ? 'active' : ''}" data-k="${key}" data-v="${esc(value)}">${esc(label)}</button>`;
    const paint = () => {
      const scroll = sheet.querySelector('.pl-days')?.scrollLeft || 0;
      const list = showings.filter((s) => s.at.startsWith(state.day) && (!state.cinema || s.cinema === state.cinema) && (!state.lang || s.lang === state.lang));
      const groups = new Map();
      for (const s of list) groups.set(s.cinema, [...(groups.get(s.cinema) || []), s]);
      sheet.innerHTML = `${head}
        <div class="pl-days" data-noswipe>${days.map((d) => `<button class="pl-day ${d === state.day ? 'active' : ''}" data-k="day" data-v="${d}"><span>${d === todayISO() ? 'Today' : esc(formatDate(d, { weekday: 'short' }))}</span><b>${parseISODate(d).getDate()}</b><span>${esc(formatDate(d, { month: 'short' }))}</span></button>`).join('')}</div>
        ${cinemas.length > 1 ? `<div class="chips">${chip('cinema', '', 'All cinemas')}${cinemas.map(([id, name]) => chip('cinema', id, name)).join('')}</div>` : ''}
        ${langs.length > 1 ? `<div class="chips">${chip('lang', '', 'Any language')}${langs.map((l) => chip('lang', l, LANGS[l])).join('')}</div>` : ''}
        ${[...groups.values()].map((g) => `
          <p class="mono-label pl-where">${esc(g[0].chain)} · ${esc(g[0].name)}</p>
          <ul class="pl-times">${g.map((s) => `
            <li><button class="pl-time ${movie.plan.showing?.id === s.id && movie.plan.showing?.cinema === s.cinema ? 'active' : ''}" data-i="${showings.indexOf(s)}">
              <b>${s.at.slice(11)}</b><span class="pl-tags">${tagsHTML(s)}</span>${s.price ? `<span class="pl-price">${s.price.source === 'list' ? 'from ' : '~'}${esc(czk(s.price.value))}</span>` : ''}</button></li>`).join('')}</ul>`).join('') || '<p class="hint">Nothing on this day with these filters.</p>'}
        ${failed ? '<p class="small warn">One of your cinemas couldn\'t be loaded.</p>' : ''}
        ${foot}`;
      sheet.querySelector('.pl-days').scrollLeft = scroll;
      sheet.querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => { state[b.dataset.k] = b.dataset.v; paint(); }; });
      sheet.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => pick(showings[Number(b.dataset.i)]); });
      bindFoot();
    };
    paint();
    sheet.querySelector('.pl-day.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
}

/** A showing typed in by hand (another cinema, or before the programme is out). */
export function openOwnShowing(movie) {
  return openSheet((sheet, close) => {
    const now = movie.plan.showing;
    sheet.insertAdjacentHTML('beforeend', `
      <h2>When are you going?</h2>
      <p class="sheet-sub">${esc(movie.title)}</p>
      <div class="field-row">
        <div class="field"><label for="os-date">Date</label><input type="date" id="os-date" value="${esc(now?.at.slice(0, 10) || whenOf(movie).date || todayISO())}"></div>
        <div class="field time-field"><label for="os-time">Time</label><input type="time" id="os-time" value="${esc(now?.at.slice(11, 16) || '')}"></div>
      </div>
      <div class="field"><label for="os-name">Cinema</label><input type="text" id="os-name" maxlength="60" placeholder="Optional" value="${esc(now?.name || '')}"></div>
      <div class="field"><label for="os-price">Ticket price (Kč)</label><input type="number" id="os-price" inputmode="numeric" min="0" max="9999" placeholder="Optional" value="${now?.price?.value ?? ''}"></div>
      <button class="btn btn-primary btn-block" id="os-save">Save</button>`);
    const $ = (s) => sheet.querySelector(s);
    $('#os-save').onclick = async () => {
      const date = $('#os-date').value;
      if (!date) { $('#os-date').focus(); return; }
      const price = Math.round(Number($('#os-price').value));
      const time = $('#os-time').value;
      await updatePlan(movie, { showing: { own: true, at: time ? `${date}T${time}` : date, name: $('#os-name').value.trim(), lang: '', formats: [], price: price > 0 ? { value: price, source: 'own' } : null } });
      haptic();
      toast('Showing saved');
      close(true);
    };
  }).then(Boolean);
}

// ---------- Your cinemas and prices ----------

/** Tick the cinemas you go to. Resolves when closed. */
export function openCinemas() {
  return openSheet(async (sheet) => {
    const head = '<div class="sheet-handle"></div><h2>My cinemas</h2><p class="sheet-sub">Showtimes come from the ones you tick.</p>';
    sheet.innerHTML = `${head}<p class="hint">Loading…</p>`;
    let all;
    try { all = await allCinemas(); } catch (err) { sheet.innerHTML = `${head}<p class="hint error">${esc(err.message)}</p>`; return; }
    const chains = [...new Set(all.map((c) => c.chain))];
    const picked = new Set(myCinemas().map((c) => c.id));
    sheet.innerHTML = `${head}${chains.map((chain) => `
      <p class="mono-label pl-where">${esc(chain)}</p>
      <div class="atl-lists">${all.filter((c) => c.chain === chain).sort((a, b) => a.name.localeCompare(b.name, 'cs')).map((c) => `
        <label class="check atl-item"><input type="checkbox" data-id="${esc(c.id)}" ${picked.has(c.id) ? 'checked' : ''}><span class="atl-name">${esc(c.name)}</span></label>`).join('')}</div>`).join('')}
      <button class="btn btn-block" id="cn-prices">${icons.ticket} Ticket prices</button>`;
    sheet.querySelectorAll('[data-id]').forEach((box) => {
      box.onchange = () => {
        if (box.checked) picked.add(box.dataset.id); else picked.delete(box.dataset.id);
        if (box.checked) ensurePermission(); // for "showtimes are out"
        savePlannerPrefs({ cinemas: all.filter((c) => picked.has(c.id)).map(({ id, chain, name }) => ({ id, chain, name })) });
      };
    });
    sheet.querySelector('#cn-prices').onclick = () => openPrices();
  });
}

/** What tickets cost you. */
export function openPrices() {
  return openSheet((sheet) => {
    sheet.classList.add('pl-sheet-prices');
    const prefs = plannerPrefs();
    const box = (key, label, note) => `<label class="check atl-item"><input type="checkbox" data-pref="${key}" ${prefs[key] ? 'checked' : ''}><span class="atl-name">${label}<br><small class="faint">${note}</small></span></label>`;
    sheet.insertAdjacentHTML('beforeend', `
      <h2>Ticket prices</h2>
      <p class="mono-label pl-where">CineStar</p>
      <p class="small faint">Taken from each cinema's own price list, for the cheapest seat in the hall. Tell the app which prices apply to you:</p>
      <div class="atl-lists">
        ${box('reduced', 'Reduced price', 'Student, child up to 12, 60+ or disability card')}
        ${box('club', 'CineStar Club member', '20 Kč off each ticket')}
        ${box('inApp', 'I buy in the CineStar app', 'Cheaper than on the web or at the cinema')}
      </div>
      <p class="mono-label pl-where">Cinema City</p>
      <p class="small faint">Cinema City only shows prices while you're buying, so enter what you usually pay. Leave the rest empty.</p>
      <div class="pl-usual">${Object.entries(USUAL).map(([k, label]) => `<label class="field"><span class="label">${label}</span><input type="number" data-usual="${k}" inputmode="numeric" min="0" max="9999" placeholder="Kč" value="${prefs.usual?.[k] || ''}"></label>`).join('')}</div>`);
    sheet.querySelectorAll('[data-pref]').forEach((b) => { b.onchange = () => savePlannerPrefs({ [b.dataset.pref]: b.checked }); });
    sheet.querySelectorAll('[data-usual]').forEach((i) => {
      i.onchange = () => {
        const usual = { ...plannerPrefs().usual };
        const v = Math.round(Number(i.value));
        if (v > 0) usual[i.dataset.usual] = v; else delete usual[i.dataset.usual];
        savePlannerPrefs({ usual });
      };
    });
  });
}

/** Take a title off the planner (its watchlist, rating and so on stay). */
export async function unplan(item) {
  await removePlan(item);
  toast('Removed from your planner');
}
