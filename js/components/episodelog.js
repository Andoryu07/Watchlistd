// Logging one episode: when you watched it, your rating and a note. Opened by
// "Continue watching", the checkmarks in the season list and diary rows.

import * as db from '../db.js';
import { esc, todayISO, formatDate } from '../utils.js';
import { openSheet, confirmSheet, toast, icons } from '../ui.js';
import { createRatingInput } from './rating.js';
import { haptic } from '../motion.js';

export const episodeCode = (s, e) => `S${String(s).padStart(2, '0')}E${String(e).padStart(2, '0')}`;
export const isSeen = (e) => Boolean(e.watched || e.rating !== null);

const nowTime = () => new Date().toTimeString().slice(0, 5);

/**
 * Watched episodes as diary entries, for the ones with a date. They aren't
 * stored in the diary: the episode itself has the date, rating and note.
 */
export function episodeEntries(shows) {
  const out = [];
  for (const show of shows) {
    for (const s of show.seasons || []) {
      for (const e of s.episodes) {
        if (!isSeen(e) || !e.watchedAt) continue;
        out.push({
          id: `ep:${show.id}:${s.number}:${e.number}`, mediaType: 'show', mediaId: show.id, date: e.watchedAt, time: e.watchedTime || '',
          rating: e.rating, note: e.note || '', season: s.number, episode: e.number, title: e.title,
          addedAt: `0-${String(s.number).padStart(4, '0')}-${String(e.number).padStart(5, '0')}`, // order within a day
        });
      }
    }
  }
  return out;
}

/** The same episode in a freshly loaded copy of its show ([season, episode] or null). */
export function findEpisode(show, seasonNumber, episodeNumber) {
  const season = show?.seasons.find((s) => s.number === seasonNumber);
  const ep = season?.episodes.find((e) => e.number === episodeNumber);
  return ep ? { season, ep } : null;
}

/**
 * Ask for the date, rating and note of an episode and save it. `show` is
 * changed in place and stored. The rating is asked for before saving; you can
 * still choose to save without one. Closing the sheet changes nothing.
 * Resolves 'saved' | 'removed' | undefined.
 */
export function openEpisodeLog(show, season, ep, { openLink = false } = {}) {
  const editing = isSeen(ep);
  const code = episodeCode(season.number, ep.number);
  const title = ep.title && !/^episode \d+$/i.test(ep.title) ? ep.title : `Episode ${ep.number}`;
  return openSheet((sheet, close) => {
    sheet.insertAdjacentHTML('beforeend', `
      <h2>${esc(title)}</h2>
      <p class="sheet-sub">${esc(show.title)} · ${code}${ep.airdate ? ` · aired ${formatDate(ep.airdate)}` : ''}</p>
      <div class="field"><span class="label">Your rating</span><div id="el-rating"></div></div>
      <div class="field-row">
        <div class="field"><label for="el-date">Watched on</label><input type="date" id="el-date" max="${todayISO()}"></div>
        <div class="field time-field"><label for="el-time">Time</label><input type="time" id="el-time"></div>
      </div>
      <div class="field"><label for="el-note">Note</label><textarea id="el-note" placeholder="Thoughts on this episode"></textarea></div>
      <button class="btn btn-primary btn-block" id="el-save"></button>
      ${editing ? '' : '<button class="btn btn-ghost btn-block" id="el-skip">Save without a rating</button>'}
      ${openLink ? `<a class="btn btn-block" href="#/show/${show.id}" style="margin-top:10px">Open ${esc(show.title)}</a>` : ''}
      ${editing ? `<button class="btn btn-danger btn-block" id="el-remove" style="margin-top:10px">${icons.trash} Mark as not watched</button>` : ''}`);
    const $ = (s) => sheet.querySelector(s);
    let rating = ep.rating;
    $('#el-date').value = ep.watchedAt || todayISO();
    $('#el-time').value = ep.watchedTime || (editing ? '' : nowTime());
    $('#el-note').value = ep.note || '';
    const saveBtn = $('#el-save');
    const sync = () => {
      const missing = rating === null && !editing;
      saveBtn.disabled = missing;
      saveBtn.textContent = missing ? 'Rate it to save' : 'Save';
      if ($('#el-skip')) $('#el-skip').hidden = !missing;
    };
    $('#el-rating').appendChild(createRatingInput({ value: rating, label: 'Episode rating', onChange: (v) => { rating = v; sync(); } }));
    sync();

    const save = async () => {
      Object.assign(ep, {
        rating, watched: true, watchedAt: $('#el-date').value || todayISO(), watchedTime: $('#el-time').value || '', note: $('#el-note').value.trim(),
      });
      show.watched = true;
      await db.put('shows', show);
      haptic();
      toast(`${code} ${editing ? 'updated' : 'logged'}${rating !== null ? ` · ${rating.toFixed(1)}` : ''}`);
      close('saved');
    };
    saveBtn.onclick = save;
    if ($('#el-skip')) $('#el-skip').onclick = save;
    if ($('#el-remove')) {
      $('#el-remove').onclick = async () => {
        if (!(await confirmSheet({ title: `Mark ${code} as not watched?`, message: 'Its rating, date and note are removed too.', confirmLabel: 'Not watched' }))) return;
        Object.assign(ep, { rating: null, watched: false, watchedAt: null, watchedTime: '', note: '' });
        await db.put('shows', show);
        toast(`${code} marked as not watched`);
        close('removed');
      };
    }
  });
}
