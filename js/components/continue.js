// "Continue watching": shows you've started, with the next episode to watch.

import * as db from '../db.js';
import { esc, todayISO } from '../utils.js';
import { icons } from '../ui.js';
import { pop } from '../motion.js';
import { openEpisodeLog, findEpisode, isSeen, episodeCode as code } from './episodelog.js';

/** In-progress shows with their next unwatched (already aired) episode. */
export function inProgress(shows) {
  const today = todayISO();
  const out = [];
  for (const show of shows) {
    const eps = show.seasons.flatMap((s) => s.episodes.map((e) => ({ s: s.number, e })));
    const seen = eps.filter((x) => isSeen(x.e));
    if (!seen.length || seen.length === eps.length) continue;
    const lastIdx = eps.reduce((m, x, i) => (isSeen(x.e) ? i : m), -1);
    const aired = (x) => !x.e.airdate || x.e.airdate <= today;
    const next = eps.slice(lastIdx + 1).find((x) => !isSeen(x.e) && aired(x)) || eps.find((x) => !isSeen(x.e) && aired(x));
    if (!next) continue;
    const last = seen.filter((x) => x.e.watchedAt).map((x) => `${x.e.watchedAt} ${x.e.watchedTime || '00:00'} ${show.updatedAt || ''}`).sort().at(-1) || show.updatedAt || '';
    out.push({ show, next, seen: seen.length, total: eps.length, last });
  }
  return out.sort((a, b) => b.last.localeCompare(a.last)).slice(0, 12);
}

function cardHTML({ show, next, seen, total }, i) {
  const img = next.e.still || show.backdrop || show.poster;
  return `
    <article class="cw-card" data-i="${i}" data-id="${show.id}">
      <a class="cw-link" href="#/show/${show.id}" aria-label="${esc(show.title)}">
        <div class="cw-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : icons.tv}</div>
        <div class="cw-body">
          <div class="cw-show">${esc(show.title)}</div>
          <div class="cw-ep"><b>${code(next.s, next.e.number)}</b> ${esc(next.e.title || `Episode ${next.e.number}`)}</div>
          <div class="cw-progress"><i style="width:${(seen / total) * 100}%"></i></div>
          <div class="cw-count faint small">${seen}/${total} watched</div>
        </div>
      </a>
      <button class="cw-check" data-check aria-label="Log ${code(next.s, next.e.number)}" title="Log this episode">${icons.check}</button>
    </article>`;
}

/** Render the row into `container` (empty when nothing is in progress). */
export function mountContinueWatching(container, shows) {
  let list = inProgress(shows);
  const draw = () => {
    container.innerHTML = list.length ? `
      <section class="cw">
        <div class="section-head"><h2 class="section-title">Continue watching</h2></div>
        <div class="cw-row">${list.map(cardHTML).join('')}</div>
      </section>` : '';
  };
  container.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-check]');
    if (!btn) return;
    e.preventDefault();
    const { show, next } = list[Number(btn.closest('.cw-card').dataset.i)];
    // Work on what's stored now; this list may be a while old.
    const fresh = await db.get('shows', show.id);
    const found = findEpisode(fresh, next.s, next.e.number);
    if (!found || (await openEpisodeLog(fresh, found.season, found.ep)) !== 'saved') return;
    pop(btn);
    shows.splice(shows.findIndex((x) => x.id === fresh.id), 1, fresh);
    setTimeout(() => {
      list = inProgress(shows);
      draw();
    }, 350);
  });
  draw();
}
