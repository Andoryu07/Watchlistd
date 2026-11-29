// Diary logging: the "log a watch" sheet and the per-title diary list.

import * as db from '../db.js';
import { esc, uid, todayISO, formatDate } from '../utils.js';
import { openSheet, confirmSheet, toast, icons } from '../ui.js';
import { createRatingInput, starsHTML } from './rating.js';

const storeOf = (type) => (type === 'movie' ? 'movies' : 'shows');

export async function entriesFor(mediaId) {
  const list = await db.getByIndex('diary', 'mediaId', mediaId);
  return list.sort(compareEntries);
}

/** Newest first: by date, then time watched, then when it was logged. */
export function compareEntries(a, b) {
  return b.date.localeCompare(a.date) || (b.time || '').localeCompare(a.time || '') || (b.addedAt || '').localeCompare(a.addedAt || '');
}

/** Has this been watched before (so a new log counts as a rewatch)? */
export async function watchedBefore(item) {
  if (item.watched || item.rating !== null) return true;
  return (await entriesFor(item.id)).length > 0;
}

const nowTime = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * Open the log sheet for a movie/show. Pass `entry` to edit an existing one.
 * Resolves 'saved' | 'deleted' | undefined.
 */
export async function openLogSheet(item, entry = null, { openLink = false } = {}) {
  const existing = await entriesFor(item.id);
  const isNew = !entry;
  // Rewatch "unlocks" once the title has been watched at least once.
  const seenBefore = isNew
    ? Boolean(item.watched || item.rating !== null || existing.length)
    : existing.some((x) => x.id !== entry.id && x.date <= entry.date) || Boolean(entry.rewatch);
  const e = entry ? { ...entry } : {
    id: uid(),
    mediaType: item.type,
    mediaId: item.id,
    date: todayISO(),
    time: nowTime(),
    rating: item.rating,
    rewatch: seenBefore,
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
      <h2>${isNew ? (seenBefore ? 'Rewatch' : 'Log') : 'Edit entry'}: ${esc(item.title)}</h2>
      <p class="sheet-sub">${[item.year, existing.length ? `watched ${existing.length}× before` : ''].filter(Boolean).join(' · ')}</p>
      <div class="field-row">
        <div class="field"><label for="l-date">Watched on</label><input type="date" id="l-date" max="${todayISO()}"></div>
        <div class="field time-field"><label for="l-time">Time</label><input type="time" id="l-time"></div>
      </div>
      ${seasonOptions}
      <div class="field"><span class="label">Rating</span><div id="l-rating"></div></div>
      <label class="check rewatch-check" ${seenBefore ? '' : 'hidden'}><input type="checkbox" id="l-rewatch"> <span class="rewatch-icon">${icons.repeat}</span> This is a rewatch</label>
      <label class="check"><input type="checkbox" id="l-update" checked> Use this as my rating for “${esc(item.title)}”</label>
      <div class="field"><label for="l-note">Diary note</label><textarea id="l-note" placeholder="Where, with whom, first impressions…"></textarea></div>
      <button class="btn btn-primary btn-block" id="l-save">${isNew ? 'Save to diary' : 'Save'}</button>
      ${openLink ? `<a class="btn btn-block" href="#/${item.type}/${item.id}" style="margin-top:10px">Open ${esc(item.title)}</a>` : ''}
      ${isNew ? '' : `<button class="btn btn-danger btn-block" id="l-delete" style="margin-top:10px">${icons.trash} Delete entry</button>`}`);

    const $ = (s) => sheet.querySelector(s);
    $('#l-date').value = e.date;
    $('#l-time').value = e.time || '';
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
      e.time = $('#l-time').value || '';
      e.rating = rating;
      e.rewatch = seenBefore && $('#l-rewatch').checked;
      e.note = $('#l-note').value.trim();
      e.season = $('#l-season') && $('#l-season').value ? Number($('#l-season').value) : null;
      await db.put('diary', e);

      let dirty = Boolean(item.preview); // logging saves an unsaved preview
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
      <span class="mini-date">${formatDate(e.date)}${e.time ? ` <span class="faint">${e.time}</span>` : ''}</span>
      <span class="mini-what">${e.season ? `Season ${e.season}` : ''}</span>
      ${e.rewatch ? `<span class="mini-icon rewatch-icon" title="Rewatch">${icons.repeat}</span>` : ''}
      ${e.note ? `<span class="mini-icon" title="Has note">${icons.text}</span>` : ''}
      ${e.rating !== null ? starsHTML(e.rating) : ''}
    </li>`).join('')}</ul>`;
}

/** Render the "Your diary" card for a title and wire up the Log button. */
export async function mountDiarySection(root, item, onSaved = () => {}) {
  const slot = root.querySelector('.action-slot');
  // "Log" for a first watch; becomes "Rewatch" once you've seen it.
  const syncLogBtn = async () => {
    if (!slot) return;
    const again = await watchedBefore(item);
    slot.innerHTML = `<button class="action log ${again ? 'again' : ''}" id="log-btn">${again ? icons.repeat : icons.calendar}<span>${again ? 'Rewatch' : 'Log'}</span></button>`;
    slot.querySelector('#log-btn').onclick = async () => {
      if ((await openLogSheet(item)) === 'saved') {
        onSaved();
        draw();
      }
    };
  };
  const onDb = (e) => { if (e.detail.record === item) syncLogBtn(); };
  window.addEventListener('db-saved', onDb);
  window.addEventListener('hashchange', () => window.removeEventListener('db-saved', onDb), { once: true });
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

  await syncLogBtn();
  await draw();
  return { refresh: draw };
}

/**
 * After changing a title's rating, offer to apply it to diary entries that
 * still have a different rating. Renders into `slot`; refresh() redraws the
 * diary card afterwards.
 */
export async function offerDiaryRatingSync(slot, item, value, refresh = () => {}) {
  if (!slot) return;
  slot.innerHTML = '';
  if (value === null || value === undefined) return;
  const entries = await entriesFor(item.id);
  const differ = entries.filter((e) => e.rating !== value);
  if (!differ.length) return;
  const latest = entries[0];
  const latestDiffers = latest.rating !== value;
  const fmt = (r) => (r === null ? 'unrated' : `rated ${r.toFixed(1)}`);
  slot.innerHTML = `
    <div class="rating-sync">
      <span class="rs-icon">${icons.calendar}</span>
      <span class="rs-text">${latestDiffers
        ? `Your latest diary entry (${formatDate(latest.date)}) is ${fmt(latest.rating)}.`
        : `${differ.length} older diary ${differ.length === 1 ? 'entry has' : 'entries have'} a different rating.`}
        Update to <b>${value.toFixed(1)}</b>?</span>
      <span class="rs-actions">
        ${latestDiffers ? '<button class="btn btn-sm btn-primary" data-sync="latest">Update latest</button>' : ''}
        ${differ.length > (latestDiffers ? 1 : 0) ? `<button class="btn btn-sm" data-sync="all">Update all ${differ.length}</button>` : ''}
        <button class="btn btn-sm btn-ghost" data-sync="no" aria-label="Dismiss">Not now</button>
      </span>
    </div>`;
  slot.querySelectorAll('[data-sync]').forEach((b) => {
    b.onclick = async () => {
      const mode = b.dataset.sync;
      if (mode !== 'no') {
        const targets = mode === 'latest' ? [latest] : differ;
        for (const e of targets) await db.put('diary', { ...e, rating: value });
        toast(`Updated ${targets.length === 1 ? 'diary entry' : `${targets.length} diary entries`} to ${value.toFixed(1)}`);
        await refresh();
      }
      slot.innerHTML = '';
    };
  });
}
