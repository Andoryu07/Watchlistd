// Watch activity calendar: one square per day, columns are weeks (Mon–Sun),
// shaded by how long you watched that day (single hue, light → strong).

import { esc, todayISO, parseISODate } from '../utils.js';
import { formatMinutes } from '../stats.js';

const LEVELS = [1, 60, 120, 240]; // minutes for levels 1–4
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function level(min) {
  let l = 0;
  LEVELS.forEach((t, i) => { if (min >= t) l = i + 1; });
  return l;
}

/**
 * events: watch events from stats.collectWatches().
 * year: 'YYYY' to show that calendar year, or null for the last 12 months.
 */
export function activityHTML(events, year = null) {
  const perDay = new Map();
  for (const e of events) {
    if (!e.date) continue;
    const d = perDay.get(e.date) || { minutes: 0, movies: 0, episodes: 0 };
    d.minutes += e.minutes || 0;
    d[e.kind === 'movie' ? 'movies' : 'episodes']++;
    perDay.set(e.date, d);
  }

  const today = parseISODate(todayISO());
  let start;
  let end;
  if (year) {
    start = new Date(Number(year), 0, 1);
    end = new Date(Number(year), 11, 31);
  } else {
    end = today;
    start = new Date(today.getFullYear(), today.getMonth() - 11, 1);
  }
  // Align the first column to a Monday.
  const first = new Date(start);
  first.setDate(first.getDate() - ((first.getDay() + 6) % 7));

  const weeks = [];
  const months = [];
  let activeDays = 0;
  let total = 0;
  for (let d = new Date(first); d <= end; d.setDate(d.getDate() + 7)) {
    const col = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(d);
      day.setDate(day.getDate() + i);
      const key = iso(day);
      const inRange = day >= start && day <= end;
      const info = perDay.get(key);
      if (inRange && info) { activeDays++; total += info.minutes; }
      col.push({ key, day, inRange, info, future: day > today });
      if (inRange && day.getDate() === 1) months.push({ col: weeks.length, label: day.toLocaleDateString(undefined, { month: 'short' }) });
    }
    weeks.push(col);
  }

  const cell = (c) => {
    if (!c.inRange) return '<i class="ac-cell out"></i>';
    const lvl = c.info ? Math.max(1, level(c.info.minutes)) : 0;
    const label = c.day.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const what = c.info
      ? [c.info.movies ? `${c.info.movies} movie${c.info.movies > 1 ? 's' : ''}` : '', c.info.episodes ? `${c.info.episodes} episode${c.info.episodes > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ')
      : 'Nothing watched';
    const time = c.info && c.info.minutes ? ` · ${formatMinutes(c.info.minutes)}` : '';
    return `<i class="ac-cell l${lvl}${c.future ? ' future' : ''}" title="${esc(`${label}: ${what}${time}`)}"></i>`;
  };

  return `
    <div class="ac-head">
      <h2 class="card-title">Activity ${year ? `in ${esc(year)}` : '· last 12 months'}</h2>
      <span class="faint small">${activeDays} active day${activeDays === 1 ? '' : 's'}${total ? ` · ${esc(formatMinutes(total))}` : ''}</span>
    </div>
    <div class="ac-scroll">
      <div class="ac-grid" style="--weeks:${weeks.length}">
        <div class="ac-months">${months.map((m) => `<span style="grid-column:${m.col + 1}">${esc(m.label)}</span>`).join('')}</div>
        <div class="ac-days"><span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span></div>
        <div class="ac-weeks">${weeks.map((w) => `<div class="ac-week">${w.map(cell).join('')}</div>`).join('')}</div>
      </div>
    </div>
    <div class="ac-legend"><span>Less</span><i class="ac-cell l0"></i><i class="ac-cell l1"></i><i class="ac-cell l2"></i><i class="ac-cell l3"></i><i class="ac-cell l4"></i><span>More</span></div>`;
}

/** Scroll the calendar so the most recent weeks are visible (phones). */
export function scrollActivityToEnd(root) {
  const sc = root.querySelector('.ac-scroll');
  if (sc) sc.scrollLeft = sc.scrollWidth;
}
