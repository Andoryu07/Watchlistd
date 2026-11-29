// Achievements: tiered badges computed from the library and diary.
// Everything is derived from your data (nothing extra is stored except which
// badges you've already been told about, and unlock dates we can't derive).

import * as db from './db.js';
import { collectWatches } from './stats.js';

export const TIERS = [
  { key: 'bronze', label: 'Bronze', color: '#d08a4f', deep: '#8a4f24' },
  { key: 'silver', label: 'Silver', color: '#c9d2dc', deep: '#7d8794' },
  { key: 'gold', label: 'Gold', color: '#f5c518', deep: '#b07d00' },
  { key: 'platinum', label: 'Platinum', color: '#6fe3d3', deep: '#1f8f84' },
  { key: 'diamond', label: 'Diamond', color: '#b494ff', deep: '#6a3fd6' },
];

/**
 * Categories. `metric(d)` → { value, dates? } where dates[i] is the date the
 * (i+1)-th unit was reached (sorted), used for unlock dates.
 * `tiers`: [threshold, name] from lowest to highest.
 */
export const CATEGORIES = [
  // ---- Watching
  { id: 'movies', group: 'Watching', label: 'Movies watched', icon: 'film', unit: 'movie',
    tiers: [[10, 'Moviegoer'], [50, 'Film Buff'], [100, 'Cinephile'], [250, 'Projectionist'], [500, 'Auteur']],
    metric: (d) => d.movies },
  { id: 'episodes', group: 'Watching', label: 'Episodes watched', icon: 'tv', unit: 'episode',
    tiers: [[10, 'Channel Surfer'], [100, 'Binger'], [500, 'Marathoner'], [1000, 'Couch Legend'], [2500, 'Screen Dweller']],
    metric: (d) => d.episodes },
  { id: 'hours', group: 'Watching', label: 'Time watched', icon: 'clock', unit: 'hour',
    tiers: [[10, 'Snack Size'], [50, 'Feature Length'], [100, 'Double Feature'], [500, 'Film Festival'], [1000, 'Lifetime Pass']],
    metric: (d) => d.hours },
  { id: 'completed', group: 'Watching', label: 'Shows completed', icon: 'checkCircle', unit: 'show',
    tiers: [[1, 'Finisher'], [5, 'Closer'], [10, 'Season Slayer'], [25, 'Series Hunter'], [50, 'Completionist']],
    metric: (d) => d.completed },
  { id: 'marathon', group: 'Watching', label: 'Episodes in one day', icon: 'bolt', unit: 'episode',
    tiers: [[3, 'Back to Back'], [5, 'Binge Night'], [8, 'All-Nighter'], [12, 'Couch Lock'], [20, 'No Sleep']],
    metric: (d) => d.marathon },
  // ---- Rating & reviewing
  { id: 'ratings', group: 'Rating & reviewing', label: 'Ratings given', icon: 'star', unit: 'rating',
    tiers: [[10, 'Opinionated'], [50, 'Critic'], [250, 'Tastemaker'], [1000, 'Arbiter'], [2500, 'Oracle']],
    metric: (d) => d.ratings },
  { id: 'reviews', group: 'Rating & reviewing', label: 'Reviews & notes', icon: 'pen', unit: 'review',
    tiers: [[1, 'Scribbler'], [10, 'Columnist'], [25, 'Essayist'], [50, 'Film Writer'], [100, 'Laureate']],
    metric: (d) => d.reviews },
  { id: 'tens', group: 'Rating & reviewing', label: 'Perfect 10s', icon: 'ten', unit: 'perfect 10',
    tiers: [[1, 'Masterpiece'], [5, 'Hall of Fame'], [10, 'Pantheon'], [25, 'Generous Soul'], [50, 'Easily Moved']],
    metric: (d) => d.tens },
  { id: 'contrarian', group: 'Rating & reviewing', label: 'Against the crowd', icon: 'scale', unit: 'title',
    tiers: [[1, 'Contrarian'], [5, 'Hot Take'], [15, 'Black Sheep'], [30, 'Lone Wolf'], [60, 'Heretic']],
    metric: (d) => d.contrarian, hint: 'Rated 2+ points away from the public score' },
  // ---- Diary & habits
  { id: 'diary', group: 'Diary & habits', label: 'Diary entries', icon: 'calendar', unit: 'entry',
    tiers: [[1, 'Dear Diary'], [25, 'Regular'], [100, 'Chronicler'], [365, 'Year in Film'], [1000, 'Archivist']],
    metric: (d) => d.diary },
  { id: 'streak', group: 'Diary & habits', label: 'Longest streak', icon: 'flame', unit: 'day',
    tiers: [[3, 'Warming Up'], [7, 'On a Roll'], [14, 'Unstoppable'], [30, 'Monthly Ritual'], [100, 'Iron Viewer']],
    metric: (d) => d.streak, hint: 'Days in a row with something watched' },
  { id: 'rewatches', group: 'Diary & habits', label: 'Rewatches', icon: 'repeat', unit: 'rewatch',
    tiers: [[1, 'Déjà Vu'], [5, 'Comfort Viewer'], [10, 'Encore'], [25, 'Ritualist'], [50, 'Groundhog Day']],
    metric: (d) => d.rewatches },
  { id: 'night', group: 'Diary & habits', label: 'Late-night watches', icon: 'moon', unit: 'watch',
    tiers: [[1, 'Night Owl'], [5, 'Midnight Movie'], [15, 'Insomniac'], [30, 'Creature of the Night'], [60, 'Vampire']],
    metric: (d) => d.night, hint: 'Diary entries logged between midnight and 5 am' },
  // ---- Collection
  { id: 'genres', group: 'Collection', label: 'Genres explored', icon: 'compass', unit: 'genre',
    tiers: [[3, 'Curious'], [6, 'Explorer'], [10, 'Wanderer'], [15, 'Omnivore'], [19, 'Every Genre']],
    metric: (d) => d.genres },
  { id: 'decades', group: 'Collection', label: 'Decades covered', icon: 'hourglass', unit: 'decade',
    tiers: [[2, 'Time Tourist'], [4, 'Throwback'], [6, 'Time Traveller'], [8, 'Historian'], [10, 'Centurion']],
    metric: (d) => d.decades },
  { id: 'actor', group: 'Collection', label: 'Biggest fan', icon: 'person', unit: 'title',
    tiers: [[3, 'Fan'], [5, 'Big Fan'], [10, 'Superfan'], [15, 'Devotee'], [25, 'Stalker (Kidding)']],
    metric: (d) => d.actor, hint: 'Most titles watched with the same actor' },
  { id: 'favorites', group: 'Collection', label: 'Favorites', icon: 'heart', unit: 'favorite',
    tiers: [[1, 'Smitten'], [10, 'Collector'], [25, 'Curator'], [50, 'Shrine Keeper'], [100, 'Heart of Gold']],
    metric: (d) => d.favorites },
];

/** One-off badges (no tiers). */
export const SPECIALS = [
  { id: 'first', label: 'First entry', name: 'Opening Night', icon: 'sparkle', desc: 'Log your first watch in the diary', test: (d) => d.diary.value > 0 },
  { id: 'letterboxd', label: 'Moved in', name: 'New Home', icon: 'import', desc: 'Import your history from Letterboxd', test: (d) => d.letterboxd },
  { id: 'backup', label: 'Safe keeping', name: 'Belt and Braces', icon: 'shield', desc: 'Save a backup file', test: () => { try { return Boolean(localStorage.getItem('lastBackup')); } catch { return false; } } },
  { id: 'season-day', label: 'Speedrun', name: 'Season in a Day', icon: 'bolt', desc: 'Watch a whole season (5+ episodes) in one day', test: (d) => d.seasonInDay },
  { id: 'long-show', label: 'Long haul', name: 'The Long Haul', icon: 'trophy', desc: 'Finish a show with 100+ episodes', test: (d) => d.longShow },
  { id: 'epic', label: 'Epic', name: 'Bladder of Steel', icon: 'clock', desc: 'Watch a movie over 3 hours long', test: (d) => d.epic },
];

export const totalBadges = () => CATEGORIES.reduce((n, c) => n + c.tiers.length, 0) + SPECIALS.length;

const isSeen = (e) => e.watched || e.rating !== null;

/** Gather every metric from the database. */
export async function measure() {
  const [movies, shows, diary] = await Promise.all([db.getAll('movies'), db.getAll('shows'), db.getAll('diary')]);
  const watchedMovies = movies.filter((m) => m.watched || m.rating !== null);
  const watchedShows = shows.filter((s) => s.watched || s.rating !== null || s.seasons?.some((x) => x.episodes.some(isSeen)));
  const sortDates = (arr) => arr.filter(Boolean).sort();

  // Movies: first time each one was watched (earliest diary entry)
  const firstLog = new Map();
  for (const e of diary) if (!firstLog.has(e.mediaId) || e.date < firstLog.get(e.mediaId)) firstLog.set(e.mediaId, e.date);
  const movieDates = sortDates(watchedMovies.map((m) => firstLog.get(m.id)));

  // Episodes
  const episodes = [];
  for (const s of shows) for (const season of s.seasons || []) for (const ep of season.episodes) if (isSeen(ep)) episodes.push({ show: s, season, ep });
  const epDates = sortDates(episodes.map((x) => x.ep.watchedAt));

  // Watch time (cumulative hours by date)
  const events = collectWatches({ movies, shows, diary });
  const totalMinutes = events.reduce((n, e) => n + (e.minutes || 0), 0);
  const hourDates = [];
  let acc = 0;
  for (const e of events.filter((x) => x.date && x.minutes).sort((a, b) => a.date.localeCompare(b.date))) {
    const before = Math.floor(acc / 60);
    acc += e.minutes;
    for (let h = before + 1; h <= Math.floor(acc / 60); h++) hourDates.push(e.date);
  }

  // Shows completed
  const today = new Date().toISOString().slice(0, 10);
  const completedShows = shows.filter((s) => {
    const aired = (s.seasons || []).flatMap((x) => x.episodes).filter((e) => !e.airdate || e.airdate <= today);
    return aired.length > 0 && aired.every(isSeen);
  });
  const completedDates = sortDates(completedShows.map((s) => sortDates(s.seasons.flatMap((x) => x.episodes.map((e) => e.watchedAt))).at(-1)));

  // Episodes per day
  const perDay = new Map();
  epDates.forEach((d) => perDay.set(d, (perDay.get(d) || 0) + 1));
  const marathon = Math.max(0, ...perDay.values());

  // Ratings
  const ratedEpisodes = episodes.filter((x) => x.ep.rating !== null);
  const ratings = movies.filter((m) => m.rating !== null).length + shows.filter((s) => s.rating !== null).length + ratedEpisodes.length;
  const tens = movies.filter((m) => m.rating === 10).length + shows.filter((s) => s.rating === 10).length + ratedEpisodes.filter((x) => x.ep.rating === 10).length;
  const contrarian = [...movies, ...shows].filter((x) => x.rating !== null && x.publicRating && Math.abs(x.rating - x.publicRating.value) >= 2).length;
  const reviews = [...movies, ...shows].filter((x) => (x.review || '').trim()).length
    + diary.filter((e) => (e.note || '').replace(/^Tags:.*$/m, '').trim()).length;

  // Diary & habits
  const diaryDates = sortDates(diary.map((e) => e.date));
  const rewatchDates = sortDates(diary.filter((e) => e.rewatch).map((e) => e.date));
  const nightDates = sortDates(diary.filter((e) => e.time && e.time < '05:00').map((e) => e.date));

  // Longest streak of consecutive days with any watch
  const days = [...new Set(events.filter((e) => e.date).map((e) => e.date))].sort();
  let best = 0;
  let run = 0;
  let prev = null;
  const streakDates = [];
  for (const d of days) {
    const t = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
    run = prev !== null && t - prev === 864e5 ? run + 1 : 1;
    prev = t;
    if (run > best) { for (let k = best + 1; k <= run; k++) streakDates.push(d); best = run; }
  }

  // Collection
  const watchedTitles = [...watchedMovies, ...watchedShows];
  const genres = new Set(watchedTitles.flatMap((x) => (x.genres || []).map((g) => g.toLowerCase().replace(/[^a-z]/g, ''))));
  const decades = new Set(watchedTitles.filter((x) => x.year).map((x) => Math.floor(x.year / 10)));
  const castCount = new Map();
  for (const x of watchedTitles) for (const c of x.cast || []) if (c.pid) castCount.set(c.pid, { n: (castCount.get(c.pid)?.n || 0) + 1, name: c.name });
  const topActor = [...castCount.values()].sort((a, b) => b.n - a.n)[0];

  // Specials
  const seasonInDay = shows.some((s) => s.seasons.some((x) => x.episodes.length >= 5 && x.episodes.every((e) => isSeen(e) && e.watchedAt) && new Set(x.episodes.map((e) => e.watchedAt)).size === 1));
  const longShow = completedShows.some((s) => s.seasons.reduce((n, x) => n + x.episodes.length, 0) >= 100);

  const v = (value, dates = null, extra = {}) => ({ value, dates, ...extra });
  return {
    movies: v(watchedMovies.length, movieDates),
    episodes: v(episodes.length, epDates),
    hours: v(Math.floor(totalMinutes / 60), hourDates),
    completed: v(completedShows.length, completedDates),
    marathon: v(marathon),
    ratings: v(ratings),
    reviews: v(reviews),
    tens: v(tens),
    contrarian: v(contrarian),
    diary: v(diary.length, diaryDates),
    streak: v(best, streakDates),
    rewatches: v(rewatchDates.length, rewatchDates),
    night: v(nightDates.length, nightDates),
    genres: v(genres.size),
    decades: v(decades.size),
    actor: v(topActor?.n || 0, null, { note: topActor ? `${topActor.name}` : '' }),
    favorites: v([...movies, ...shows].filter((x) => x.favorite).length),
    letterboxd: [...movies, ...shows].some((x) => x.importedFrom === 'letterboxd'),
    seasonInDay,
    longShow,
    epic: watchedMovies.some((m) => (m.runtime || 0) > 180),
  };
}

// ---------- Unlock state ----------

const SEEN_KEY = 'achievements-seen';

function loadSeen() {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY)); } catch { return null; }
}
function saveSeen(s) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

/**
 * Full achievement state: for each category its value, unlocked tier count,
 * next goal and per-tier unlock dates; plus specials and totals.
 */
export async function evaluate() {
  const d = await measure();
  const seen = loadSeen() || {};
  const today = new Date().toISOString().slice(0, 10);
  const cats = CATEGORIES.map((c) => {
    const m = c.metric(d);
    const unlocked = c.tiers.filter(([t]) => m.value >= t).length;
    const tiers = c.tiers.map(([threshold, name], i) => {
      const done = m.value >= threshold;
      const derived = done && m.dates && m.dates[threshold - 1];
      const stored = seen[`${c.id}:${i}`];
      return { threshold, name, done, tier: TIERS[i], date: done ? derived || (stored && stored !== 'early' ? stored : null) : null };
    });
    const next = c.tiers[unlocked];
    const prevT = unlocked ? c.tiers[unlocked - 1][0] : 0;
    return {
      ...c,
      value: m.value,
      note: m.note || '',
      unlocked,
      tiers,
      next: next ? { threshold: next[0], name: next[1], progress: Math.min(1, (m.value - prevT) / (next[0] - prevT)) } : null,
    };
  });
  const specials = SPECIALS.map((s) => {
    const done = Boolean(s.test(d));
    const stored = seen[`special:${s.id}`];
    return { ...s, done, date: done && stored && stored !== 'early' ? stored : null };
  });
  const unlocked = cats.reduce((n, c) => n + c.unlocked, 0) + specials.filter((s) => s.done).length;
  return { cats, specials, unlocked, total: totalBadges(), today };
}

/**
 * Compare with what the user has already been told about. Returns newly
 * unlocked badges. The very first run only records a baseline (no flood of
 * notifications for existing history).
 */
export async function checkNewUnlocks() {
  const state = await evaluate();
  const prev = loadSeen();
  const seen = { ...(prev || {}) };
  const fresh = [];
  const today = state.today;
  for (const c of state.cats) {
    c.tiers.forEach((t, i) => {
      const k = `${c.id}:${i}`;
      if (t.done && !seen[k]) {
        seen[k] = t.date || (prev ? today : 'early'); // 'early' = already had it before achievements existed
        if (prev) fresh.push({ kind: 'tier', cat: c, tier: t, index: i });
      }
    });
  }
  for (const s of state.specials) {
    const k = `special:${s.id}`;
    if (s.done && !seen[k]) {
      seen[k] = prev ? today : 'early';
      if (prev) fresh.push({ kind: 'special', special: s });
    }
  }
  if (!prev || fresh.length) saveSeen(seen);
  return fresh;
}
