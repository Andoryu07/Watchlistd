// Diary logging: the "log a watch" sheet and the per-title diary list.

import * as db from '../db.js';
import { esc, uid, todayISO, formatDate } from '../utils.js';
import { openSheet, confirmSheet, toast, icons } from '../ui.js';
import { createRatingInput, starsHTML } from './rating.js';

const storeOf = (type) => (type === 'movie' ? 'movies' : 'shows');

export async function entriesFor(mediaId) {
  const list = await db.getByIndex('diary', 'mediaId', mediaId);
  return list.sort((a, b) => b.date.localeCompare(a.date) || (b.addedAt || '').localeCompare(a.addedAt || ''));
}

/**
 * Open the log sheet for a movie/show. Pass `entry` to edit an existing one.
 * Resolves 'saved' | 'deleted' | undefined.
 */
export async function openLogSheet(item, entry = null, { openLink = false } = {}) {
  const existing = await entriesFor(item.id);
  const isNew = !entry;
  const e = entry ? { ...entry } : {
    id: uid(),
    mediaType: item.type,
    mediaId: item.id,
    date: todayISO(),
    rating: item.rating,
    rewatch: existing.length > 0 || Boolean(item.watched),
    season: null,
    note: '',
  };

  return openSheet((sheet, close) => {
    const seasonOptions = item.type === 'show'
      ? `<div class="field"><label for="l-season">What did you watch?</label>
          <select id="l-season">
            <option value="">Whole show</option>
            ${(item.seasons || []).map((s) => `<option value="${s.number}">Season ${s.number}</option>`).join('')}
          </select></div>`
      : '';
    sheet.insertAdjacentHTML('beforeend', `
      <h2>${isNew ? 'Log' : 'Edit entry'}: ${esc(item.title)}</h2>
      <p class="sheet-sub">${item.year || ''}</p>
      <div class="field"><label for="l-date">Watched on</label><input type="date" id="l-date" max="${todayISO()}"></div>
      ${seasonOptions}
      <div class="field"><span class="label">Rating</span><div id="l-rating"></div></div>
      <label class="check"><input type="checkbox" id="l-rewatch"> ${icons.repeat} I've watched this before</label>
      <label class="check"><input type="checkbox" id="l-update" checked> Use this as my rating for “${esc(item.title)}”</label>
      <div class="field"><label for="l-note">Diary note</label><textarea id="l-note" placeholder="Where, with whom, first impressions…"></textarea></div>
      <button class="btn btn-primary btn-block" id="l-save">${isNew ? 'Save to diary' : 'Save'}</button>
      ${openLink ? `<a class="btn btn-block" href="#/${item.type}/${item.id}" style="margin-top:10px">Open ${esc(item.title)}</a>` : ''}
      ${isNew ? '' : `<button class="btn btn-danger btn-block" id="l-delete" style="margin-top:10px">${icons.trash} Delete entry</button>`}`);

    const $ = (s) => sheet.querySelector(s);
    $('#l-date').value = e.date;
    $('#l-rewatch').checked = Boolean(e.rewatch);
    $('#l-note').value = e.note || '';
    if ($('#l-season')) $('#l-season').value = e.season ?? '';
    const updateRow = $('#l-update').closest('.check');
    let rating = e.rating;
    const syncUpdateRow = () => { updateRow.hidden = rating === null || rating === item.rating; };
    $('#l-rating').appendChild(createRatingInput({ value: rating, label: 'Rating', onChange: (v) => { rating = v; syncUpdateRow(); } }));
    syncUpdateRow();

    $('#l-save').onclick = async () => {
      e.date = $('#l-date').value || todayISO();
      e.rating = rating;
      e.rewatch = $('#l-rewatch').checked;
      e.note = $('#l-note').value.trim();
      e.season = $('#l-season') && $('#l-season').value ? Number($('#l-season').value) : null;
      await db.put('diary', e);

      let dirty = false;
      if (!item.watched) { item.watched = true; dirty = true; }
      if (item.watchlist) { item.watchlist = false; dirty = true; }
      if (rating !== null && !updateRow.hidden && $('#l-update').checked) { item.rating = rating; dirty = true; }
      if (dirty) await db.put(storeOf(item.type), item);

      toast(isNew ? 'Added to diary' : 'Entry updated');
      close('saved');
    };

    if (!isNew) {
      $('#l-delete').onclick = async () => {
        if (await confirmSheet({ title: 'Delete this diary entry?' })) {
          await db.del('diary', e.id);
          toast('Entry deleted');
          close('deleted');
        }
      };
    }
  });
}

export function diaryRowsHTML(entries) {
  if (!entries.length) return '<p class="hint">No diary entries yet. Use “Log” to record when you watched it.</p>';
  return `<ul class="mini-diary">${entries.map((e) => `
    <li data-entry="${e.id}">
      <span class="mini-date">${formatDate(e.date)}</span>
      <span class="mini-what">${e.season ? `Season ${e.season}` : ''}</span>
      ${e.rewatch ? `<span class="mini-icon" title="Rewatch">${icons.repeat}</span>` : ''}
      ${e.note ? `<span class="mini-icon" title="Has note">${icons.text}</span>` : ''}
      ${e.rating !== null ? starsHTML(e.rating) : ''}
    </li>`).join('')}</ul>`;
}

/** Render the "Your diary" card for a title and wire up the Log button. */
export async function mountDiarySection(root, item, onSaved = () => {}) {
  const slot = root.querySelector('.action-slot');
  if (slot) {
    slot.innerHTML = `<button class="action log" id="log-btn">${icons.calendar}<span>Log</span></button>`;
  }
  let container = root.querySelector('#diary-card');
  if (!container) {
    container = document.createElement('section');
    container.className = 'card';
    container.id = 'diary-card';
    const anchor = root.querySelector('#diary-anchor');
    anchor ? anchor.replaceWith(container) : root.appendChild(container);
  }

  async function draw() {
    const entries = await entriesFor(item.id);
    container.innerHTML = `
      <div class="card-head">
        <h2 class="card-title">Diary</h2>
        <span class="faint small">${entries.length ? `Watched ${entries.length}×` : ''}</span>
      </div>
      ${diaryRowsHTML(entries)}`;
    container.querySelectorAll('[data-entry]').forEach((li) => {
      li.onclick = async () => {
        const entry = entries.find((x) => x.id === li.dataset.entry);
        const res = await openLogSheet(item, entry);
        if (res === 'saved') onSaved();
        draw();
      };
    });
  }

  root.querySelector('#log-btn')?.addEventListener('click', async () => {
    if ((await openLogSheet(item)) === 'saved') {
      onSaved();
      draw();
    }
  });

  await draw();
}
