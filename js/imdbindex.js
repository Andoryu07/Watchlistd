// Plain forms of titles, and how the IMDb movie index is filed. Shared by the
// app and the jobs that build its data (scripts/imdb-movies.mjs, cinema.mjs).

const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'to', 'on', 'for', 'de', 'la', 'le', 'el', 'der', 'die', 'das']);

/** Lower case, no accents or punctuation; letters of any script are kept. */
export const plain = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/['’`.]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The words a title is filed under (small words only if there's nothing else). */
export function indexWords(text) {
  const words = plain(text).split(' ').filter(Boolean);
  const useful = words.filter((w) => !STOP.has(w));
  return useful.length ? useful : words;
}

/** File number (0-999) for a word: a hash of its first three letters. */
export function bucketOf(word) {
  let h = 0;
  for (const c of [...word].slice(0, 3)) h = (h * 31 + c.codePointAt(0)) % 1000003;
  return h % 1000;
}
export const pad3 = (n) => String(n).padStart(3, '0');

// Extra words cinemas put after a title: versions have their own entries.
const VERSION = /\s+(ukr|ua|ua zneni|3d|2d|imax|4dx|dabing|titulky|infinity vision|predpremiera|specialni projekce|extended|prodlouzena verze)$/;
/** A film's title as cinemas list it, in plain form and without its version. */
export function bareTitle(t) {
  let s = plain(t);
  for (let next; (next = s.replace(VERSION, '')) !== s && next;) s = next;
  return s;
}
