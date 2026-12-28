import { setTopbar, icons, emptyState, toast, openSheet } from '../ui.js';
import { esc, average, formatDate, formatRating, todayISO } from '../utils.js';
import * as db from '../db.js';
import { createRatingInput, scoreHTML } from '../components/rating.js';
import {
  heroHTML, overviewHTML, clampOverview, toggleButtonsHTML, bindToggles, syncToggles,
  reviewCardHTML, bindReview, openMoreMenu, backgroundRefresh, compareHTML, fitTitle, shortNames, stillHTML,
  factsHTML, trailerHTML, castHTML, recsHTML, bindRecs, previewGate, previewNoteHTML, watchPreviewSave,
} from '../components/detail.js';
import { releaseStripHTML, bindRelease, redrawStrip } from '../components/follow.js';
import { planStripHTML, bindPlanStrip } from '../components/plan.js';
import { episodeNotifies, toggleEpisode } from '../notify.js';
import { updateNow, loadTitle, setSeasonSplit } from '../media.js';
import { isSplit } from '../seasons.js';
import { showTime, formatMinutes } from '../stats.js';
import { episodeUrl } from '../imdb.js';
import { bindRating } from '../components/rate.js';
import { renderGraph } from '../components/graph.js';
import { mountDiarySection } from '../components/log.js';
import { pop, haptic } from '../motion.js';
import { openEpisodeLog, isSeen, episodeCode as epCode } from '../components/episodelog.js';


export async function render(root, id) {
  if (await previewGate(root, 'show', id, () => render(root, id))) return undefined;
  const [show, allShows] = await Promise.all([loadTitle('show', id).catch(() => null), db.getAll('shows')]);
  const library = new Map(allShows.filter((x) => x.sourceId).map((x) => [x.sourceId, x]));
  if (!show) {
    setTopbar({ title: 'Not found', back: true });
    root.innerHTML = emptyState({ icon: icons.tv, title: 'Show not found', text: 'It may have been deleted.' });
    return;
  }

  setTopbar({ title: show.title, back: true, overlay: true, actions: `<button class="icon-btn" id="more" aria-label="More" ${show.preview ? 'hidden' : ''}>${icons.more}</button>` });

  const openSeasons = new Set(JSON.parse(sessionStorage.getItem(`open-seasons-${id}`) || '[]'));
  const saveOpen = () => sessionStorage.setItem(`open-seasons-${id}`, JSON.stringify([...openSeasons]));
  const save = () => db.put('shows', show);

  const years = show.year ? (show.endYear && show.endYear !== show.year ? `${show.year}–${show.endYear}` : `${show.year}${show.endYear ? '' : '–'}`) : '';
  const epCount = show.seasons.reduce((n, s) => n + s.episodes.length, 0);
  const time = showTime(show, todayISO());
  const meta = [
    years,
    shortNames(show.network?.split(', ')), // anime can list dozens of local stations
    esc(show.status || ''),
    show.seasons.length ? `${show.seasons.length} season${show.seasons.length === 1 ? '' : 's'}, ${epCount} episodes` : '',
    time ? `${time.about ? 'about ' : ''}${formatMinutes(time.total)} total` : '',
  ].filter(Boolean).join(' · ');

  root.innerHTML = `
    ${heroHTML(show, meta)}
    <div class="detail-grid">
      <aside class="detail-side">
        ${toggleButtonsHTML(show)}
        ${releaseStripHTML(show)}
        ${planStripHTML(show)}
        ${previewNoteHTML(show)}
        ${overviewHTML(show)}
        <section class="card" id="progress-card" hidden>
          <h2 class="card-title">Your progress</h2>
          <div class="ep-summary" id="ep-summary"></div>
          <div class="progress" id="ep-progress"><i></i></div>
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

  fitTitle(root);
  clampOverview(root);
  bindToggles(root, show, 'shows');
  root.__followChange = () => drawSeasons(); // episode bells follow the show's setting
  bindRelease(root, show, root.__followChange);
  bindPlanStrip(root, show);
  const flushReview = bindReview(root, show, 'shows');
  let diaryCard = null;

  bindRating(root, show, 'shows', () => diaryCard?.refresh());

  const source = show.publicRating?.source || (show.sourceId?.startsWith('tvmaze') ? 'TVmaze' : 'TMDB');

  // ---------- Summary ----------
  /** Hours left while you're watching it, the whole length otherwise. */
  function timeCell() {
    const t = showTime(show, todayISO());
    if (!t) return '';
    const short = (min) => (min < 600 ? formatMinutes(min) : `${Math.round(min / 60)}h`);
    const going = t.left > 0 && t.left < t.total;
    return `<div><span class="label">${going ? 'Time left' : 'Watch time'}</span><div class="big">${short(going ? t.left : t.total)}${going ? `<span class="faint">/${short(t.total)}</span>` : ''}</div></div>`;
  }

  function drawSummary() {
    const all = show.seasons.flatMap((s) => s.episodes);
    const rated = all.filter((e) => e.rating !== null);
    const seen = all.filter(isSeen).length;
    const avg = average(rated.map((e) => e.rating));
    const pubAvg = average(all.map((e) => e.public ?? null));
    const imdbAvg = average(all.map((e) => e.imdb ?? null));
    root.querySelector('#ep-summary').innerHTML = all.length ? `
      <div><span class="label">Your avg</span><div class="big">${scoreHTML(avg)}</div></div>
      ${pubAvg !== null ? `<div><span class="label">${esc(source)} avg</span><div class="big">${scoreHTML(pubAvg)}</div></div>` : ''}
      ${imdbAvg !== null ? `<div><span class="label">IMDb avg</span><div class="big">${scoreHTML(imdbAvg)}</div></div>` : ''}
      <div><span class="label">Rated</span><div class="big">${rated.length}<span class="faint">/${all.length}</span></div></div>
      <div><span class="label">Watched</span><div class="big">${seen}<span class="faint">/${all.length}</span></div></div>
      ${timeCell()}` : '';
    const bar = root.querySelector('#ep-progress');
    root.querySelector('#progress-card').hidden = !all.length;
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
        <span class="ep-publics">
          ${e.public !== null && e.public !== undefined ? `<span class="ep-public ${source === 'TVmaze' ? 'tvmaze' : 'tmdb'}" title="${esc(source)} rating"><b>${source === 'TVmaze' ? 'TVmaze' : 'TMDB'}</b>${e.public.toFixed(1)}</span>` : ''}
          ${e.imdb !== null && e.imdb !== undefined ? `<span class="ep-imdb" title="IMDb rating"><b>IMDb</b>${e.imdb.toFixed(1)}</span>` : ''}
        </span>
        ${scoreHTML(e.rating)}
        ${future && show.sourceId
    ? `<button class="ep-bell ${episodeNotifies(show, season.number, e.number) ? 'on' : ''}" data-bell aria-label="Notify me when it airs">${icons.bell}</button>`
    : `<button class="ep-check" data-check aria-label="Toggle watched">${icons.check}</button>`}
      </li>`;
  }

  function drawSeasons() {
    seasonsEl.innerHTML = show.seasons.length
      ? show.seasons.map(seasonHTML).join('')
      : `<p class="hint">No episodes yet.${show.sourceId ? ' Use “Update episodes & ratings” from the ⋮ menu.' : ' Add a season from the ⋮ menu.'}</p>`;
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
    if (e.target.closest('[data-bell]')) {
      const on = await toggleEpisode(show, season.number, ep.number);
      haptic();
      toast(on ? `You'll be notified when S${season.number}E${ep.number} airs` : `No notification for S${season.number}E${ep.number}`);
      drawSeasons();
      redrawStrip(root, show);
      return;
    }
    if (e.target.closest('[data-check]')) {
      if (!isSeen(ep)) {
        // Watched: rate it right away
        if ((await openEpisodeLog(show, season, ep)) !== 'saved') return;
        syncToggles(root, show);
      } else {
        Object.assign(ep, { watched: false, rating: null, watchedAt: null, watchedTime: '' });
        await save();
        haptic();
      }
      changed();
      if (ep.watched) pop(seasonsEl.querySelector(`.episode[data-s="${season.number}"][data-e="${ep.number}"] .ep-check`));
    } else {
      openEpisode(season, ep);
    }
  });

  /**
   * Episode sheet with ‹ › to move between episodes (also ←/→ keys and a
   * sideways swipe on the image). Changes are saved when you move on.
   */
  function openEpisode(startSeason, startEp) {
    const all = show.seasons.flatMap((s) => s.episodes.map((e) => ({ season: s, ep: e })));
    let index = all.findIndex((x) => x.ep === startEp && x.season === startSeason);
    let pending = null; // reads the form back into the episode; returns true if anything changed

    const persist = async () => {
      if (pending && pending()) {
        if (all[index].ep.watched && !show.watched) show.watched = true;
        await save();
        if (seasonsEl.isConnected) { // still on this page
          changed();
          syncToggles(root, show);
        }
      }
    };

    const promise = openSheet((sheet, close) => {
      const pane = document.createElement('div');
      sheet.appendChild(pane);

      const go = async (dir) => {
        const next = index + dir;
        if (next < 0 || next >= all.length) return;
        await persist();
        index = next;
        draw(dir);
      };

      function draw(dir = 0) {
        const { season, ep } = all[index];
        pane.className = `ep-pane${dir ? (dir > 0 ? ' from-right' : ' from-left') : ''}`;
        pane.innerHTML = `
          <div class="ep-nav">
            <button class="icon-btn" data-nav="-1" aria-label="Previous episode" ${index === 0 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg></button>
            <span class="ep-nav-label"><b>${epCode(season.number, ep.number)}</b><span class="faint"> · ${index + 1} of ${all.length}</span></span>
            <button class="icon-btn" data-nav="1" aria-label="Next episode" ${index === all.length - 1 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg></button>
          </div>
          <div class="ep-hero">
            ${stillHTML(ep.still)}
            <h2>${esc(ep.title || `Episode ${ep.number}`)}</h2>
            <p class="sheet-sub">${[`Season ${season.number}, episode ${ep.number}`, ep.airdate ? formatDate(ep.airdate) : '', ep.runtime ? `${ep.runtime} min` : ''].filter(Boolean).join(' · ')}</p>
          </div>
          ${episodeUrl(show, season, ep) ? `<a class="imdb-chip ep-imdb-link" href="${episodeUrl(show, season, ep)}" target="_blank" rel="noopener"><b>IMDb</b><span>${ep.imdb !== null && ep.imdb !== undefined ? formatRating(ep.imdb) : ep.imdbId ? 'Open episode' : `Season ${season.number}`}</span><small>↗</small></a>` : ''}
          ${ep.overview ? `<p class="ep-overview clamped">${esc(ep.overview)}</p>` : ''}
          <div class="field"><span class="label">Your rating</span><div class="ep-rating"></div><div class="ep-compare"></div></div>
          <label class="check"><input type="checkbox" class="ep-watched"> Watched</label>
          <div class="field ep-date-field"><label>Watched on</label><input type="date" class="ep-date"></div>
          <div class="field"><label>Note</label><textarea class="ep-note" placeholder="Thoughts on this episode"></textarea></div>
          <button class="btn btn-primary btn-block ep-save">Save</button>`;

        const $ = (q) => pane.querySelector(q);
        let rating = ep.rating;
        const watched = $('.ep-watched');
        const dateField = $('.ep-date-field');
        watched.checked = isSeen(ep);
        $('.ep-date').value = ep.watchedAt || todayISO();
        $('.ep-note').value = ep.note || '';
        dateField.hidden = !watched.checked;
        watched.onchange = () => { dateField.hidden = !watched.checked; if (watched.checked || rating === null) persist(); };

        const drawCompare = () => {
          $('.ep-compare').innerHTML = compareHTML(ep.public, rating, source, ep.publicVotes)
            + (ep.imdb !== null && ep.imdb !== undefined ? compareHTML(ep.imdb, rating, 'IMDb', ep.imdbVotes) : '');
        };
        $('.ep-rating').appendChild(createRatingInput({
          value: rating,
          label: 'Episode rating',
          onChange: (v) => {
            rating = v;
            if (v !== null) { watched.checked = true; dateField.hidden = false; }
            drawCompare();
            persist(); // saved and shown at once, not only when the sheet closes
          },
        }));
        drawCompare();
        const ov = $('.ep-overview');
        if (ov) ov.onclick = () => ov.classList.toggle('clamped');

        pending = () => {
          const before = JSON.stringify([ep.rating, isSeen(ep), ep.watchedAt, ep.note || '']);
          ep.rating = rating;
          ep.watched = watched.checked || rating !== null;
          ep.watchedAt = ep.watched ? ($('.ep-date').value || ep.watchedAt || todayISO()) : null;
          if (ep.watched && !ep.watchedTime && ep.watchedAt === todayISO()) ep.watchedTime = new Date().toTimeString().slice(0, 5);
          ep.note = $('.ep-note').value.trim();
          return before !== JSON.stringify([ep.rating, isSeen(ep), ep.watchedAt, ep.note || '']);
        };

        pane.querySelectorAll('[data-nav]').forEach((b) => { b.onclick = () => go(Number(b.dataset.nav)); });
        $('.ep-save').onclick = async () => {
          await persist();
          pending = null;
          close();
        };

        // Swipe sideways on the image / title to change episode.
        const hero = $('.ep-hero');
        let sx = null;
        let sy = null;
        hero.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
        hero.addEventListener('touchend', (e) => {
          if (sx === null) return;
          const dx = e.changedTouches[0].clientX - sx;
          const dy = e.changedTouches[0].clientY - sy;
          sx = null;
          if (Math.abs(dx) > 60 && Math.abs(dy) < 50) go(dx < 0 ? 1 : -1);
        });
      }

      // ← / → keys (when not typing).
      const onKey = (e) => {
        if (e.target.closest?.('input, textarea, select')) return;
        if (e.key === 'ArrowRight') go(1);
        if (e.key === 'ArrowLeft') go(-1);
      };
      document.addEventListener('keydown', onKey);
      sheet.addEventListener('remove-listeners', () => document.removeEventListener('keydown', onKey));
      draw();
    });

    // Closing by tapping outside / swiping down keeps what was entered, too.
    promise.then(async () => {
      document.querySelectorAll('.sheet').forEach((el) => el.dispatchEvent(new Event('remove-listeners')));
      await persist();
    });
  }

  // ---------- Menu ----------
  const extra = [];
  if (show.sourceId) {
    extra.push({
      label: 'Update episodes & ratings', icon: icons.refresh,
      run: async () => {
        toast('Updating…');
        try {
          const added = await updateNow(show);
          toast(added ? `${added} new episode${added === 1 ? '' : 's'} added` : 'Episodes and ratings are up to date');
          render(root, id);
        } catch (err) { toast(err.message); }
      },
    });
  }
  // IMDb's season split differs from the database's: offer to switch.
  if (isSplit(show) || show.seasonSplit === 'source') {
    const own = show.seasonSplit === 'source';
    extra.push({
      label: own ? 'Split seasons like IMDb' : `Use ${source}'s seasons`, icon: icons.list,
      run: async () => {
        try {
          await setSeasonSplit(show, !own);
          toast(own ? 'Seasons split like on IMDb' : `Seasons as on ${source}`);
          render(root, id);
        } catch { toast('Couldn\'t reach the IMDb data, try again later'); }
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
  diaryCard = await mountDiarySection(root, show, () => render(root, id));
  bindRecs(root, show, library);
  backgroundRefresh(root, show, () => render(root, id), changed);

  const stopWatching = watchPreviewSave(root, show);
  return () => { flushReview(); stopWatching(); };
}
