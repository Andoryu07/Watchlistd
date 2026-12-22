import { setTopbar, icons, emptyState, toast } from '../ui.js';
import { esc } from '../utils.js';
import * as db from '../db.js';
import { createRatingInput } from '../components/rating.js';
import { mountDiarySection, offerDiaryRatingSync } from '../components/log.js';
import { loadTitle } from '../media.js';
import {
  heroHTML, overviewHTML, clampOverview, toggleButtonsHTML, bindToggles, syncToggles,
  reviewCardHTML, bindReview, openMoreMenu, updateHeroRing, updatePublic, backgroundRefresh,
  factsHTML, trailerHTML, castHTML, recsHTML, bindRecs, previewGate, previewNoteHTML, watchPreviewSave,
} from '../components/detail.js';
import { releaseStripHTML, bindRelease } from '../components/follow.js';

export async function render(root, id) {
  if (await previewGate(root, 'movie', id, () => render(root, id))) return undefined;
  const [movie, allMovies] = await Promise.all([loadTitle('movie', id).catch(() => null), db.getAll('movies')]);
  const library = new Map(allMovies.filter((m) => m.sourceId).map((m) => [m.sourceId, m]));
  if (!movie) {
    setTopbar({ title: 'Not found', back: true });
    root.innerHTML = emptyState({ title: 'Movie not found', text: 'It may have been deleted.' });
    return;
  }

  setTopbar({ title: movie.title, back: true, overlay: true, actions: `<button class="icon-btn" id="more" aria-label="More" ${movie.preview ? 'hidden' : ''}>${icons.more}</button>` });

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
        ${releaseStripHTML(movie)}
        ${previewNoteHTML(movie)}
        ${overviewHTML(movie)}
        ${trailerHTML(movie)}
        ${factsHTML(movie)}
      </aside>
      <div class="detail-main">
        <section class="card">
          <h2 class="card-title">Your rating</h2>
          <div id="rating"></div>
          <div id="compare"></div>
          <div id="rating-sync"></div>
        </section>
        ${reviewCardHTML(movie)}
        ${castHTML(movie)}
        <div id="diary-anchor"></div>
      </div>
    </div>
    ${recsHTML(movie, library)}`;

  clampOverview(root);
  bindToggles(root, movie, 'movies');
  bindRelease(root, movie);
  const flushReview = bindReview(root, movie, 'movies');
  let diaryCard = null;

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
      offerDiaryRatingSync(root.querySelector('#rating-sync'), movie, value, () => diaryCard?.refresh());
    },
  }));

  document.getElementById('more').onclick = async () => {
    if ((await openMoreMenu(movie, 'movies')) === 'saved') render(root, id);
  };

  diaryCard = await mountDiarySection(root, movie, () => render(root, id));
  updatePublic(root, movie);
  bindRecs(root, movie, library);
  backgroundRefresh(root, movie, () => render(root, id));

  const stopWatching = watchPreviewSave(root, movie);
  return () => { flushReview(); stopWatching(); };
}
