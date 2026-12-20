// Lists: franchises, studios and people as ordered lists of titles, with
// your progress through them. Premade lists are defined by name and looked
// up on TMDB the first time they're opened (so no ids are hard-coded), your
// own lists point at a TMDB collection, studio, keyword or person. Resolved
// lists are cached on the device, so they also open offline.

import {
  searchCollections, getCollection, searchCompanies, searchKeywords, searchPeople,
  discoverAllOf, getPerson, hasTmdb,
} from './api.js';

const CUSTOM_KEY = 'lists-custom';
const CACHE_PREFIX = 'list-cache:';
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
    sources: [{ kind: 'keyword', query: 'marvel cinematic universe', types: ['movie', 'show'] }] },
  { key: 'minions', name: 'Despicable Me & Minions', blurb: 'Gru, the Minions and everything in between.', color: '#ffcb2e',
    sources: [{ kind: 'collection', query: 'Despicable Me' }, { kind: 'collection', query: 'Minions' }] },
  { key: 'star-wars', name: 'Star Wars', blurb: 'The Skywalker saga and the films around it.', color: '#6fd0ff',
    sources: [{ kind: 'collection', query: 'Star Wars' }, { kind: 'keyword', query: 'star wars', types: ['movie'], minVotes: 1500 }] },
  { key: 'wizarding-world', name: 'Wizarding World', blurb: 'Harry Potter and Fantastic Beasts.', color: '#b18cff',
    sources: [{ kind: 'collection', query: 'Harry Potter' }, { kind: 'collection', query: 'Fantastic Beasts' }] },
  { key: 'middle-earth', name: 'Middle-earth', blurb: 'The Lord of the Rings and The Hobbit trilogies.', color: '#45e0b0',
    sources: [{ kind: 'collection', query: 'The Lord of the Rings' }, { kind: 'collection', query: 'The Hobbit' }] },
  { key: 'bond', name: 'James Bond 007', blurb: 'Every official Bond film, from Dr. No on.', color: '#c6f432',
    sources: [{ kind: 'collection', query: 'James Bond' }] },
  { key: 'dceu', name: 'DC Extended Universe', blurb: 'From Man of Steel to Aquaman 2.', color: '#7b8cff',
    sources: [{ kind: 'keyword', query: 'dc extended universe (dceu)', types: ['movie', 'show'] }] },
  { key: 'monsterverse', name: 'MonsterVerse', blurb: 'Godzilla, Kong and the Titans.', color: '#45e0b0',
    sources: [{ kind: 'keyword', query: 'monsterverse', types: ['movie', 'show'] }] },
  { key: 'pixar', name: 'Pixar', blurb: 'Pixar\'s feature films.', color: '#6fd0ff',
    sources: [{ kind: 'company', query: 'Pixar', types: ['movie'], minVotes: 400 }] },
  { key: 'ghibli', name: 'Studio Ghibli', blurb: 'Miyazaki, Takahata and the rest of the studio.', color: '#c6f432',
    sources: [{ kind: 'company', query: 'Studio Ghibli', types: ['movie'], minVotes: 150 }] },
  { key: 'jurassic', name: 'Jurassic Park', blurb: 'Jurassic Park and Jurassic World.', color: '#ffcb2e',
    sources: [{ kind: 'collection', query: 'Jurassic Park' }, { kind: 'collection', query: 'Jurassic World' }] },
  { key: 'fast-furious', name: 'Fast & Furious', blurb: 'Family. All of it.', color: '#ff6a45',
    sources: [{ kind: 'collection', query: 'The Fast and the Furious' }] },
  { key: 'mission-impossible', name: 'Mission: Impossible', blurb: 'Ethan Hunt\'s missions, in order.', color: '#ff8ad8',
    sources: [{ kind: 'collection', query: 'Mission: Impossible' }] },
  { key: 'john-wick', name: 'John Wick', blurb: 'The films and the spin-offs.', color: '#b18cff',
    sources: [{ kind: 'collection', query: 'John Wick' }] },
  { key: 'toy-story', name: 'Toy Story', blurb: 'To infinity and beyond.', color: '#6fd0ff',
    sources: [{ kind: 'collection', query: 'Toy Story' }] },
  { key: 'alien', name: 'Alien', blurb: 'In space no one can hear you scream.', color: '#45e0b0',
    sources: [{ kind: 'collection', query: 'Alien' }] },
  { key: 'nolan', name: 'Christopher Nolan', blurb: 'Every film he directed.', color: '#ff8ad8',
    sources: [{ kind: 'person', query: 'Christopher Nolan', role: 'Directing', types: ['movie'] }] },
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

export function customLists() {
  try { return JSON.parse(localStorage.getItem(CUSTOM_KEY)) || []; } catch { return []; }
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
  saveCustom([list, ...customLists()]);
  return list;
}

export function deleteList(key) {
  saveCustom(customLists().filter((l) => l.key !== key));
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
      if (!id) return [];
      const lists = await Promise.all(types.map((t) => discoverAllOf(t, { with_keywords: id }, { minVotes: src.minVotes || 0 })));
      return lists.flat();
    }
    case 'company': {
      const id = src.id || bestMatch(await searchCompanies(src.query), src.query)?.id;
      if (!id) return [];
      const lists = await Promise.all(types.map((t) => discoverAllOf(t, { with_companies: id }, { minVotes: src.minVotes ?? 50 })));
      return lists.flat();
    }
    case 'person': {
      const pid = src.id || bestMatch(await searchPeople(src.query), src.query)?.pid;
      if (!pid) return [];
      const person = await getPerson(pid);
      const dept = src.role || 'Acting';
      return person.credits
        .filter((c) => c.dept === dept && types.includes(c.type) && !c.self)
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
export const cachedItems = (key) => readCache(key)?.items || null;

/**
 * The titles of a list, oldest first. Uses the cache when it's fresh or
 * when offline; `force` re-downloads. Throws when it can't be loaded at all.
 */
export async function loadList(list, { force = false } = {}) {
  const cached = readCache(list.key);
  const fresh = cached && Date.now() - cached.at < STALE_MS;
  if (cached && (fresh || !navigator.onLine) && !force) return cached.items;
  if (!hasTmdb()) {
    if (cached) return cached.items;
    throw new Error('Lists come from TMDB, so they need an API key (Settings → Movie database).');
  }
  try {
    const parts = await Promise.all(list.sources.map(resolveSource));
    const seen = new Set();
    const items = parts.flat()
      .filter((x) => x.sourceId && !seen.has(x.sourceId) && seen.add(x.sourceId))
      .sort(byDate);
    try { localStorage.setItem(CACHE_PREFIX + list.key, JSON.stringify({ at: Date.now(), items })); } catch { /* storage full */ }
    return items;
  } catch (err) {
    if (cached) return cached.items;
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
