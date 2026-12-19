// Episode rating graph for a TV show: a heatmap grid (seasons as columns,
// episodes as rows) and a line chart with one line per season.

import { esc, average, formatRating, ratingBand, RATING_BANDS, todayISO } from '../utils.js';

const SEASON_COLORS = ['#4dabf7', '#ff922b', '#51cf66', '#f06595', '#cc5de8', '#ffd43b', '#22b8cf', '#ff6b6b', '#94d82d', '#845ef7'];
const VIEW_KEY = 'graph-view';
const SOURCE_KEY = 'graph-source';

function cellStyle(r) {
  const band = ratingBand(r);
  return band ? `background:${band.color};color:${band.text}` : '';
}

function legendHTML() {
  return `<div class="graph-legend">${[...RATING_BANDS].map((b) => `
    <span><i style="background:${b.color}"></i>${b.label}</span>`).join('')}
    <span><i class="unrated"></i>Not rated</span>
  </div>`;
}

function heatmapHTML(show) {
  const today = todayISO();
  const maxEp = Math.max(0, ...show.seasons.map((s) => s.episodes.length));
  const head = show.seasons.map((s) => `<th scope="col">S${s.number}</th>`).join('');
  const rows = [];
  for (let i = 0; i < maxEp; i++) {
    const cells = show.seasons.map((s, si) => {
      const e = s.episodes[i];
      if (!e) return '<td class="none"></td>';
      const future = e.airdate && e.airdate > today;
      const cls = e.rating !== null ? 'rated' : (future ? 'future' : (e.watched ? 'seen' : 'empty'));
      const title = `S${s.number}E${e.number}${e.title ? ` · ${e.title}` : ''}${e.rating !== null ? ` · ${formatRating(e.rating)}` : ''}`;
      return `<td class="${cls}" style="${cellStyle(e.rating)};--d:${Math.min(40, i + si * 2) * 14}ms" data-s="${s.number}" data-e="${e.number}" title="${esc(title)}">${e.rating !== null ? formatRating(e.rating) : ''}</td>`;
    }).join('');
    rows.push(`<tr><th scope="row">E${i + 1}</th>${cells}</tr>`);
  }
  const avgs = show.seasons.map((s) => {
    const a = average(s.episodes.map((e) => e.rating));
    return `<td class="avg ${a === null ? 'empty' : 'rated'}" style="${cellStyle(a)}">${a === null ? '' : formatRating(a)}</td>`;
  }).join('');
  return `
    <div class="heatmap-scroll">
      <table class="heatmap">
        <thead><tr><th></th>${head}</tr></thead>
        <tbody>${rows.join('')}</tbody>
        <tfoot><tr><th scope="row">Avg</th>${avgs}</tr></tfoot>
      </table>
    </div>`;
}

function lineChartHTML(show, width) {
  const episodes = [];
  show.seasons.forEach((s, si) => s.episodes.forEach((e) => episodes.push({ s, si, e })));
  const rated = episodes.filter((x) => x.e.rating !== null);
  if (!rated.length) return '<p class="hint center">No ratings to chart yet.</p>';

  const H = 240;
  const pad = { top: 16, right: 12, bottom: 34, left: 30 };
  const step = Math.max(14, (width - pad.left - pad.right) / Math.max(1, episodes.length));
  const W = Math.max(width, pad.left + pad.right + step * episodes.length);
  const minR = Math.min(...rated.map((x) => x.e.rating));
  const yMin = Math.max(0, Math.min(5, Math.floor(minR) - 1));
  const y = (r) => pad.top + (1 - (r - yMin) / (10 - yMin)) * (H - pad.top - pad.bottom);
  const x = (i) => pad.left + step * (i + 0.5);

  const parts = [];
  // Horizontal grid lines
  for (let r = yMin; r <= 10; r++) {
    parts.push(`<line class="grid" x1="${pad.left}" x2="${W - pad.right}" y1="${y(r)}" y2="${y(r)}"/>`);
    parts.push(`<text class="axis" x="${pad.left - 6}" y="${y(r) + 4}" text-anchor="end">${r}</text>`);
  }

  let idx = 0;
  show.seasons.forEach((s, si) => {
    const color = SEASON_COLORS[si % SEASON_COLORS.length];
    const start = idx;
    const pts = [];
    s.episodes.forEach((e) => {
      if (e.rating !== null) pts.push({ i: idx, e });
      idx++;
    });
    const end = idx - 1;
    if (si > 0) parts.push(`<line class="sep" x1="${x(start) - step / 2}" x2="${x(start) - step / 2}" y1="${pad.top}" y2="${H - pad.bottom}"/>`);
    parts.push(`<text class="axis season-label" x="${(x(start) + x(end)) / 2}" y="${H - 12}" text-anchor="middle" fill="${color}">S${s.number}</text>`);
    if (!pts.length) return;
    const avg = average(pts.map((p) => p.e.rating));
    parts.push(`<line class="avg-line" stroke="${color}" x1="${x(start) - step * 0.4}" x2="${x(end) + step * 0.4}" y1="${y(avg)}" y2="${y(avg)}"/>`);
    if (pts.length > 1) {
      parts.push(`<polyline class="season-line" pathLength="1" style="--d:${si * 90}ms" stroke="${color}" points="${pts.map((p) => `${x(p.i)},${y(p.e.rating)}`).join(' ')}"/>`);
    }
    pts.forEach((p) => {
      parts.push(`<circle class="pt" style="--d:${si * 90 + 300}ms" fill="${color}" cx="${x(p.i)}" cy="${y(p.e.rating)}" r="3.5"/>`);
      parts.push(`<circle class="hit" cx="${x(p.i)}" cy="${y(p.e.rating)}" r="11" data-s="${s.number}" data-e="${p.e.number}"><title>S${s.number}E${p.e.number}${p.e.title ? ` · ${esc(p.e.title)}` : ''} · ${formatRating(p.e.rating)}</title></circle>`);
    });
  });

  return `
    <div class="chart-scroll">
      <svg class="line-chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join('')}</svg>
    </div>
    <p class="faint small chart-note">Dashed lines show each season's average.</p>`;
}

/** Copy of the show whose episode `rating` is the chosen source's score. */
function project(show, source) {
  if (source === 'mine') return show;
  const field = source === 'imdb' ? 'imdb' : 'public';
  return {
    ...show,
    seasons: show.seasons.map((s) => ({
      ...s,
      episodes: s.episodes.map((e) => ({ ...e, rating: e[field] ?? null, watched: false })),
    })),
  };
}

/**
 * Render the graph card into `container`.
 * onPick(seasonNumber, episodeNumber) is called when a cell/point is tapped.
 * publicLabel names the public rating source ("TMDB" / "TVmaze").
 */
export function renderGraph(container, show, { onPick = () => {}, publicLabel = 'Public' } = {}) {
  if (!show.seasons.length) { container.innerHTML = ''; return; }
  let view = localStorage.getItem(VIEW_KEY) || 'grid';
  const has = (field) => show.seasons.some((s) => s.episodes.some((e) => e[field] !== null && e[field] !== undefined));
  const hasPublic = has('public');
  const hasImdb = has('imdb');
  const sources = ['mine', ...(hasPublic ? ['public'] : []), ...(hasImdb ? ['imdb'] : [])];
  let source = localStorage.getItem(SOURCE_KEY) || 'mine';
  if (!sources.includes(source)) source = 'mine';

  container.innerHTML = `
    <section class="card graph-card">
      <div class="card-head">
        <h2 class="card-title">Episode ratings</h2>
        <div class="graph-controls">
          ${sources.length > 1 ? `
          <div class="segmented segmented-sm" data-group="source">
            <button data-source="mine">Yours</button>
            ${hasPublic ? `<button data-source="public">${esc(publicLabel)}</button>` : ''}
            ${hasImdb ? '<button data-source="imdb">IMDb</button>' : ''}
          </div>` : ''}
          <div class="segmented segmented-sm" data-group="view">
            <button data-view="grid">Grid</button>
            <button data-view="chart">Chart</button>
          </div>
        </div>
      </div>
      <div class="graph-body"></div>
      ${legendHTML()}
    </section>`;

  const body = container.querySelector('.graph-body');
  const draw = () => {
    container.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    container.querySelectorAll('[data-source]').forEach((b) => b.classList.toggle('active', b.dataset.source === source));
    const data = project(show, source);
    body.innerHTML = view === 'grid' ? heatmapHTML(data) : lineChartHTML(data, body.clientWidth || 320);
  };

  container.querySelector('.graph-controls').addEventListener('click', (e) => {
    const v = e.target.closest('[data-view]');
    const src = e.target.closest('[data-source]');
    if (v) {
      view = v.dataset.view;
      try { localStorage.setItem(VIEW_KEY, view); } catch { /* ignore */ }
    } else if (src) {
      source = src.dataset.source;
      try { localStorage.setItem(SOURCE_KEY, source); } catch { /* ignore */ }
    } else {
      return;
    }
    draw();
  });
  body.addEventListener('click', (e) => {
    const t = e.target.closest('[data-s][data-e]');
    if (t) onPick(Number(t.dataset.s), Number(t.dataset.e));
  });
  draw();
}
