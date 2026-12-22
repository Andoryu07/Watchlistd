// The shareable Wrapped image (1080×1920, story-sized), drawn on a canvas.

import { formatMinutes } from '../stats.js';

const W = 1080;
const H = 1920;
export const LIME = '#C6F432';
export const INK = '#141210';
export const PAPER = '#F3EEE3';
const STAMP = '#E0412B';
const BLUE = '#4257E8';

export function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    // A separate address: posters already shown on the page were cached
    // without the CORS header a canvas needs.
    img.src = `${src}${src.includes('?') ? '&' : '?'}canvas=1`;
    setTimeout(() => resolve(null), 8000);
  });
}

export function font(ctx, size, { weight = 800, display = true, mono = false } = {}) {
  ctx.font = `${weight} ${size}px ${mono ? '"JetBrains Mono", monospace' : '"Bricolage Grotesque Variable", system-ui, sans-serif'}`;
  try { ctx.fontStretch = display && !mono ? 'condensed' : 'normal'; } catch { /* older browsers */ }
}

/** Write text shrinking it until it fits `maxW`. */
export function fitText(ctx, text, x, y, maxW, size, opts) {
  let s = size;
  font(ctx, s, opts);
  while (ctx.measureText(text).width > maxW && s > 18) { s -= 2; font(ctx, s, opts); }
  if (ctx.measureText(text).width > maxW) {
    let t = text;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
    text = `${t}…`;
  }
  ctx.fillText(text, x, y);
  return s;
}

export function box(ctx, x, y, w, h, { fill = PAPER, r = 28, shadow = 10, line = 7 } = {}) {
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.roundRect(x + shadow, y + shadow, w, h, r); ctx.fill();
  ctx.fillStyle = fill;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  ctx.lineWidth = line; ctx.strokeStyle = INK; ctx.stroke();
}

export function drawPoster(ctx, img, x, y, w, h) {
  box(ctx, x, y, w, h, { fill: '#2b2823', r: 20, shadow: 8, line: 6 });
  if (!img) return;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 17); ctx.clip();
  const scale = Math.max(w / img.width, h / img.height);
  ctx.drawImage(img, x + (w - img.width * scale) / 2, y + (h - img.height * scale) / 2, img.width * scale, img.height * scale);
  ctx.restore();
}

export async function renderWrappedImage(w) {
  await document.fonts?.ready;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';

  // Background: lime with a dot grid
  ctx.fillStyle = LIME;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(20,18,16,0.12)';
  for (let y = 20; y < H; y += 40) for (let x = 20; x < W; x += 40) { ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); }

  // Header
  ctx.fillStyle = INK;
  font(ctx, 40, { mono: true, weight: 700 });
  ctx.fillText('WATCHLISTD WRAPPED', 80, 150);
  font(ctx, 330);
  ctx.fillText(w.year, 66, 450);

  // Big numbers
  const stats = [[w.hours, 'HOURS'], [w.movieCount, 'MOVIES'], [w.episodeCount, 'EPISODES']];
  const bw = 290;
  stats.forEach(([num, label], i) => {
    const x = 80 + i * (bw + 25);
    box(ctx, x, 520, bw, 210, { fill: i === 0 ? INK : PAPER });
    ctx.fillStyle = i === 0 ? LIME : INK;
    fitText(ctx, Number(num).toLocaleString(), x + 28, 650, bw - 56, 120);
    font(ctx, 30, { mono: true, weight: 700 });
    ctx.fillText(label, x + 30, 700);
  });

  // Top movies
  const top = w.movies.slice(0, 3);
  ctx.fillStyle = INK;
  font(ctx, 34, { mono: true, weight: 700 });
  ctx.fillText(top.length ? 'TOP MOVIES' : 'TOP SHOWS', 80, 830);
  const posterItems = top.length ? top.map((x) => ({ item: x.item, badge: x.rating.toFixed(1) })) : w.shows.slice(0, 3).map((x) => ({ item: x.item, badge: `${x.episodes} ep` }));
  const imgs = await Promise.all(posterItems.map((x) => loadImage(x.item.poster)));
  const pw = 280;
  const ph = 420;
  posterItems.forEach((x, i) => {
    const px = 80 + i * (pw + 45);
    drawPoster(ctx, imgs[i], px, 870, pw, ph);
    // rank + rating stickers
    box(ctx, px - 14, 856, 78, 64, { fill: INK, r: 16, shadow: 0, line: 5 });
    ctx.fillStyle = LIME; font(ctx, 40); ctx.fillText(`#${i + 1}`, px + 2, 902);
    box(ctx, px + pw - 120, 870 + ph - 54, 136, 70, { fill: LIME, r: 18, shadow: 6, line: 5 });
    ctx.fillStyle = INK; fitText(ctx, x.badge, px + pw - 104, 870 + ph - 4, 108, 46);
    ctx.fillStyle = INK;
    fitText(ctx, x.item.title, px, 870 + ph + 70, pw, 38, { weight: 700, display: false });
  });

  // Facts
  const facts = [];
  if (w.shows[0]) facts.push(['TOP SHOW', `${w.shows[0].item.title} · ${w.shows[0].episodes} ep`]);
  if (w.genres[0]) facts.push(['TOP GENRE', `${w.genres[0].genre} · ${w.genres[0].share}%`]);
  if (w.people.actor) facts.push(['MOST SEEN', `${w.people.actor.name} · ${w.people.actor.titles.length} titles`]);
  if (w.binge && w.binge.episodes >= 3) facts.push(['BIGGEST BINGE', `${w.binge.episodes} episodes in a day`]);
  else if (w.topMonth) facts.push(['BIGGEST MONTH', `${w.topMonth.label.split(' ')[0]} · ${formatMinutes(w.topMonth.minutes)}`]);
  const fy = 1405;
  const rows = facts.slice(0, 3).length;
  box(ctx, 80, fy, W - 160, 50 + rows * 72, { fill: PAPER });
  facts.slice(0, 3).forEach(([k, v], i) => {
    const y = fy + 72 + i * 72;
    ctx.fillStyle = [STAMP, BLUE, INK][i];
    font(ctx, 26, { mono: true, weight: 700 });
    ctx.fillText(k, 120, y);
    ctx.fillStyle = INK;
    fitText(ctx, v, 400, y + 4, W - 160 - 360, 40, { weight: 700, display: false });
  });

  // Personality
  const py = fy + 50 + rows * 72 + 34;
  box(ctx, 80, py, W - 160, 124, { fill: INK });
  ctx.fillStyle = LIME;
  font(ctx, 26, { mono: true, weight: 700 });
  ctx.fillText(w.avg !== null ? `AVG RATING ${w.avg.toFixed(1)}` : 'CRITIC TYPE', 120, py + 50);
  fitText(ctx, w.personality.name.toUpperCase(), 120, py + 104, W - 240, 56);

  ctx.fillStyle = INK;
  font(ctx, 26, { mono: true, weight: 700 });
  ctx.textAlign = 'right';
  ctx.fillText('MADE WITH WATCHLISTD', W - 80, H - 34);
  ctx.textAlign = 'left';

  return canvas;
}

const toBlob = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('image failed'))), 'image/png'));

/** Share (or save) the image: Android share sheet, Web Share with files, or a download. */
export async function shareWrappedImage(w) {
  const canvas = await renderWrappedImage(w);
  return shareCanvas(canvas, `watchlistd-wrapped-${w.year}.png`, `My ${w.year} on Watchlistd`, 'Share your year');
}

/** Share a canvas as a PNG: Android share sheet, Web Share with files, or a download. */
export async function shareCanvas(canvas, name, title, dialogTitle = title) {
  const cap = window.Capacitor;
  if (cap?.isNativePlatform?.()) {
    const data = canvas.toDataURL('image/png').split(',')[1];
    const { uri } = await cap.nativePromise('Filesystem', 'writeFile', { path: name, data, directory: 'CACHE' });
    try {
      await cap.nativePromise('Share', 'share', { title, files: [uri], dialogTitle });
    } catch (err) {
      if (/cancel/i.test(err?.message || '')) { const e = new Error('cancelled'); e.name = 'AbortError'; throw e; }
      throw err;
    }
    return;
  }
  const blob = await toBlob(canvas);
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
