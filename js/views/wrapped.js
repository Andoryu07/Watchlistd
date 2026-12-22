// Wrapped: a full-screen story of your year. Tap (or swipe, or ←/→) through
// the slides; the last one has a shareable image.

import { icons, toast } from '../ui.js';
import { esc, formatDate } from '../utils.js';
import { formatMinutes } from '../stats.js';
import { buildWrapped, wrappedYears, defaultYear } from '../wrapped.js';
import { shareWrappedImage } from '../components/wrappedcard.js';

const poster = (item, cls = '') => `<span class="wr-poster ${cls}">${item.poster ? `<img src="${esc(item.poster)}" alt="">` : icons[item.type === 'movie' ? 'film' : 'tv']}</span>`;
const n = (x) => Number(x).toLocaleString();
const s = (count, word, plural = `${word}s`) => `${n(count)} ${count === 1 ? word : plural}`;

function slidesFor(w, years) {
  const out = [];
  const add = (cls, html) => out.push({ cls, html });

  add('wr-lime', `
    <p class="wr-kicker">Watchlistd wrapped</p>
    <h1 class="wr-year">${esc(w.year)}</h1>
    <p class="wr-big-line">Your year in movies &amp; TV.</p>
    <p class="wr-hint">Tap to start →</p>`);

  const change = w.prevHours ? Math.round(((w.hours - w.prevHours) / w.prevHours) * 100) : null;
  add('wr-ink', `
    <p class="wr-kicker">This year you spent</p>
    <div class="wr-giant">${n(w.hours)}</div>
    <p class="wr-big-line">hours watching</p>
    <p class="wr-sub">That's ${formatMinutes(w.totalMinutes)} in total, or ${(w.totalMinutes / 1440).toFixed(1)} full days${change !== null ? `, <b>${change >= 0 ? '+' : ''}${change}%</b> compared with ${Number(w.year) - 1}` : ''}.</p>`);

  add('wr-paper', `
    <p class="wr-kicker">It added up to</p>
    <div class="wr-stats">
      <div class="wr-stat"><b>${n(w.movieCount)}</b><span>${w.movieCount === 1 ? 'movie' : 'movies'}</span></div>
      <div class="wr-stat"><b>${n(w.episodeCount)}</b><span>episodes${w.showCount ? ` of ${s(w.showCount, 'show')}` : ''}</span></div>
      <div class="wr-stat"><b>${n(w.activeDays)}</b><span>days with something on</span></div>
    </div>
    ${w.rewatches ? `<p class="wr-sub">Including ${s(w.rewatches, 'rewatch', 'rewatches')}. Some things are worth seeing twice.</p>` : ''}`);

  if (w.topMonth) {
    const max = Math.max(...w.months.map((m) => m.minutes), 1);
    add('wr-blue', `
      <p class="wr-kicker">Your biggest month</p>
      <h2 class="wr-title">${esc(w.topMonth.label.split(' ')[0])}</h2>
      <div class="wr-bars">${w.months.map((m, i) => `<span class="${m === w.topMonth ? 'top' : ''}" style="--h:${Math.max(3, Math.round((m.minutes / max) * 100))}%;--i:${i}"><i></i><small>${esc(m.short)}</small></span>`).join('')}</div>
      <p class="wr-sub">${formatMinutes(w.topMonth.minutes)} of watching${w.topWeekday ? `. Your favourite day for it: <b>${esc(w.topWeekday)}s</b>` : ''}.</p>`);
  }

  if (w.movies.length) {
    const [first, ...rest] = w.movies;
    add('wr-paper', `
      <p class="wr-kicker">Your top ${w.movies.length === 1 ? 'movie' : 'movies'}</p>
      <div class="wr-top">
        ${poster(first.item, 'big')}
        <div><span class="wr-rank">#1</span><h2 class="wr-title">${esc(first.item.title)}</h2><span class="wr-score">${first.rating.toFixed(1)}</span></div>
      </div>
      ${rest.length ? `<ol class="wr-list" start="2">${rest.map((x) => `<li>${poster(x.item, 'sm')}<span>${esc(x.item.title)}</span><b>${x.rating.toFixed(1)}</b></li>`).join('')}</ol>` : ''}`);
  }

  if (w.shows.length) {
    const [first, ...rest] = w.shows;
    add('wr-stamp', `
      <p class="wr-kicker">Your most-watched ${w.shows.length === 1 ? 'show' : 'shows'}</p>
      <div class="wr-top">
        ${poster(first.item, 'big')}
        <div><span class="wr-rank">#1</span><h2 class="wr-title">${esc(first.item.title)}</h2><span class="wr-sub">${s(first.episodes, 'episode')} · ${formatMinutes(first.minutes)}</span></div>
      </div>
      ${rest.length ? `<ol class="wr-list" start="2">${rest.map((x) => `<li>${poster(x.item, 'sm')}<span>${esc(x.item.title)}</span><b>${x.episodes} ep</b></li>`).join('')}</ol>` : ''}`);
  }

  if (w.genres.length) {
    add('wr-lime', `
      <p class="wr-kicker">You were in the mood for</p>
      <h2 class="wr-title wr-xl">${esc(w.genres[0].genre)}</h2>
      <div class="wr-genres">${w.genres.map((g, i) => `<div style="--w:${Math.max(6, g.share)}%;--i:${i}"><span>${esc(g.genre)}</span><i></i><b>${g.share}%</b></div>`).join('')}</div>
      <p class="wr-sub">${w.tvShare >= 60 ? 'Mostly TV this year.' : w.tvShare <= 40 ? 'Mostly movies this year.' : 'An even split of movies and TV.'}</p>`);
  }

  const { actor, director } = w.people;
  if (actor || director) {
    add('wr-ink', `
      <p class="wr-kicker">The faces of your year</p>
      ${actor ? `
        <div class="wr-person">
          <span class="wr-face">${actor.photo ? `<img src="${esc(actor.photo)}" alt="">` : icons.star}</span>
          <div><h2 class="wr-title">${esc(actor.name)}</h2><p class="wr-sub">In ${s(actor.titles.length, 'title')} you watched: ${actor.titles.slice(0, 3).map(esc).join(', ')}${actor.titles.length > 3 ? '…' : ''}</p></div>
        </div>` : ''}
      ${director ? `<p class="wr-sub wr-director">Director you kept coming back to: <b>${esc(director.name)}</b> (${director.titles.slice(0, 3).map(esc).join(', ')})</p>` : ''}`);
  }

  if ((w.binge && w.binge.episodes >= 3) || w.streak.length >= 3) {
    add('wr-pink', `
      <p class="wr-kicker">Couldn't stop</p>
      ${w.binge && w.binge.episodes >= 3 ? `
        <div class="wr-giant">${w.binge.episodes}</div>
        <p class="wr-big-line">episodes of ${esc(w.binge.item.title)} in one day</p>
        <p class="wr-sub">${esc(formatDate(w.binge.date, { weekday: 'long', day: 'numeric', month: 'long' }))}: your biggest binge.</p>` : ''}
      ${w.streak.length >= 3 ? `<p class="wr-streak">${icons.calendar}<span>Longest streak: <b>${w.streak.length} days in a row</b> (${esc(formatDate(w.streak.from, { day: 'numeric', month: 'short' }))} – ${esc(formatDate(w.streak.to, { day: 'numeric', month: 'short' }))})</span></p>` : ''}`);
  }

  const maxD = Math.max(...w.distribution, 1);
  add('wr-blue', `
    <p class="wr-kicker">As a critic, you're</p>
    <h2 class="wr-title wr-xl">${esc(w.personality.name)}</h2>
    <p class="wr-big-line">${esc(w.personality.line)}</p>
    ${w.avg !== null ? `
      <div class="wr-dist">${w.distribution.map((c, i) => `<span style="--h:${Math.max(4, Math.round((c / maxD) * 100))}%;--i:${i}"><i></i><small>${i + 1}</small></span>`).join('')}</div>
      <p class="wr-sub">Average rating <b>${w.avg.toFixed(1)}</b>${w.tenOutOfTen ? ` · ${s(w.tenOutOfTen, 'perfect 10')}` : ''}.</p>` : ''}`);

  add('wr-lime wr-final', `
    <p class="wr-kicker">That was ${esc(w.year)}</p>
    <div class="wr-summary">
      <div><b>${n(w.hours)}</b><span>hours</span></div>
      <div><b>${n(w.movieCount)}</b><span>movies</span></div>
      <div><b>${n(w.episodeCount)}</b><span>episodes</span></div>
    </div>
    ${w.movies[0] ? `<p class="wr-sub">Top movie <b>${esc(w.movies[0].item.title)}</b>${w.shows[0] ? ` · top show <b>${esc(w.shows[0].item.title)}</b>` : ''}</p>` : ''}
    <div class="wr-actions">
      <button class="btn btn-primary wr-share" data-share>${icons.upload} Share my ${esc(w.year)}</button>
      <button class="btn" data-restart>${icons.repeat} Watch again</button>
    </div>
    ${years.length > 1 ? `<div class="wr-years"><span class="faint small">Other years:</span>${years.filter((y) => y !== w.year).map((y) => `<a class="chip" href="#/wrapped/${y}">${y}</a>`).join('')}</div>` : ''}`);
  return out;
}

export async function render(root, yearParam) {
  const years = await wrappedYears();
  const year = yearParam || defaultYear(years);
  const w = await buildWrapped(year);
  document.body.classList.add('story-mode');

  if (w.count < 5) {
    root.innerHTML = `
      <div class="wrapped"><section class="wr-slide wr-lime active">
        <button class="wr-close" aria-label="Close">${icons.x}</button>
        <p class="wr-kicker">Watchlistd wrapped</p><h1 class="wr-year">${esc(year)}</h1>
        <p class="wr-big-line">Not enough to wrap up yet.</p>
        <p class="wr-sub">Log a few more movies or episodes with dates in ${esc(year)} (at least 5) and your recap appears here.</p>
      </section></div>`;
    root.querySelector('.wr-close').onclick = close;
    return () => document.body.classList.remove('story-mode');
  }

  const slides = slidesFor(w, years);
  root.innerHTML = `
    <div class="wrapped" tabindex="-1">
      <div class="wr-progress">${slides.map(() => '<span><i></i></span>').join('')}</div>
      <button class="wr-close" aria-label="Close">${icons.x}</button>
      ${slides.map((sl, i) => `<section class="wr-slide ${sl.cls}" data-i="${i}" aria-hidden="true">${sl.html}</section>`).join('')}
    </div>`;
  const box = root.querySelector('.wrapped');
  const els = [...box.querySelectorAll('.wr-slide')];
  const bars = [...box.querySelectorAll('.wr-progress span')];
  let index = -1;

  const show = (i) => {
    i = Math.max(0, Math.min(els.length - 1, i));
    if (i === index) return;
    els.forEach((el, k) => { el.classList.toggle('active', k === i); el.setAttribute('aria-hidden', String(k !== i)); });
    bars.forEach((b, k) => b.classList.toggle('done', k <= i));
    index = i;
  };
  show(0);
  box.focus();

  box.querySelector('.wr-close').onclick = (e) => { e.stopPropagation(); close(); };
  box.addEventListener('click', (e) => {
    if (e.target.closest('a, button, .wr-actions')) return;
    const x = e.clientX / window.innerWidth;
    show(index + (x < 0.3 ? -1 : 1));
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); show(index + 1); }
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'Escape') close();
  });
  let sx = null;
  box.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', (e) => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx;
    sx = null;
    if (Math.abs(dx) > 50) { show(index + (dx < 0 ? 1 : -1)); box.dataset.swiped = '1'; setTimeout(() => delete box.dataset.swiped, 400); }
  });
  box.addEventListener('click', (e) => { if (box.dataset.swiped) e.stopImmediatePropagation(); }, true);

  box.querySelector('[data-restart]').onclick = () => show(0);
  box.querySelector('[data-share]').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await shareWrappedImage(w);
    } catch (err) {
      if (err?.name !== 'AbortError') toast(`Couldn't share: ${err.message}`);
    }
    btn.disabled = false;
  };

  return () => document.body.classList.remove('story-mode');
}

function close() {
  if (history.length > 1) history.back();
  else location.hash = '#/stats';
}
