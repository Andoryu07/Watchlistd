// Genre page: your titles in a genre, plus popular / top rated / new ones
// from TMDB (needs a key) to explore.

import { setTopbar, icons, emptyState } from '../ui.js';
import { esc, average, formatRating } from '../utils.js';
import * as db from '../db.js';
import { hasTmdb, genreIdFor, genreKeys, normGenre, discover } from '../api.js';
import { shelfHTML, bindShelf } from '../components/detail.js';
import { inLibrary } from '../media.js';

const SORTS = { popular: 'Popular', top: 'Top rated', new: 'Newest' };

export async function render(root, type, name) {
  setTopbar({ title: name, back: true });
  const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
  const library = new Map([...movies, ...shows].filter((x) => x.sourceId).map((x) => [x.sourceId, x]));
  let sort = 'popular';
  let token = 0;

  const ownIn = (t) => {
    const keys = genreKeys(name, t);
    return (t === 'movie' ? movies : shows)
      .filter((x) => inLibrary(x) && (x.genres || []).some((g) => keys.includes(normGenre(g))))
      .sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
  };

  async function draw() {
    const id = ++token;
    const mine = ownIn(type);
    const rated = mine.filter((x) => x.rating !== null);
    const avg = average(rated.map((x) => x.rating));
    const otherCount = ownIn(type === 'movie' ? 'show' : 'movie').length;
    root.innerHTML = `
      <header class="genre-head">
        <span class="label">Genre</span>
        <h1 class="genre-title">${esc(name)}</h1>
        <div class="segmented genre-type" id="g-type">
          <button data-type="movie">Movies</button>
          <button data-type="show">TV shows</button>
        </div>
      </header>
      <section class="card genre-mine">
        <div class="card-head wrap">
          <h2 class="card-title">In your library</h2>
          <span class="faint small">${mine.length ? `${mine.length} ${type === 'movie' ? 'movie' : 'show'}${mine.length === 1 ? '' : 's'}${avg !== null ? ` · your average ${formatRating(avg)}` : ''}` : ''}</span>
        </div>
        <div id="g-mine">${mine.length ? '' : `<p class="faint small">No ${name.toLowerCase()} ${type === 'movie' ? 'movies' : 'shows'} in your library yet${otherCount ? ` — but you have ${otherCount} in ${type === 'movie' ? 'TV shows' : 'movies'}` : ''}.</p>`}</div>
      </section>
      <div class="toolbar genre-toolbar">
        <h2 class="section-title">Explore</h2>
        <div class="chips" id="g-sort">${Object.entries(SORTS).map(([k, v]) => `<button class="chip" data-sort="${k}">${v}</button>`).join('')}</div>
      </div>
      <div id="g-explore"></div>`;
    root.querySelectorAll('#g-type button').forEach((b) => b.classList.toggle('active', b.dataset.type === type));
    root.querySelectorAll('#g-sort .chip').forEach((b) => b.classList.toggle('active', b.dataset.sort === sort));

    if (mine.length) {
      const items = mine.map((x) => ({ type: x.type, sourceId: x.sourceId || `local:${x.id}`, title: x.title, year: x.year, poster: x.poster, publicScore: x.publicRating?.value ?? null }));
      const lib = new Map(library);
      mine.forEach((x) => lib.set(x.sourceId || `local:${x.id}`, x));
      const slot = root.querySelector('#g-mine');
      slot.innerHTML = shelfHTML(items, lib, '', {});
      slot.querySelector('.section-title')?.remove();
      bindShelf(slot.querySelector('.recs'), items, lib);
    }

    root.querySelector('#g-type').onclick = (e) => {
      const b = e.target.closest('[data-type]');
      if (!b || b.dataset.type === type) return;
      type = b.dataset.type;
      history.replaceState(null, '', `#/genre/${type}/${encodeURIComponent(name)}`);
      draw();
    };
    root.querySelector('#g-sort').onclick = (e) => {
      const b = e.target.closest('[data-sort]');
      if (!b || b.dataset.sort === sort) return;
      sort = b.dataset.sort;
      draw();
    };

    const exploreEl = root.querySelector('#g-explore');
    if (!hasTmdb()) {
      exploreEl.innerHTML = '<p class="hint">Add a TMDB API key in <a class="link" href="#/settings">Settings</a> to explore popular titles in this genre.</p>';
      return;
    }
    exploreEl.innerHTML = `<div class="grid">${'<div class="tile skeleton"><div class="poster"></div><div class="sk-line"></div></div>'.repeat(10)}</div>`;
    let genreId;
    try {
      genreId = await genreIdFor(name, type);
    } catch {
      if (id === token) exploreEl.innerHTML = '<p class="hint">Couldn\'t reach TMDB. Are you offline?</p>';
      return;
    }
    if (id !== token) return;
    if (!genreId) {
      exploreEl.innerHTML = emptyState({ icon: icons.search, title: `No “${esc(name)}” ${type === 'movie' ? 'movie' : 'TV'} genre`, text: `TMDB doesn't use this genre for ${type === 'movie' ? 'movies' : 'TV shows'}. Try the other tab.` });
      return;
    }

    let page = 1;
    let list = [];
    const loadMore = async () => {
      const res = await discover(type, genreId, sort, page);
      if (id !== token) return;
      list = list.concat(res.results.filter((r) => !list.some((x) => x.sourceId === r.sourceId)));
      exploreEl.innerHTML = `${shelfHTML(list, library, '', { layout: 'grid' })}
        ${page < res.totalPages ? '<button class="btn btn-block load-more" id="g-more">Load more</button>' : ''}`;
      exploreEl.querySelector('.section-title')?.remove();
      bindShelf(exploreEl.querySelector('.recs'), list, library);
      exploreEl.querySelector('#g-more')?.addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        e.currentTarget.textContent = 'Loading…';
        page++;
        await loadMore();
      });
    };
    try {
      await loadMore();
    } catch (err) {
      if (id === token) exploreEl.innerHTML = `<p class="hint error">${esc(err.message)}</p>`;
    }
  }

  draw();
}
