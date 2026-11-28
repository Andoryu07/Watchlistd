// Stacked bar chart (SVG) with a tap / hover tooltip and a table view.
// Bars: ≤24px wide, 4px rounded tops, square at the baseline, 2px gaps
// between stacked segments. Gridlines and axes stay quiet.

import { esc } from '../utils.js';

const GAP = 2;
const RADIUS = 4;

/** Path for a bar with rounded top corners only. */
function barPath(x, y, w, h, roundTop) {
  if (h <= 0) return '';
  const r = roundTop ? Math.min(RADIUS, w / 2, h) : 0;
  return `M${x},${y + h}V${y + r}${r ? `Q${x},${y} ${x + r},${y}` : ''}H${x + w - r}${r ? `Q${x + w},${y} ${x + w},${y + r}` : ''}V${y + h}Z`;
}

function niceMax(v) {
  if (v <= 0) return 1;
  const steps = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300, 400, 500, 1000];
  return steps.find((s) => s >= v) || Math.ceil(v / 100) * 100;
}

/**
 * series: [{ key, label, color }] (bottom → top)
 * data:   [{ key, label, short, [series.key]: number }]
 * format: value formatter (e.g. minutes → "2h 5m")
 * unit:   divisor + suffix for the axis, e.g. { div: 60, suffix: 'h' }
 */
export function renderStackedBars(container, { series, data, format, unit = { div: 1, suffix: '' }, emptyText = 'Nothing to show.' }) {
  const total = (d) => series.reduce((n, s) => n + (d[s.key] || 0), 0);
  if (!data.some((d) => total(d) > 0)) {
    container.innerHTML = `<p class="hint center chart-empty">${esc(emptyText)}</p>`;
    return;
  }

  const width = Math.max(260, container.clientWidth || 320);
  const H = 200;
  const pad = { top: 10, right: 4, bottom: 24, left: 34 };
  const plotW = width - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const band = plotW / data.length;
  const barW = Math.max(3, Math.min(24, band * 0.62));
  const maxUnits = niceMax(Math.max(...data.map(total)) / unit.div);
  const max = maxUnits * unit.div;
  const y = (v) => pad.top + plotH - (v / max) * plotH;
  const labelEvery = data.length <= 12 ? 1 : data.length <= 20 ? 2 : 5;

  const parts = [];
  // Gridlines + y labels (4 steps)
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    const yy = y(v);
    parts.push(`<line class="bc-grid${i === 0 ? ' base' : ''}" x1="${pad.left}" x2="${width - pad.right}" y1="${yy}" y2="${yy}"/>`);
    const lab = Math.round((v / unit.div) * 10) / 10;
    parts.push(`<text class="bc-axis" x="${pad.left - 6}" y="${yy + 3.5}" text-anchor="end">${lab}${unit.suffix}</text>`);
  }

  data.forEach((d, i) => {
    const cx = pad.left + band * i + band / 2;
    const x = cx - barW / 2;
    let acc = 0;
    const nonZero = series.filter((s) => (d[s.key] || 0) > 0);
    const top = nonZero.at(-1);
    const segs = [];
    for (const s of series) {
      const v = d[s.key] || 0;
      if (v <= 0) continue;
      const y0 = y(acc);
      const y1 = y(acc + v);
      // 2px surface gap above every segment that has another segment on top of it
      const gapTop = s === top ? 0 : GAP;
      segs.push(`<path class="bc-bar" fill="${s.color}" d="${barPath(x, y1 + gapTop, barW, Math.max(0, y0 - y1 - gapTop), s === top)}"/>`);
      acc += v;
    }
    parts.push(`<g class="bc-col" data-i="${i}" style="--d:${Math.min(i, 30) * 18}ms">${segs.join('')}
      <rect class="bc-hit" x="${pad.left + band * i}" y="${pad.top}" width="${band}" height="${plotH + pad.bottom}"/></g>`);
    if (i % labelEvery === 0 || (labelEvery > 1 && i === data.length - 1 && data.length - 1 - i < labelEvery)) {
      parts.push(`<text class="bc-axis bc-x" x="${cx}" y="${H - 7}" text-anchor="middle">${esc(d.short)}</text>`);
    }
  });

  container.innerHTML = `
    <div class="bc-wrap">
      <svg class="barchart" width="${width}" height="${H}" viewBox="0 0 ${width} ${H}" role="img">${parts.join('')}</svg>
      <div class="bc-tip" hidden></div>
    </div>
    <details class="bc-table">
      <summary>View as table</summary>
      <table>
        <thead><tr><th></th>${series.map((s) => `<th>${esc(s.label)}</th>`).join('')}<th>Total</th></tr></thead>
        <tbody>${data.filter((d) => total(d) > 0).map((d) => `
          <tr><th>${esc(d.label)}</th>${series.map((s) => `<td>${d[s.key] ? esc(format(d[s.key])) : '–'}</td>`).join('')}<td>${esc(format(total(d)))}</td></tr>`).join('')}
        </tbody>
      </table>
    </details>`;

  // Tooltip: hover with a mouse, tap on touch screens.
  const wrap = container.querySelector('.bc-wrap');
  const tip = container.querySelector('.bc-tip');
  const svg = container.querySelector('svg');
  let pinned = null;

  const show = (i) => {
    const d = data[i];
    svg.querySelectorAll('.bc-col').forEach((g) => g.classList.toggle('dim', Number(g.dataset.i) !== i));
    tip.innerHTML = `
      <strong>${esc(d.label)}</strong>
      ${series.map((s) => `<div class="bc-tip-row"><i style="background:${s.color}"></i><span>${esc(s.label)}</span><b>${d[s.key] ? esc(format(d[s.key])) : '–'}</b></div>`).join('')}
      <div class="bc-tip-row total"><span>Total</span><b>${esc(format(total(d)))}</b></div>`;
    tip.hidden = false;
    const cx = pad.left + band * i + band / 2;
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.min(Math.max(0, cx - tw / 2), width - tw)}px`;
    const barTop = y(total(d));
    tip.style.top = `${Math.max(0, barTop - tip.offsetHeight - 8)}px`;
  };
  const hide = () => {
    tip.hidden = true;
    svg.querySelectorAll('.bc-col').forEach((g) => g.classList.remove('dim'));
  };

  svg.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const g = e.target.closest('.bc-col');
    if (g) show(Number(g.dataset.i));
  });
  wrap.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && pinned === null) hide(); });
  svg.addEventListener('click', (e) => {
    const g = e.target.closest('.bc-col');
    if (!g) { pinned = null; hide(); return; }
    const i = Number(g.dataset.i);
    if (pinned === i) { pinned = null; hide(); } else { pinned = i; show(i); }
  });
}
