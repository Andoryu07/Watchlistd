// Season splitting. TMDB often files every episode of an anime under one
// season, and TVmaze numbers long-running ones by year, while IMDb has the
// seasons as people know them. When IMDb's split fits a show, its episodes
// are regrouped that way; that's also what lines the IMDb ratings up.
//
// An episode that moved remembers its place in the database it came from
// (`src: [season, number]`), so later updates still find it and the split
// can be undone.

const DAY = 864e5;

/** An episode's place in its database. */
export const srcOf = (season, e) => e.src || [season.number, e.number];
const tracked = (e) => e.rating !== null || e.watched || Boolean(e.note);

/** Regroup episodes by their place in the database (undoes a split). */
export function toSource(seasons) {
  const out = new Map();
  for (const s of seasons || []) {
    for (const e of s.episodes) {
      const [sn, en] = srcOf(s, e);
      if (!out.has(sn)) out.set(sn, new Map());
      const { src, ...rest } = e;
      const there = out.get(sn).get(en);
      if (!there || (tracked(e) && !tracked(there))) out.get(sn).set(en, { ...rest, number: en });
    }
  }
  return [...out.entries()].sort((a, b) => a[0] - b[0])
    .map(([number, eps]) => ({ number, episodes: [...eps.values()].sort((a, b) => a.number - b.number) }));
}

const gapAfter = (flat, i) => {
  const a = Date.parse(flat[i - 1]?.e.airdate || '');
  const b = Date.parse(flat[i]?.e.airdate || '');
  return Number.isNaN(a) || Number.isNaN(b) ? null : (b - a) / DAY;
};

/**
 * Where IMDb's seasons start in the show's running order, or null when the
 * two don't fit together or the database's own split is already as fine.
 */
function plan(seasons, sizes, today) {
  const counts = Object.keys(sizes || {}).map(Number).sort((a, b) => a - b).map((n) => sizes[n]);
  if (counts.length < 2) return null;
  const byYear = seasons.some((s) => s.number >= 1900);
  if (!byYear && counts.length <= seasons.length) return null;
  const flat = seasons.flatMap((s) => s.episodes.map((e) => ({ s, e })));
  const aired = flat.filter(({ e }) => !e.airdate || e.airdate <= today).length;
  const total = counts.reduce((a, b) => a + b, 0);
  if (total < aired * 0.9 || total > flat.length * 1.1 + 26) return null;

  const starts = [0];
  let sum = 0;
  for (const n of counts.slice(0, -1)) {
    sum += n;
    if (sum >= flat.length) break;
    // The databases can disagree by an episode or two (a recap, a special):
    // move the cut to the break between broadcasts if one is right there.
    let at = sum;
    const gap = gapAfter(flat, sum);
    if (total !== flat.length && gap !== null && gap < 14) {
      for (const d of [-1, 1, -2, 2, -3, 3]) {
        const g = gapAfter(flat, sum + d);
        if (g !== null && g >= 28 && sum + d > starts.at(-1)) { at = sum + d; break; }
      }
    }
    starts.push(at);
  }
  if (starts.length < 2) return null;
  // The database's own season breaks must all be IMDb's too (it only lumps,
  // rather than ordering things differently).
  if (!byYear) {
    let n = 0;
    for (const s of seasons.slice(0, -1)) {
      n += s.episodes.length;
      const i = starts.findIndex((x) => Math.abs(x - n) <= 3);
      if (i < 0) return null;
      starts[i] = n;
    }
  }
  // More episodes than IMDb lists: after a long pause they're a new season.
  if (total < flat.length && total > starts.at(-1)) {
    const gap = gapAfter(flat, total);
    if (gap === null ? !flat[total].e.airdate : gap > 60) starts.push(total);
  }
  return { flat, starts };
}

/** Copy IMDb's episode ratings and ids on, matching by season or, failing that, by running order. */
function rate(seasons, data, today) {
  const rows = new Map(); // "season:episode" -> row
  for (const [s, list] of Object.entries(data)) if (s !== '_') for (const r of list) rows.set(`${s}:${r[0]}`, r);
  const sizes = data._;
  let find = (s, e) => rows.get(`${s.number}:${e.number}`);
  if (sizes) {
    const flat = seasons.flatMap((s) => s.episodes.map((e) => ({ s, e })));
    const aired = flat.filter(({ e }) => !e.airdate || e.airdate <= today);
    const direct = aired.filter(({ s, e }) => e.number <= (sizes[s.number] || 0)).length;
    const order = Object.keys(sizes).map(Number).sort((a, b) => a - b).flatMap((s) => Array.from({ length: sizes[s] }, (_, i) => `${s}:${i + 1}`));
    if (aired.length && direct < aired.length * 0.9 && order.length >= aired.length * 0.9 && order.length <= flat.length * 1.1 + 26) {
      const index = new Map(flat.map(({ e }, i) => [e, i]));
      find = (s, e) => rows.get(order[index.get(e)]);
    }
  }
  for (const s of seasons) {
    for (const e of s.episodes) {
      const r = find(s, e);
      e.imdb = r ? r[1] : null;
      e.imdbVotes = r ? r[2] : null;
      e.imdbId = r?.[3] ? `tt${String(r[3]).padStart(7, '0')}` : null;
    }
  }
}

/**
 * A show's seasons lined up with IMDb. `data` is the show's entry in the
 * ratings files (see js/imdb.js); `keep` leaves the database's split alone.
 * Returns new seasons; episode objects keep all their other fields.
 */
export function alignSeasons(seasons, data = {}, { keep = false, today = new Date().toISOString().slice(0, 10) } = {}) {
  let out = toSource(seasons);
  const p = keep ? null : plan(out, data._, today);
  if (p) {
    out = p.starts.map((from, i) => ({
      number: i + 1,
      episodes: p.flat.slice(from, p.starts[i + 1]).map(({ s, e }, j) => {
        const moved = s.number !== i + 1 || e.number !== j + 1;
        return { ...e, number: j + 1, ...(moved ? { src: [s.number, e.number] } : {}) };
      }),
    }));
  }
  rate(out, data, today);
  return out;
}

export const isSplit = (show) => (show.seasons || []).some((s) => s.episodes.some((e) => e.src));

/** "season x number" of every episode, by its place in the database. */
export function positions(seasons) {
  const out = new Map();
  for (const s of seasons || []) for (const e of s.episodes) out.set(srcOf(s, e).join('x'), `${s.number}x${e.number}`);
  return out;
}

/** Which episodes changed number between two `positions`: Map old -> new. */
export function movedBetween(before, after) {
  const out = new Map();
  for (const [src, old] of before) if (after.has(src) && after.get(src) !== old) out.set(old, after.get(src));
  return out;
}
