import { setTopbar, icons, toast, emptyState } from '../ui.js';
import { wrappedYears, defaultYear, wrappedCardHTML } from '../wrapped.js';
import { esc, formatRating, todayISO, pluralize } from '../utils.js';
import * as db from '../db.js';
import { scoreHTML } from '../components/rating.js';
import { renderStackedBars } from '../components/barchart.js';
import { refreshMovie, refreshShow } from '../media.js';
import { countUp } from '../motion.js';
import {
  collectWatches, inPeriod, summarize, buckets, topGenres, topShows, topMovies,
  ratingDistribution, formatMinutes,
} from '../stats.js';
import { RATING_BANDS, ratingBand } from '../utils.js';

const STATE_KEY = 'stats-period';
const SERIES = [
  { key: 'movie', label: 'Movies', color: 'var(--series-movie)' },
  { key: 'tv', label: 'TV', color: 'var(--series-tv)' },
];

function periodLabel(p) {
  if (p.mode === 'all') return 'All time';
  if (p.mode === 'year') return p.key;
  const [y, m] = p.key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function shift(p, dir) {
  if (p.mode === 'year') return { ...p, key: String(Number(p.key) + dir) };
  if (p.mode === 'month') {
    const [y, m] = p.key.split('-').map(Number);
    const d = new Date(y, m - 1 + dir, 1);
    return { ...p, key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` };
  }
  return p;
}

function defaultPeriod(mode) {
  const t = todayISO();
  if (mode === 'month') return { mode, key: t.slice(0, 7) };
  if (mode === 'year') return { mode, key: t.slice(0, 4) };
  return { mode: 'all' };
}

export async function render(root) {
  setTopbar({ title: 'Stats', back: true, actions: `<a class="icon-btn" href="#/achievements" aria-label="Achievements" title="Achievements">${icons.trophy}</a>` });
  let period;
  try { period = JSON.parse(sessionStorage.getItem(STATE_KEY)); } catch { /* ignore */ }
  if (!period || !period.mode) period = defaultPeriod('month');

  const [movies, shows, diary] = await Promise.all([db.getAll('movies'), db.getAll('shows'), db.getAll('diary')]);
  const all = collectWatches({ movies, shows, diary });
  const wYears = await wrappedYears();
  const wrappedCard = wYears.length ? wrappedCardHTML(defaultYear(wYears)) : '';

  if (!all.length) {
    root.innerHTML = emptyState({
      icon: icons.chart,
      title: 'No stats yet',
      text: 'Log movies in your diary and tick off episodes — your watch time shows up here.',
      action: '<a class="btn btn-primary" href="#/library">Go to library</a>',
    });
    return;
  }

  function draw() {
    try { sessionStorage.setItem(STATE_KEY, JSON.stringify(period)); } catch { /* ignore */ }
    const events = all.filter((e) => inPeriod(e, period));
    const s = summarize(events);
    const nowKey = defaultPeriod(period.mode).key;
    const atLatest = period.mode === 'all' || period.key >= nowKey;
    const days = s.totalMinutes / 1440;
    const missing = events.filter((e) => !e.minutes && e.item.sourceId);
    const chartTitle = { month: 'Watch time per day', year: 'Watch time per month', all: 'Watch time per year' }[period.mode];
    const undated = period.mode === 'all' ? events.filter((e) => !e.date).length : 0;

    root.innerHTML = `
      ${wrappedCard}
      <div class="stats-head">
        <div class="segmented" id="st-mode">
          <button data-mode="month">Month</button>
          <button data-mode="year">Year</button>
          <button data-mode="all">All time</button>
        </div>
        ${period.mode === 'all' ? '' : `
        <div class="period-nav">
          <button class="icon-btn" id="st-prev" aria-label="Previous"><svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg></button>
          <span class="period-label">${esc(periodLabel(period))}</span>
          <button class="icon-btn" id="st-next" aria-label="Next" ${atLatest ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg></button>
        </div>`}
      </div>

      <section class="card time-hero">
        <span class="label">Time spent watching${period.mode === 'all' ? '' : ` · ${esc(periodLabel(period))}`}</span>
        <div class="time-big">${s.totalMinutes ? esc(formatMinutes(s.totalMinutes)) : '0h'}</div>
        ${days >= 1 ? `<div class="faint small">That's about ${days.toFixed(1)} days</div>` : ''}
        <div class="time-split">
          <div><i style="background:var(--series-movie)"></i><span class="label">Movies</span><b>${esc(formatMinutes(s.movieMinutes))}</b><span class="faint small">${pluralize(s.movieCount, 'movie')}</span></div>
          <div><i style="background:var(--series-tv)"></i><span class="label">TV</span><b>${esc(formatMinutes(s.tvMinutes))}</b><span class="faint small">${pluralize(s.episodeCount, 'episode')}</span></div>
        </div>
        ${s.totalMinutes ? `<div class="split-bar" aria-hidden="true">
          <i style="width:${(s.movieMinutes / s.totalMinutes) * 100}%;background:var(--series-movie)"></i>
          <i style="width:${(s.tvMinutes / s.totalMinutes) * 100}%;background:var(--series-tv)"></i>
        </div>` : ''}
        ${missing.length ? `
          <div class="runtime-note">
            <span class="small muted">${pluralize(missing.length, 'watch', 'watches')} without a known runtime aren't counted.</span>
            <button class="btn btn-sm" id="st-fetch">${icons.refresh} Fetch runtimes</button>
          </div>` : ''}
      </section>

      <div class="stat-row tiles">
        <div><span class="big" data-count>${s.movieCount}</span><span class="label">Movies</span></div>
        <div><span class="big" data-count>${s.episodeCount}</span><span class="label">Episodes</span></div>
        <div><span class="big" data-count>${s.showCount}</span><span class="label">Shows</span></div>
        <div><span class="big" data-count>${s.activeDays}</span><span class="label">Active days</span></div>
      </div>

      <section class="card">
        <div class="card-head">
          <h2 class="card-title">${chartTitle}</h2>
          <div class="chart-legend">${SERIES.map((x) => `<span><i style="background:${x.color}"></i>${x.label}</span>`).join('')}</div>
        </div>
        <div id="st-chart"></div>
        ${undated ? `<p class="faint small">${pluralize(undated, 'watch', 'watches')} without a date (marked watched but not logged) are only included in the totals.</p>` : ''}
      </section>

      <div class="stats-cols">
        ${genreCard(events)}
        ${topCard(events)}
        ${ratingsCard(events, s)}
      </div>`;

    root.querySelectorAll('#st-mode button').forEach((b) => b.classList.toggle('active', b.dataset.mode === period.mode));

    renderStackedBars(root.querySelector('#st-chart'), {
      series: SERIES,
      data: buckets(events, period),
      format: formatMinutes,
      unit: { div: 60, suffix: 'h' },
      emptyText: 'Nothing watched in this period.',
    });
    countUp(root);

    root.querySelector('#st-mode').onclick = (e) => {
      const b = e.target.closest('[data-mode]');
      if (!b || b.dataset.mode === period.mode) return;
      period = defaultPeriod(b.dataset.mode);
      draw();
    };
    root.querySelector('#st-prev')?.addEventListener('click', () => { period = shift(period, -1); draw(); });
    root.querySelector('#st-next')?.addEventListener('click', () => { if (!atLatest) { period = shift(period, 1); draw(); } });
    root.querySelector('#st-fetch')?.addEventListener('click', (e) => fetchRuntimes(e.currentTarget, missing));
  }

  async function fetchRuntimes(btn, missing) {
    const items = [...new Map(missing.map((e) => [e.item.id, e.item])).values()];
    btn.disabled = true;
    let done = 0;
    let failed = 0;
    for (const item of items) {
      btn.textContent = `Updating ${done + 1}/${items.length}…`;
      try {
        if (item.type === 'movie') await refreshMovie(item);
        else await refreshShow(item);
      } catch {
        failed++;
      }
      done++;
    }
    toast(failed ? `Updated ${done - failed} of ${done} titles` : 'Runtimes updated');
    render(root);
  }

  draw();
}

function genreCard(events) {
  const list = topGenres(events);
  if (!list.length) return '';
  const max = list[0].minutes;
  return `
    <section class="card">
      <h2 class="card-title">Top genres</h2>
      <ul class="hbars">
        ${list.map((g) => `
          <li>
            <span class="hbar-label">${esc(g.genre)}</span>
            <span class="hbar-track"><i style="width:${(g.minutes / max) * 100}%"></i></span>
            <span class="hbar-value">${esc(formatMinutes(g.minutes))}</span>
          </li>`).join('')}
      </ul>
    </section>`;
}

function topCard(events) {
  const movies = topMovies(events);
  const showsList = topShows(events);
  if (!movies.length && !showsList.length) return '';
  const row = (item, sub, right) => `
    <li>
      <a href="#/${item.type}/${item.id}" class="top-row" data-id="${item.id}">
        <div class="poster poster-xs">${item.poster ? `<img src="${esc(item.poster)}" alt="" loading="lazy">` : icons[item.type === 'movie' ? 'film' : 'tv']}</div>
        <div class="top-body"><div class="top-title">${esc(item.title)}</div><div class="faint small">${sub}</div></div>
        ${right}
      </a>
    </li>`;
  return `
    <section class="card">
      ${movies.length ? `
        <h2 class="card-title">Highest rated movies</h2>
        <ul class="top-list">${movies.map((m) => row(m.item, m.item.year || '', scoreHTML(m.rating))).join('')}</ul>` : ''}
      ${showsList.length ? `
        <h2 class="card-title" ${movies.length ? 'style="margin-top:18px"' : ''}>Most watched shows</h2>
        <ul class="top-list">${showsList.map((x) => row(x.item, `${pluralize(x.episodes, 'episode')}${x.minutes ? ` · ${formatMinutes(x.minutes)}` : ''}`, '')).join('')}</ul>` : ''}
    </section>`;
}

function ratingsCard(events, s) {
  const counts = ratingDistribution(events);
  const max = Math.max(...counts);
  if (!max) return '';
  return `
    <section class="card">
      <div class="card-head wrap">
        <h2 class="card-title">Your ratings</h2>
        <span class="faint small">${s.avgMovieRating !== null ? `Movies avg ${formatRating(s.avgMovieRating)}` : ''}${s.avgMovieRating !== null && s.avgEpisodeRating !== null ? ' · ' : ''}${s.avgEpisodeRating !== null ? `Episodes avg ${formatRating(s.avgEpisodeRating)}` : ''}</span>
      </div>
      <div class="histo" role="img" aria-label="Number of ratings per star">
        ${counts.map((c, i) => {
          const band = ratingBand(i + 1) || RATING_BANDS.at(-1);
          return `<div class="histo-col" title="${i === 9 ? '10' : `${i + 1}–${i + 1}.9`}: ${pluralize(c, 'rating')}">
            <span class="histo-count">${c || ''}</span>
            <span class="histo-bar" style="height:${c ? Math.max(4, (c / max) * 100) : 0}%;background:${band.color};--d:${i * 40}ms"></span>
            <span class="histo-label">${i + 1}</span>
          </div>`;
        }).join('')}
      </div>
    </section>`;
}
