// Lists: franchises, studios and people as ordered lists of titles, with
// your progress through them. Premade lists are defined by name and looked
// up on TMDB the first time they're opened (so no ids are hard-coded), your
// own lists point at a TMDB collection, studio, keyword or person. Resolved
// lists are cached on the device, so they also open offline.

import {
  searchCollections, getCollection, searchCompanies, searchKeywords, searchPeople,
  discoverAllOf, getPerson, hasTmdb, findTitle,
} from './api.js';

const CUSTOM_KEY = 'lists-custom';
const CACHE_PREFIX = 'list-cache-v2:'; // v2: lists re-filtered (no shorts, docs, unannounced titles)
const STALE_MS = 7 * 24 * 3600 * 1000;

/**
 * Premade lists. Each source is resolved by searching TMDB:
 *  - collection: a TMDB collection ("Despicable Me Collection")
 *  - keyword: everything tagged with a keyword (movies and/or shows)
 *  - company: a studio's titles (minVotes skips shorts and obscure entries)
 *  - person: everything someone acted in or directed
 */
export const PREMADE = [
  { key: 'mcu', name: 'Marvel Cinematic Universe', blurb: 'Every MCU film and series, in release order.', color: '#ff6a45',
    sources: [{ kind: 'keyword', query: 'marvel cinematic universe', types: ['movie', 'show'], features: true, minVotesTv: 100 }] },
  { key: 'minions', name: 'Despicable Me & Minions', blurb: 'Gru, the Minions and everything in between.', color: '#ffcb2e',
    sources: [{ kind: 'collection', query: 'Despicable Me' }, { kind: 'collection', query: 'Minions' }] },
  { key: 'star-wars', name: 'Star Wars', blurb: 'The Skywalker saga and the films around it.', color: '#6fd0ff',
    sources: [{ kind: 'collection', query: 'Star Wars' },
      { kind: 'title', query: 'Rogue One: A Star Wars Story', year: 2016 }, { kind: 'title', query: 'Solo: A Star Wars Story', year: 2018 }] },
  { key: 'wizarding-world', name: 'Wizarding World', blurb: 'Harry Potter and Fantastic Beasts.', color: '#b18cff',
    sources: [{ kind: 'collection', query: 'Harry Potter' }, { kind: 'collection', query: 'Fantastic Beasts' }] },
  { key: 'middle-earth', name: 'Middle-earth', blurb: 'The Lord of the Rings and The Hobbit trilogies.', color: '#45e0b0',
    sources: [{ kind: 'collection', query: 'The Lord of the Rings' }, { kind: 'collection', query: 'The Hobbit' }] },
  { key: 'bond', name: 'James Bond 007', blurb: 'Every official Bond film, from Dr. No on.', color: '#c6f432',
    sources: [{ kind: 'collection', query: 'James Bond' }] },
  { key: 'dceu', name: 'DC Extended Universe', blurb: 'From Man of Steel to Aquaman 2.', color: '#7b8cff',
    sources: [{ kind: 'keyword', query: 'dc extended universe (dceu)', types: ['movie', 'show'], features: true, minVotesTv: 100 }] },
  { key: 'monsterverse', name: 'MonsterVerse', blurb: 'Godzilla, Kong and the Titans.', color: '#45e0b0',
    sources: [{ kind: 'keyword', query: 'monsterverse', types: ['movie', 'show'], features: true, minVotesTv: 50 }] },
  { key: 'pixar', name: 'Pixar', blurb: 'Pixar\'s feature films.', color: '#6fd0ff',
    sources: [{ kind: 'company', query: 'Pixar', types: ['movie'], features: true }] },
  { key: 'ghibli', name: 'Studio Ghibli', blurb: 'Miyazaki, Takahata and the rest of the studio.', color: '#c6f432',
    sources: [{ kind: 'company', query: 'Studio Ghibli', types: ['movie'], features: true }] },
  { key: 'jurassic', name: 'Jurassic Park', blurb: 'Jurassic Park and Jurassic World.', color: '#ffcb2e',
    sources: [{ kind: 'collection', query: 'Jurassic Park' }, { kind: 'collection', query: 'Jurassic World' }] },
  { key: 'fast-furious', name: 'Fast & Furious', blurb: 'Family. All of it.', color: '#ff6a45',
    sources: [{ kind: 'collection', query: 'The Fast and the Furious' }] },
  { key: 'mission-impossible', name: 'Mission: Impossible', blurb: 'Ethan Hunt\'s missions, in order.', color: '#ff8ad8',
    sources: [{ kind: 'collection', query: 'Mission: Impossible' }] },
  { key: 'john-wick', name: 'John Wick', blurb: 'The films and the spin-offs.', color: '#b18cff',
    sources: [{ kind: 'collection', query: 'John Wick' }, { kind: 'title', query: 'Ballerina', year: 2025 }] },
  { key: 'toy-story', name: 'Toy Story', blurb: 'To infinity and beyond.', color: '#6fd0ff',
    sources: [{ kind: 'collection', query: 'Toy Story' }] },
  { key: 'alien', name: 'Alien', blurb: 'In space no one can hear you scream.', color: '#45e0b0',
    sources: [{ kind: 'collection', query: 'Alien' }, { kind: 'collection', query: 'Prometheus' }, { kind: 'title', query: 'Alien: Romulus', year: 2024 }] },
  { key: 'nolan', name: 'Christopher Nolan', blurb: 'Every film he directed.', color: '#ff8ad8',
    sources: [{ kind: 'person', query: 'Christopher Nolan', role: 'Directing', types: ['movie'], minVotes: 1000 }] },
  { key: 'pirates', name: 'Pirates of the Caribbean', blurb: 'Captain Jack Sparrow\'s voyages.', color: '#ffcb2e',
    sources: [{ kind: 'collection', query: 'Pirates of the Caribbean' }] },
];

export const KINDS = {
  person: 'Person',
  collection: 'Collection',
  company: 'Studio',
  keyword: 'Keyword',
};

// ---------- Your own lists ----------

/**
 * Your lists. The stored array also holds one hidden record with titles you
 * added to premade / TMDB lists (see "Missing titles"); `all` includes it,
 * for sync.
 */
export function customLists({ all = false } = {}) {
  let lists;
  try { lists = JSON.parse(localStorage.getItem(CUSTOM_KEY)) || []; } catch { lists = []; }
  return all ? lists : lists.filter((l) => !l.hidden);
}
function saveCustom(lists, { at = new Date().toISOString(), silent = false } = {}) {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(lists));
    localStorage.setItem(`${CUSTOM_KEY}-at`, at);
  } catch { /* ignore */ }
  if (!silent) window.dispatchEvent(new Event('db-changed'));
}

/** For sync: your lists and when they last changed. */
export const customListsAt = () => { try { return localStorage.getItem(`${CUSTOM_KEY}-at`) || ''; } catch { return ''; } };
export const replaceCustomLists = (lists, at) => saveCustom(lists, { at, silent: true });

/** Save a list made from a picked person / collection / studio / keyword. Returns it. */
export function createList({ name, kind, id, role, types, blurb = '' }) {
  const list = {
    key: `my-${Date.now().toString(36)}`,
    name,
    blurb,
    custom: true,
    sources: [{ kind, id, role, types }],
  };
  saveCustom([list, ...customLists({ all: true })]);
  return list;
}

// ---------- Missing titles ----------
//
// A premade or TMDB list can miss a title (a spin-off, something filed under
// another collection). You can add it yourself; it's kept apart from the
// downloaded titles, so updating the list from TMDB doesn't drop it.

const EXTRAS = '__extras';

function extrasRecord(all) {
  return all.find((l) => l.key === EXTRAS) || null;
}

/** Titles you added to a (non hand-made) list. */
export function extrasOf(key) {
  return extrasRecord(customLists({ all: true }))?.extras?.[key] || [];
}

export function addExtra(key, title) {
  const entry = entryOf(title);
  if (!entry.sourceId) return false;
  const all = customLists({ all: true });
  let rec = extrasRecord(all);
  if (!rec) all.push((rec = { key: EXTRAS, hidden: true, extras: {} }));
  const list = rec.extras[key] || [];
  if (list.some((x) => x.sourceId === entry.sourceId)) return false;
  rec.extras[key] = [...list, { ...entry, extra: true }];
  saveCustom(all);
  return true;
}

export function removeExtra(key, id) {
  const all = customLists({ all: true });
  const rec = extrasRecord(all);
  if (!rec?.extras?.[key]) return;
  rec.extras[key] = rec.extras[key].filter((x) => x.sourceId !== id);
  if (!rec.extras[key].length) delete rec.extras[key];
  saveCustom(all);
}

/** Downloaded titles plus your additions, in release order. */
function withExtras(key, items) {
  const extra = extrasOf(key);
  if (!extra.length) return items;
  const have = new Set(items.map((x) => x.sourceId));
  return [...items, ...extra.filter((x) => !have.has(x.sourceId))].sort(byDate);
}

// ---------- Planner settings ----------
//
// Your cinemas and ticket prices are kept with the lists, as that's what
// syncs between devices besides the titles.

const PLANNER = '__planner';

/** { cinemas: [{ id, chain, name }], usual: { std, '3d', imax, … }, club, reduced, inApp } */
export const plannerPrefs = () => customLists({ all: true }).find((l) => l.key === PLANNER)?.prefs || {};

export function savePlannerPrefs(change) {
  const all = customLists({ all: true });
  let rec = all.find((l) => l.key === PLANNER);
  if (!rec) all.push((rec = { key: PLANNER, hidden: true, prefs: {} }));
  rec.prefs = { ...rec.prefs, ...change };
  saveCustom(all);
}

// ---------- Hand-made lists ----------

/** A new, empty list you fill yourself. Returns it. */
export function createManualList(name) {
  const list = { key: `own-${Date.now().toString(36)}`, name: name.trim() || 'My list', blurb: '', custom: true, manual: true, items: [], sources: [] };
  saveCustom([list, ...customLists({ all: true })]);
  return list;
}

export const manualLists = () => customLists().filter((l) => l.manual);

/** The id a title has in lists: its database id, or local:<id> for manually added titles. */
export const listIdOf = (x) => x.sourceId || (x.id ? `local:${x.id}` : null);

/** A title (library item or search result) as a list entry. */
function entryOf(x) {
  return {
    type: x.type,
    sourceId: listIdOf(x),
    title: x.title,
    year: x.year || null,
    date: x.releaseDate || x.firstAired || x.date || (x.year ? `${x.year}-01-01` : ''),
    poster: x.poster || null,
    publicScore: x.publicRating?.value ?? x.publicScore ?? null,
    addedAt: new Date().toISOString(),
  };
}

function updateList(key, fn) {
  const all = customLists({ all: true });
  const list = all.find((l) => l.key === key);
  if (!list) return null;
  fn(list);
  saveCustom(all);
  return list;
}

export function addToList(key, title) {
  const entry = entryOf(title);
  if (!entry.sourceId) return null;
  return updateList(key, (l) => { if (!l.items.some((x) => x.sourceId === entry.sourceId)) l.items.push(entry); });
}

export function removeFromList(key, id) {
  return updateList(key, (l) => { l.items = l.items.filter((x) => x.sourceId !== id); });
}

export function renameList(key, name) {
  return updateList(key, (l) => { l.name = name.trim() || l.name; });
}

/** Keys of your hand-made lists that hold this title. */
export const listsWith = (title) => {
  const id = listIdOf(title);
  return new Set(manualLists().filter((l) => l.items.some((x) => x.sourceId === id)).map((l) => l.key));
};

export function deleteList(key) {
  const all = customLists({ all: true }).filter((l) => l.key !== key);
  const rec = all.find((l) => l.key === EXTRAS);
  if (rec?.extras?.[key]) delete rec.extras[key];
  saveCustom(all);
  try { localStorage.removeItem(CACHE_PREFIX + key); } catch { /* ignore */ }
}

export const findList = (key) => PREMADE.find((l) => l.key === key) || customLists().find((l) => l.key === key) || null;

// ---------- Resolving ----------

const norm = (t) => (t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The best search hit for a name: exact name first, then one starting with
 * it, then one containing it. Never just the first result, so a premade list
 * can't fill up with something unrelated.
 */
function bestMatch(results, query, name = (r) => r.name) {
  const q = norm(query);
  return results.find((r) => norm(name(r)) === q)
    || results.find((r) => norm(name(r)).startsWith(q))
    || results.find((r) => norm(name(r)).includes(q))
    || null;
}

/**
 * Discover titles for a keyword / studio. With `features`, released movies
 * must run 60+ minutes (no shorts) and documentaries, talk and news shows
 * are left out; `minVotesTv` drops web extras nobody watched. Upcoming
 * titles are fetched separately, since they have no runtime or votes yet.
 */
async function discoverFiltered(src, types, base) {
  const today = new Date().toISOString().slice(0, 10);
  const lists = await Promise.all(types.map(async (t) => {
    const extra = src.features ? { without_genres: t === 'movie' ? '99' : '99,10767,10763' } : {};
    const released = { ...base, ...extra };
    if (t === 'movie' && src.features) released['with_runtime.gte'] = 60;
    const minVotes = t === 'movie' ? src.minVotes || 0 : src.minVotesTv ?? src.minVotes ?? 0;
    const filtered = src.features || minVotes;
    const [main, upcoming] = await Promise.all([
      discoverAllOf(t, released, { minVotes: src.kind === 'company' && !filtered ? 50 : minVotes }),
      filtered ? discoverAllOf(t, { ...base, ...extra, [t === 'movie' ? 'primary_release_date.gte' : 'first_air_date.gte']: today }, { maxPages: 2 }) : [],
    ]);
    return [...main, ...upcoming];
  }));
  return lists.flat();
}

async function resolveSource(src) {
  const types = src.types || ['movie'];
  switch (src.kind) {
    case 'collection': {
      const id = src.id || bestMatch(await searchCollections(src.query), `${src.query} collection`)?.id
        || bestMatch(await searchCollections(src.query), src.query)?.id;
      return id ? (await getCollection(id)).items : [];
    }
    case 'keyword': {
      const id = src.id || bestMatch(await searchKeywords(src.query), src.query)?.id;
      return id ? discoverFiltered(src, types, { with_keywords: id }) : [];
    }
    case 'company': {
      const id = src.id || bestMatch(await searchCompanies(src.query), src.query)?.id;
      return id ? discoverFiltered(src, types, { with_companies: id }) : [];
    }
    case 'title': {
      const hit = await findTitle(src.type || 'movie', src.query, src.year);
      return hit ? [hit] : [];
    }
    case 'person': {
      const pid = src.id || bestMatch(await searchPeople(src.query), src.query)?.pid;
      if (!pid) return [];
      const person = await getPerson(pid);
      const dept = src.role || 'Acting';
      const today = new Date().toISOString().slice(0, 10);
      return person.credits
        .filter((c) => c.dept === dept && types.includes(c.type) && !c.self)
        // minVotes skips shorts and student films, but never unreleased titles
        .filter((c) => !src.minVotes || !c.date || c.date > today || (c.votes || 0) >= src.minVotes)
        .map((c) => ({
          type: c.type, sourceId: c.sourceId, title: c.title, year: c.year, date: c.date, poster: c.poster,
          publicScore: c.publicScore, role: c.role,
        }));
    }
    default:
      return [];
  }
}

/** Release order; titles without a date (not announced yet) go last. */
const byDate = (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.title.localeCompare(b.title);

function readCache(key) {
  try { return JSON.parse(localStorage.getItem(CACHE_PREFIX + key)); } catch { return null; }
}

/** The cached items of a list, or null if it was never loaded. */
export const cachedItems = (key) => {
  const own = customLists().find((l) => l.key === key && l.manual);
  if (own) return own.items;
  const cached = readCache(key)?.items;
  return cached ? withExtras(key, cached) : null;
};

/**
 * The titles of a list, oldest first. Uses the cache when it's fresh or
 * when offline; `force` re-downloads. Throws when it can't be loaded at all.
 */
export async function loadList(list, { force = false } = {}) {
  if (list.manual) return (customLists().find((l) => l.key === list.key) || list).items; // in the order you added them
  const cached = readCache(list.key);
  const fresh = cached && Date.now() - cached.at < STALE_MS;
  if (cached && (fresh || !navigator.onLine) && !force) return withExtras(list.key, cached.items);
  if (!hasTmdb()) {
    if (cached) return withExtras(list.key, cached.items);
    if (extrasOf(list.key).length) return withExtras(list.key, []);
    throw new Error('Lists come from TMDB, so they need an API key (Settings → Movie database).');
  }
  try {
    const parts = await Promise.all(list.sources.map(resolveSource));
    const seen = new Set();
    const items = parts.flat()
      // No date = not announced yet ("Untitled … Sequel"): leave those out, and podcasts listed as titles
      .filter((x) => x.sourceId && x.date && !/\bpodcast\b/i.test(x.title) && !seen.has(x.sourceId) && seen.add(x.sourceId))
      .sort(byDate);
    try { localStorage.setItem(CACHE_PREFIX + list.key, JSON.stringify({ at: Date.now(), items })); } catch { /* storage full */ }
    return withExtras(list.key, items);
  } catch (err) {
    if (cached) return withExtras(list.key, cached.items);
    throw err;
  }
}

/** Search for something to build a list from. */
export async function searchSources(kind, query) {
  if (kind === 'person') return (await searchPeople(query)).map((p) => ({ id: p.pid, name: p.name, image: p.photo, sub: [p.dept, p.knownFor.join(', ')].filter(Boolean).join(' · '), dept: p.dept }));
  if (kind === 'collection') return (await searchCollections(query)).map((c) => ({ id: c.id, name: c.name, image: c.poster, sub: 'Collection' }));
  if (kind === 'company') return (await searchCompanies(query)).map((c) => ({ id: c.id, name: c.name, image: c.logo, sub: c.country ? `Studio · ${c.country}` : 'Studio' }));
  if (kind === 'keyword') return (await searchKeywords(query)).map((k) => ({ id: k.id, name: k.name, sub: 'Keyword' }));
  return [];
}
