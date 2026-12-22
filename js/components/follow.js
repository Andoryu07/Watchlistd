// "Notify me" on title pages: a strip under the action buttons for movies
// that aren't out yet and shows with episodes still to come.

import { openSheet, toast, icons } from '../ui.js';
import { esc, formatDate, todayISO, parseISODate } from '../utils.js';
import { haptic } from '../motion.js';
import * as notify from '../notify.js';

const dayName = (d) => {
  const days = Math.round((parseISODate(d) - parseISODate(todayISO())) / 864e5);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 1 && days < 7) return parseISODate(d).toLocaleDateString(undefined, { weekday: 'long' });
  return formatDate(d, { day: 'numeric', month: 'short', year: parseISODate(d).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

/** Does this title get a strip at all? */
export function canFollow(item) {
  if (!item.sourceId) return false;
  return item.type === 'movie' ? notify.isUnreleased(item) || Boolean(item.notify) : notify.hasMoreToCome(item) || Boolean(item.notify);
}

export function releaseStripHTML(item) {
  if (!canFollow(item)) return '<div id="release-strip"></div>';
  let when;
  if (item.type === 'movie') {
    const d = item.releaseDate;
    when = d ? (d > todayISO() ? `Out <b>${esc(dayName(d))}</b>` : `Out since ${esc(formatDate(d))}`) : 'Release date <b>not announced</b>';
  } else {
    const next = notify.upcomingEpisodes(item)[0];
    when = next ? `Next: <b>S${next.season}E${next.number}</b> · ${esc(dayName(next.airdate))}` : 'No new episodes <b>announced</b> yet';
  }
  const on = Boolean(item.notify);
  return `
    <div class="release-strip ${on ? 'on' : ''}" id="release-strip">
      <div class="rs-when">${icons.calendar}<span>${when}</span></div>
      <button class="btn btn-sm ${on ? 'btn-primary' : ''} rs-btn" id="rs-btn" aria-pressed="${on}">
        ${icons.bell}<span>${on ? esc(notify.followLabel(item)) : 'Notify me'}</span>${item.type === 'show' ? '<svg class="rs-caret" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>' : ''}
      </button>
    </div>`;
}

/** Wire the strip. `onChange()` runs after following changed (e.g. redraw episode bells). */
export function bindRelease(root, item, onChange = () => {}) {
  const btn = root.querySelector('#rs-btn');
  if (!btn) return;
  btn.onclick = async () => {
    if (item.type === 'show') {
      await openFollowSheet(item);
    } else if (item.notify) {
      await notify.unfollow(item);
      toast('You won\'t be notified');
    } else {
      await notify.follow(item);
      toast(item.releaseDate ? `We'll let you know on ${formatDate(item.releaseDate)}` : 'We\'ll let you know when it comes out');
      haptic();
    }
    redrawStrip(root, item);
    onChange();
  };
}

export function redrawStrip(root, item) {
  const old = root.querySelector('#release-strip');
  if (!old) return;
  old.outerHTML = releaseStripHTML(item);
  bindRelease(root, item, root.__followChange || (() => {}));
}

/** Sheet for shows: every new episode / only the ones you pick / off. */
export function openFollowSheet(show) {
  return openSheet((sheet, close) => {
    const mode = show.notify ? show.notify.mode : 'off';
    const next = notify.upcomingEpisodes(show);
    sheet.insertAdjacentHTML('beforeend', `
      <h2>Notify me about ${esc(show.title)}</h2>
      <p class="sheet-sub">${next.length ? `${next.length} episode${next.length === 1 ? '' : 's'} announced so far` : 'No new episodes announced yet: you\'ll hear when they air'}</p>
      <div class="menu follow-menu">
        <button class="menu-item ${mode === 'all' ? 'active' : ''}" data-mode="all">${icons.bell}<span><b>Every new episode</b><small class="faint">Including ones announced later. Mute single episodes with their bell.</small></span></button>
        <button class="menu-item ${mode === 'picked' ? 'active' : ''}" data-mode="picked">${icons.check}<span><b>Only episodes I pick</b><small class="faint">Tap the bell next to an upcoming episode in the list.</small></span></button>
        <button class="menu-item ${mode === 'off' ? 'active' : ''}" data-mode="off">${icons.bellOff}<span><b>Off</b><small class="faint">No notifications for this show.</small></span></button>
      </div>`);
    sheet.querySelectorAll('[data-mode]').forEach((b) => {
      b.onclick = async () => {
        const m = b.dataset.mode;
        if (m === mode) { close(); return; }
        if (m === 'off') {
          await notify.unfollow(show);
          toast('Notifications off');
        } else if (m === 'all') {
          await notify.follow(show, 'all');
          toast('You\'ll be notified about every new episode');
          haptic();
        } else {
          // Keep what was already picked (or start with the next episode).
          const picked = show.notify?.mode === 'picked' ? show.notify.picked : next.length ? [notify.epKey(next[0].season, next[0].number)] : [];
          await notify.follow(show, 'picked', { picked });
          toast(picked.length ? 'Now tap the bells of the episodes you want' : 'Tap the bells of the episodes you want');
        }
        close();
      };
    });
  });
}
