// 10-star rating input with decimal support.
// Tap/drag across the stars to rate in 0.5 steps; the number box takes
// any value from 1.0 to 10.0 with one decimal.

import { esc, normalizeRating, formatRating, ratingBand } from '../utils.js';
import { pop, haptic } from '../motion.js';

const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/></svg>';
const starRow = STAR.repeat(10);

/** Read-only star display (HTML string). */
export function starsHTML(value, cls = '') {
  const pct = value ? (value / 10) * 100 : 0;
  return `<span class="stars ${cls}" aria-label="${value ? `${formatRating(value)} out of 10` : 'Not rated'}">
    <span class="stars-base">${starRow}</span>
    <span class="stars-fill" style="width:${pct}%">${starRow}</span>
  </span>`;
}

/** Coloured score badge (HTML string). */
export function scoreHTML(value, cls = '') {
  const band = ratingBand(value);
  if (!band) return `<span class="score score-empty ${cls}">–</span>`;
  return `<span class="score ${cls}" style="background:${band.color};color:${band.text}">${esc(formatRating(value))}</span>`;
}

/** Circular score ring (HTML string), used in detail page headers. */
export function scoreRingHTML(value, label = 'Yours') {
  const band = ratingBand(value);
  const C = 2 * Math.PI * 27;
  const offset = value ? C * (1 - value / 10) : C;
  return `<div class="ring" aria-label="${value ? `Your score ${formatRating(value)}` : 'Not rated yet'}">
    <svg viewBox="0 0 64 64"><circle class="ring-track" cx="32" cy="32" r="27"/>
      <circle class="ring-bar" cx="32" cy="32" r="27" stroke="${band ? band.color : 'transparent'}"
        stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/></svg>
    <div class="ring-value">${value ? formatRating(value) : '–'}<small>${label}</small></div>
  </div>`;
}

/**
 * Create an interactive rating control.
 * onChange(value|null) fires when the user commits a value.
 */
export function createRatingInput({ value = null, onChange = () => {}, label = 'Rating' } = {}) {
  const el = document.createElement('div');
  el.className = 'rating-input';
  el.innerHTML = `
    <div class="stars stars-lg" role="slider" tabindex="0" aria-label="${esc(label)}" aria-valuemin="1" aria-valuemax="10">
      <span class="stars-base">${starRow}</span>
      <span class="stars-fill">${starRow}</span>
    </div>
    <div class="rating-controls">
      <input type="text" inputmode="decimal" class="rating-number" aria-label="${esc(label)} (number)" placeholder="–">
      <span class="faint">/ 10</span>
      <button type="button" class="btn btn-sm btn-ghost rating-clear">Clear</button>
    </div>`;

  const stars = el.querySelector('.stars');
  const fill = el.querySelector('.stars-fill');
  const num = el.querySelector('.rating-number');
  const clearBtn = el.querySelector('.rating-clear');
  let current = normalizeRating(value);

  function paint(v) {
    fill.style.width = v ? `${(v / 10) * 100}%` : '0%';
    stars.setAttribute('aria-valuenow', v ?? 0);
    stars.setAttribute('aria-valuetext', v ? `${formatRating(v)} out of 10` : 'Not rated');
    const band = ratingBand(v);
    num.style.borderColor = band ? band.color : '';
    clearBtn.hidden = v === null;
  }

  function set(v, commit = true) {
    current = normalizeRating(v);
    paint(current);
    num.value = current === null ? '' : formatRating(current);
    if (commit) {
      if (current !== null) pop(stars, 'pulse');
      haptic();
      onChange(current);
    }
  }

  function valueAt(clientX) {
    const rect = stars.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;
    return Math.min(10, Math.max(1, Math.ceil(ratio * 20) / 2));
  }

  let dragging = false;
  let dragValue = null;
  stars.addEventListener('pointerdown', (e) => {
    dragging = true;
    stars.setPointerCapture(e.pointerId);
    dragValue = valueAt(e.clientX);
    paint(dragValue);
    num.value = formatRating(dragValue);
  });
  stars.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dragValue = valueAt(e.clientX);
    paint(dragValue);
    num.value = formatRating(dragValue);
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    set(dragValue);
  };
  stars.addEventListener('pointerup', endDrag);
  stars.addEventListener('pointercancel', () => { dragging = false; set(current, false); });

  stars.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 1 : 0.1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); set((current ?? 0) + step); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); set((current ?? 1) - step); }
  });

  num.addEventListener('change', () => set(num.value));
  num.addEventListener('keydown', (e) => { if (e.key === 'Enter') num.blur(); });
  clearBtn.addEventListener('click', () => set(null));

  set(current, false);
  el.getValue = () => current;
  el.setValue = (v) => set(v, false);
  return el;
}
