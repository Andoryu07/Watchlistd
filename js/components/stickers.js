// Rating stickers for poster tiles: IMDb on top, TMDB (or TVmaze) below,
// stacked in the bottom-right corner. Titles that aren't out yet and have no
// ratings show their release date instead.

import { esc, todayISO } from '../utils.js';

const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);

function upcomingLabel(date) {
  const d = new Date(`${date}T00:00:00`);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'short' } : { month: 'short', year: 'numeric' });
}

/**
 * { imdb, tmdb, source, date }: imdb / tmdb are numbers (or null), source
 * names the public rating ("TMDB" / "TVmaze"), date is a release date
 * ("YYYY-MM-DD") used when there are no ratings yet.
 */
export function stickersHTML({ imdb = null, tmdb = null, source = 'TMDB', date = '' } = {}) {
  const out = [];
  if (imdb != null) out.push(`<span class="tile-imdb" title="IMDb ${fmt(imdb)}"><b>IMDb</b>${fmt(imdb)}</span>`);
  if (tmdb != null) {
    const s = source === 'TVmaze' ? 'TVmaze' : 'TMDB';
    out.push(`<span class="tile-imdb tile-tmdb ${s === 'TVmaze' ? 'tvmaze' : ''}" title="${s} ${fmt(tmdb)}"><b>${s}</b>${fmt(tmdb)}</span>`);
  }
  if (!out.length && date && date > todayISO()) {
    out.push(`<span class="tile-imdb tile-soon" title="Release date"><b>Out</b>${esc(upcomingLabel(date))}</span>`);
  }
  return out.length ? `<span class="tile-stickers">${out.join('')}</span>` : '';
}

/** Stickers for a library item. */
export const itemStickersHTML = (item) => stickersHTML({
  imdb: item.imdbRating?.value ?? null,
  tmdb: item.publicRating?.value ?? null,
  source: item.publicRating?.source,
  date: item.releaseDate || item.firstAired || '',
});
