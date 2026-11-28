import { setTopbar, icons, emptyState, toast, openSheet } from '../ui.js';
import { esc, average, formatDate, todayISO } from '../utils.js';
import * as db from '../db.js';
import { createRatingInput, scoreHTML } from '../components/rating.js';
import {
  heroHTML, overviewHTML, clampOverview, toggleButtonsHTML, bindToggles, syncToggles,
  reviewCardHTML, bindReview, openMoreMenu, updateHeroRing, updatePublic, backgroundRefresh, compareHTML,
  factsHTML, trailerHTML, castHTML, recsHTML, bindRecs,
} from '../components/detail.js';
import { refreshShow, addFromSearch } from '../media.js';
import { renderGraph } from '../components/graph.js';
import { mountDiarySection } from '../components/log.js';
import { pop, haptic } from '../motion.js';

const isSeen = (e) => e.watched || e.rating !== null;
const epCode = (s, e) => `S${String(s).padStart(2, '0')}E${String(e).padStart(2, '0')}`;

export async function render(root, id) {
  const [show, allShows] = await Promise.all([db.get('shows', id), db.getAll('shows')]);
  const library = new Map(allShows.filter((x) => x.sourceId).map((x) => [x.sourceId, x]));
  if (!show) {
    setTopbar({ title: 'Not found', back: true });
    root.innerHTML = emptyState({ icon: icons.tv, title: 'Show not found', text: 'It may have been deleted.' });
    return;
  }

  setTopbar({ title: show.title, back: true, overlay: true, actions: `<button class="icon-btn" id="more" aria-label="More">${icons.more}</button>` });

  const openSeasons = new Set(JSON.parse(sessionStorage.getItem(`open-seasons-${id}`) || '[]'));
  const saveOpen = () => sessionStorage.setItem(`open-seasons-${id}`, JSON.stringify([...openSeasons]));
  const save = () => db.put('shows', show);

  const years = show.year ? (show.endYear && show.endYear !== show.year ? `${show.year}–${show.endYear}` : `${show.year}${show.endYear ? '' : '–'}`) : '';
  const epCount = show.seasons.reduce((n, s) => n + s.episodes.length, 0);
  const meta = [
    years,
    show.network,
    show.status,
    show.seasons.length ? `${show.seasons.length} season${show.seasons.length === 1 ? '' : 's'}, ${epCount} episodes` : '',
  ].filter(Boolean).map(esc).join(' · ');

  root.innerHTML = `
    ${heroHTML(show, meta)}
    <div class="detail-grid">
      <aside class="detail-side">
        ${toggleButtonsHTML(show)}
        ${overviewHTML(show)}
        <section class="card">
          <h2 class="card-title">Your show score</h2>
          <div id="rating"></div>
          <div id="compare"></div>
          <div class="ep-summary" id="ep-summary"></div>
          <div class="progress" id="ep-progress" hidden><i></i></div>
        </section>
        ${trailerHTML(show)}
        ${factsHTML(show)}
      </aside>
      <div class="detail-main">
        <div id="graph-slot"></div>
        ${reviewCardHTML(show)}
        ${castHTML(show)}
        <div id="diary-anchor"></div>
        <div class="section-head">
          <h2 class="section-title">Episodes</h2>
        </div>
        <div id="seasons"></div>
      </div>
    </div>
    ${recsHTML(show, library)}`;

  clampOverview(root);
  bindToggles(root, show, 'shows');
  const flushReview = bindReview(root, show, 'shows');

  root.querySelector('#rating').appendChild(createRatingInput({
    value: show.rating,
    label: 'Show score',
    onChange: async (value) => {
      show.rating = value;
      if (value !== null) show.watched = true;
      if (value !== null && show.watchlist) {
        show.watchlist = false;
        toast('Rated and removed from watchlist');
      }
      await save();
      syncToggles(root, show);
      updateHeroRing(root, value);
      updatePublic(root, show);
    },
  }));

  const source = show.publicRating?.source || (show.sourceId?.startsWith('tvmaze') ? 'TVmaze' : 'TMDB');

  // ---------- Summary ----------
  function drawSummary() {
    const all = show.seasons.flatMap((s) => s.episodes);
    const rated = all.filter((e) => e.rating !== null);
    const seen = all.filter(isSeen).length;
    const avg = average(rated.map((e) => e.rating));
    const pubAvg = average(all.map((e) => e.public ?? null));
    root.querySelector('#ep-summary').innerHTML = all.length ? `
      <div><span class="label">Your avg</span><div class="big">${scoreHTML(avg)}</div></div>
      ${pubAvg !== null ? `<div><span class="label">${esc(source)} avg</span><div class="big">${scoreHTML(pubAvg)}</div></div>` : ''}
      <div><span class="label">Rated</span><div class="big">${rated.length}<span class="faint">/${all.length}</span></div></div>
      <div><span class="label">Watched</span><div class="big">${seen}<span class="faint">/${all.length}</span></div></div>` : '';
    const bar = root.querySelector('#ep-progress');
    bar.hidden = !all.length;
    bar.querySelector('i').style.width = all.length ? `${(seen / all.length) * 100}%` : '0%';
  }

  // ---------- Seasons & episodes ----------
  const seasonsEl = root.querySelector('#seasons');

  function seasonHTML(season) {
    const seen = season.episodes.filter(isSeen).length;
    const avg = average(season.episodes.map((e) => e.rating));
    const done = seen === season.episodes.length && seen > 0;
    return `
      <details class="season" data-season="${season.number}" ${openSeasons.has(season.number) ? 'open' : ''}>
        <summary>
          <span class="season-name">Season ${season.number}</span>
          <span class="season-meta faint small">${seen}/${season.episodes.length}</span>
          <span class="season-bar"><i style="width:${season.episodes.length ? (seen / season.episodes.length) * 100 : 0}%"></i></span>
          ${scoreHTML(avg)}
          <svg class="chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>
        </summary>
        <div class="season-actions">
          <button class="btn btn-sm" data-season-all="${season.number}">${icons.check} ${done ? 'Unmark all' : 'Mark all watched'}</button>
        </div>
        <ul class="episodes">
          ${season.episodes.map((e) => episodeRow(season, e)).join('')}
        </ul>
      </details>`;
  }

  function episodeRow(season, e) {
    const future = e.airdate && e.airdate > todayISO();
    return `
      <li class="episode ${isSeen(e) ? 'seen' : ''} ${future ? 'future' : ''}" data-s="${season.number}" data-e="${e.number}">
        <span class="ep-num">${e.number}</span>
        <div class="ep-body">
          <div class="ep-title">${esc(e.title || `Episode ${e.number}`)}</div>
          <div class="ep-date faint small">${[e.airdate ? (future ? 'Airs ' : '') + formatDate(e.airdate) : '', e.runtime ? `${e.runtime} min` : ''].filter(Boolean).join(' · ')}${e.note ? ` · ${icons.text}` : ''}</div>
        </div>
        ${e.public !== null && e.public !== undefined ? `<span class="ep-public" title="${esc(source)} rating">${icons.star}${e.public.toFixed(1)}</span>` : ''}
        ${scoreHTML(e.rating)}
        <button class="ep-check" data-check aria-label="Toggle watched">${icons.check}</button>
      </li>`;
  }

  function drawSeasons() {
    seasonsEl.innerHTML = show.seasons.length
      ? show.seasons.map(seasonHTML).join('')
      : `<p class="hint">No episodes yet.${show.sourceId ? ' Use “Refresh episodes” from the ⋮ menu.' : ' Add a season from the ⋮ menu.'}</p>`;
  }

  function drawGraph() {
    renderGraph(root.querySelector('#graph-slot'), show, {
      publicLabel: source,
      onPick: (s, e) => {
        const found = findEp(s, e);
        if (found.ep) openEpisode(found.season, found.ep);
      },
    });
  }

  function changed() {
    drawSummary();
    drawSeasons();
    drawGraph();
  }

  const findEp = (s, e) => {
    const season = show.seasons.find((x) => x.number === s);
    return { season, ep: season?.episodes.find((x) => x.number === e) };
  };

  seasonsEl.addEventListener('toggle', (e) => {
    const d = e.target.closest('details.season');
    if (!d) return;
    const n = Number(d.dataset.season);
    d.open ? openSeasons.add(n) : openSeasons.delete(n);
    saveOpen();
  }, true);

  seasonsEl.addEventListener('click', async (e) => {
    const allBtn = e.target.closest('[data-season-all]');
    if (allBtn) {
      const season = show.seasons.find((s) => s.number === Number(allBtn.dataset.seasonAll));
      const markAll = !season.episodes.every(isSeen);
      const today = todayISO();
      season.episodes.forEach((ep) => {
        ep.watched = markAll;
        if (markAll && !ep.watchedAt) ep.watchedAt = today;
        if (!markAll) ep.watchedAt = null;
      });
      await save();
      changed();
      return;
    }
    const row = e.target.closest('.episode');
    if (!row) return;
    const { season, ep } = findEp(Number(row.dataset.s), Number(row.dataset.e));
    if (!ep) return;
    if (e.target.closest('[data-check]')) {
      ep.watched = !isSeen(ep);
      if (!ep.watched) ep.rating = null;
      ep.watchedAt = ep.watched ? (ep.watchedAt || todayISO()) : null;
      await save();
      changed();
      haptic();
      if (ep.watched) pop(seasonsEl.querySelector(`.episode[data-s="${season.number}"][data-e="${ep.number}"] .ep-check`));
    } else {
      openEpisode(season, ep);
    }
  });

  function openEpisode(season, ep) {
    openSheet((sheet, close) => {
      sheet.insertAdjacentHTML('beforeend', `
        ${ep.still ? `<div class="ep-still"><img src="${esc(ep.still)}" alt=""></div>` : ''}
        <h2>${esc(ep.title || `Episode ${ep.number}`)}</h2>
        <p class="sheet-sub">${[epCode(season.number, ep.number), ep.airdate ? formatDate(ep.airdate) : '', ep.runtime ? `${ep.runtime} min` : ''].filter(Boolean).join(' · ')}</p>
        ${ep.overview ? `<p class="ep-overview">${esc(ep.overview)}</p>` : ''}
        <div class="field"><span class="label">Your rating</span><div id="ep-rating"></div><div id="ep-compare"></div></div>
        <label class="check"><input type="checkbox" id="ep-watched"> Watched</label>
        <div class="field" id="ep-date-field"><label for="ep-date">Watched on</label><input type="date" id="ep-date"></div>
        <div class="field"><label for="ep-note">Note</label><textarea id="ep-note" placeholder="Thoughts on this episode"></textarea></div>
        <div class="field"><label for="ep-title">Episode title</label><input type="text" id="ep-title"></div>
        <button class="btn btn-primary btn-block" id="ep-save">Save</button>`);

      const $ = (s) => sheet.querySelector(s);
      let rating = ep.rating;
      const watched = $('#ep-watched');
      const dateField = $('#ep-date-field');
      watched.checked = isSeen(ep);
      $('#ep-date').value = ep.watchedAt || todayISO();
      $('#ep-note').value = ep.note || '';
      $('#ep-title').value = ep.title || '';
      dateField.hidden = !watched.checked;
      watched.onchange = () => { dateField.hidden = !watched.checked; };

      const drawCompare = () => { $('#ep-compare').innerHTML = compareHTML(ep.public, rating, source, ep.publicVotes); };
      $('#ep-rating').appendChild(createRatingInput({
        value: rating,
        label: 'Episode rating',
        onChange: (v) => {
          rating = v;
          if (v !== null) { watched.checked = true; dateField.hidden = false; }
          drawCompare();
        },
      }));
      drawCompare();
      const ov = $('.ep-overview');
      if (ov) {
        ov.classList.add('clamped');
        ov.onclick = () => ov.classList.toggle('clamped');
      }

      $('#ep-save').onclick = async () => {
        ep.rating = rating;
        ep.watched = watched.checked || rating !== null;
        ep.watchedAt = ep.watched ? ($('#ep-date').value || todayISO()) : null;
        ep.note = $('#ep-note').value.trim();
        ep.title = $('#ep-title').value.trim();
        if (ep.watched && !show.watched) show.watched = true;
        await save();
        close();
        changed();
        syncToggles(root, show);
      };
    });
  }

  // ---------- Menu ----------
  const extra = [];
  if (show.sourceId) {
    extra.push({
      label: 'Refresh episodes', icon: icons.refresh,
      run: async () => {
        toast('Checking for new episodes…');
        try {
          const added = await refreshShow(show);
          toast(added ? `${added} new episode${added === 1 ? '' : 's'} added` : 'Already up to date');
          render(root, id);
        } catch (err) { toast(err.message); }
      },
    });
  }
  extra.push({ label: 'Add a season', icon: icons.plus, run: () => addSeason() });

  function addSeason() {
    openSheet((sheet, close) => {
      const next = (show.seasons.at(-1)?.number || 0) + 1;
      sheet.insertAdjacentHTML('beforeend', `
        <h2>Add season ${next}</h2>
        <div class="field"><label for="s-count">Number of episodes</label><input id="s-count" type="number" inputmode="numeric" min="1" max="999" value="10"></div>
        <button class="btn btn-primary btn-block" id="s-save">Add</button>`);
      sheet.querySelector('#s-save').onclick = async () => {
        const count = Math.min(999, Math.max(1, Number(sheet.querySelector('#s-count').value) || 0));
        show.seasons.push({
          number: next,
          episodes: Array.from({ length: count }, (_, i) => ({ number: i + 1, title: '', airdate: '', rating: null, watched: false, watchedAt: null })),
        });
        await save();
        close();
        render(root, id);
      };
    });
  }

  document.getElementById('more').onclick = async () => {
    if ((await openMoreMenu(show, 'shows', extra)) === 'saved') render(root, id);
  };

  drawSummary();
  drawSeasons();
  drawGraph();
  await mountDiarySection(root, show, () => render(root, id));
  updatePublic(root, show);
  bindRecs(root, show, addFromSearch);
  backgroundRefresh(root, show, () => render(root, id));

  return () => flushReview();
}
