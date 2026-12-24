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
export function scoreRingHTML(value, label = value ? 'Yours' : 'Rate', who = 'Your score') {
  const band = ratingBand(value);
  const C = 2 * Math.PI * 27;
  const offset = value ? C * (1 - value / 10) : C;
  return `<div class="ring" aria-label="${value ? `${who} ${formatRating(value)}` : `${who}: none yet`}">
    <svg viewBox="0 0 64 64"><circle class="ring-track" cx="32" cy="32" r="27"/>
      <circle class="ring-bar" cx="32" cy="32" r="27" stroke="${band ? band.color : 'transparent'}"
        stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/></svg>
    <div class="ring-value">${value ? formatRating(value) : '–'}<small>${label}</small></div>
  </div>`;
}

/**
 * Create an interactive rating control: a 1–10 slider (0.1 steps) with an
 * editable number next to it, quick-pick ticks for whole numbers and a Clear
 * button. onChange(value|null) fires when the user commits a value.
 */
export function createRatingInput({ value = null, onChange = () => {}, label = 'Rating' } = {}) {
  const el = document.createElement('div');
  el.className = 'rating-input';
  el.innerHTML = `
    <div class="rating-row">
      <div class="rating-slider">
        <input type="range" min="1" max="10" step="0.1" aria-label="${esc(label)}">
        <div class="rating-ticks" aria-hidden="true">
          ${Array.from({ length: 10 }, (_, i) => `<button type="button" tabindex="-1" data-tick="${i + 1}" style="--i:${i}">${i + 1}</button>`).join('')}
        </div>
      </div>
      <label class="rating-value">
        <input type="text" inputmode="decimal" class="rating-number" aria-label="${esc(label)} (number)" placeholder="–" maxlength="4">
        <span class="rating-star">${STAR}</span>
      </label>
    </div>
    <div class="rating-foot">
      <span class="rating-band"></span>
      <button type="button" class="btn btn-sm btn-ghost rating-clear">Clear</button>
    </div>`;

  const range = el.querySelector('input[type="range"]');
  const num = el.querySelector('.rating-number');
  const valueBox = el.querySelector('.rating-value');
  const bandEl = el.querySelector('.rating-band');
  const clearBtn = el.querySelector('.rating-clear');
  let current = normalizeRating(value);
  let lastWhole = null;

  function paint(v) {
    const band = ratingBand(v);
    const pct = v === null ? 50 : ((v - 1) / 9) * 100;
    el.classList.toggle('unrated', v === null);
    el.style.setProperty('--pct', `${pct}%`);
    el.style.setProperty('--band', band ? band.color : 'var(--text-faint)');
    range.value = v === null ? 5.5 : v;
    range.setAttribute('aria-valuetext', v === null ? 'Not rated' : `${formatRating(v)} out of 10`);
    bandEl.textContent = band ? band.label : 'Not rated · drag the slider or type a score';
    clearBtn.hidden = v === null;
    el.querySelectorAll('[data-tick]').forEach((t) => t.classList.toggle('on', v !== null && Number(t.dataset.tick) <= v));
  }

  function set(v, commit = true) {
    current = normalizeRating(v);
    paint(current);
    num.value = current === null ? '' : formatRating(current);
    if (commit) {
      if (current !== null) pop(valueBox, 'pulse');
      haptic();
      onChange(current);
    }
  }

  // Live preview while dragging; commit on release.
  range.addEventListener('input', () => {
    const v = normalizeRating(range.value);
    paint(v);
    num.value = formatRating(v);
    const whole = Math.floor(v);
    if (whole !== lastWhole) { haptic(4); lastWhole = whole; }
  });
  range.addEventListener('change', () => set(range.value));
  // An unrated slider can be tapped without moving: commit the shown value.
  range.addEventListener('pointerup', () => {
    setTimeout(() => { if (current === null) set(range.value); }, 0);
  });

  el.querySelector('.rating-ticks').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tick]');
    if (t) set(Number(t.dataset.tick));
  });

  num.addEventListener('focus', () => num.select());
  num.addEventListener('change', () => set(num.value));
  num.addEventListener('keydown', (e) => { if (e.key === 'Enter') num.blur(); });
  clearBtn.addEventListener('click', () => set(null));

  set(current, false);
  el.getValue = () => current;
  el.setValue = (v) => set(v, false);
  return el;
}
