// Small shared helpers.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape a value for safe interpolation into HTML. */
export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (c) => ESC[c]);
}

/** Random, sortable-enough id for local records. */
export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Today's date as YYYY-MM-DD in local time. */
export function todayISO() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

/** Parse a YYYY-MM-DD string as a local date (not UTC). */
export function parseISODate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatDate(s, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!s) return '';
  return parseISODate(s).toLocaleDateString(undefined, opts);
}

/** Clamp and round a rating to one decimal in [1, 10]; null for empty. */
export function normalizeRating(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return Math.round(Math.min(10, Math.max(1, n)) * 10) / 10;
}

export function formatRating(r) {
  return r === null || r === undefined ? '–' : Number(r).toFixed(1);
}

export function average(values) {
  const nums = values.filter((v) => typeof v === 'number');
  if (!nums.length) return null;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10;
}

/** Rating bands used for colouring scores and the episode graph. */
export const RATING_BANDS = [
  { min: 9, label: 'Awesome', color: '#009e47', text: '#fff' },
  { min: 8, label: 'Great', color: '#2fd35f', text: '#04210d' },
  { min: 7, label: 'Good', color: '#ffd400', text: '#231c00' },
  { min: 6, label: 'Regular', color: '#ff8a00', text: '#2a1300' },
  { min: 5, label: 'Bad', color: '#ff3b30', text: '#fff' },
  { min: 0, label: 'Garbage', color: '#a634e8', text: '#fff' },
];

export function ratingBand(r) {
  if (r === null || r === undefined) return null;
  return RATING_BANDS.find((b) => r >= b.min);
}

export function debounce(fn, ms = 300) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function pluralize(n, word, plural = word + 's') {
  return `${n} ${n === 1 ? word : plural}`;
}

// Colours for typographic placeholder posters (titles without artwork).
const PLACEHOLDER_COLORS = ['#c6f432', '#ff6a45', '#7b8cff', '#ffcb2e', '#ff8ad8', '#45e0b0', '#b18cff', '#6fd0ff'];

/** A stand-in poster: the title set big on a colour picked from the title. */
export function placeholderPosterHTML(title = '', year = null) {
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const words = title.trim().split(/\s+/);
  const longest = Math.max(...words.map((w) => w.length));
  // Smaller type for long titles, and for long single words so they don't break mid-word
  const size = title.length > 28 || longest > 11 ? 'xs' : title.length > 16 || words.length > 3 || longest > 8 ? 'sm' : '';
  return `<span class="poster-ph ${size}" style="--ph:${PLACEHOLDER_COLORS[h % PLACEHOLDER_COLORS.length]}">`
    + `<span class="poster-title">${esc(title)}</span>${year ? `<span class="poster-year">${esc(String(year))}</span>` : ''}</span>`;
}
