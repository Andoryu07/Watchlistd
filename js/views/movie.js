import { setTopbar, icons, emptyState, toast } from '../ui.js';
import { esc } from '../utils.js';
import * as db from '../db.js';
import { createRatingInput } from '../components/rating.js';
import { mountDiarySection } from '../components/log.js';
import {
  heroHTML, overviewHTML, clampOverview, toggleButtonsHTML, bindToggles, syncToggles,
  reviewCardHTML, bindReview, openMoreMenu, updateHeroRing, updatePublic, backgroundRefresh,
} from '../components/detail.js';

export async function render(root, id) {
  const movie = await db.get('movies', id);
  if (!movie) {
    setTopbar({ title: 'Not found', back: true });
    root.innerHTML = emptyState({ title: 'Movie not found', text: 'It may have been deleted.' });
    return;
  }

  setTopbar({ title: movie.title, back: true, overlay: true, actions: `<button class="icon-btn" id="more" aria-label="More">${icons.more}</button>` });

  const meta = [
    movie.year,
    movie.runtime ? `${movie.runtime} min` : '',
    movie.directors?.length ? `Directed by ${movie.directors.map(esc).join(', ')}` : '',
  ].filter(Boolean).join(' · ');

  root.innerHTML = `
    ${heroHTML(movie, meta)}
    <div class="detail-grid">
      <aside class="detail-side">
        ${toggleButtonsHTML(movie)}
        ${overviewHTML(movie)}
      </aside>
      <div class="detail-main">
        <section class="card">
          <h2 class="card-title">Your rating</h2>
          <div id="rating"></div>
          <div id="compare"></div>
        </section>
        ${reviewCardHTML(movie)}
        <div id="diary-anchor"></div>
      </div>
    </div>`;

  clampOverview(root);
  bindToggles(root, movie, 'movies');
  const flushReview = bindReview(root, movie, 'movies');

  root.querySelector('#rating').appendChild(createRatingInput({
    value: movie.rating,
    label: 'Your rating',
    onChange: async (value) => {
      movie.rating = value;
      if (value !== null) {
        movie.watched = true;
        if (movie.watchlist) {
          movie.watchlist = false;
          toast('Rated and removed from watchlist');
        }
      }
      await db.put('movies', movie);
      syncToggles(root, movie);
      updateHeroRing(root, value);
      updatePublic(root, movie);
    },
  }));

  document.getElementById('more').onclick = async () => {
    if ((await openMoreMenu(movie, 'movies')) === 'saved') render(root, id);
  };

  await mountDiarySection(root, movie, () => render(root, id));
  updatePublic(root, movie);
  backgroundRefresh(root, movie, () => render(root, id));

  return () => { flushReview(); };
}
