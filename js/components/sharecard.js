// "Share as image": a 1080×1350 card of a title with your rating, review
// and when you watched it, to send to friends.

import * as db from '../db.js';
import { formatDate } from '../utils.js';
import { loadImage, font, fitText, box, drawPoster, shareCanvas, LIME, INK, PAPER } from './wrappedcard.js';

const W = 1080;

/** Wrap text into at most `maxLines` lines of width `maxW` (ellipsis on the last). */
function wrapLines(ctx, text, maxW, maxLines) {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxW) { line = next; continue; }
    if (line) lines.push(line);
    line = word;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.replace(/[\s,.;:]+$/, '')}…`;
  }
  return lines;
}

function star(ctx, cx, cy, r, filled) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r * 0.45 : r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx[i ? 'lineTo' : 'moveTo'](cx + rad * Math.cos(a), cy + rad * Math.sin(a));
  }
  ctx.closePath();
  ctx.fillStyle = filled ? INK : 'rgba(20,18,16,0.15)';
  ctx.fill();
}

export async function renderTitleCard(item) {
  await document.fonts?.ready;
  const entries = (await db.getByIndex('diary', 'mediaId', item.id)).filter((e) => e.date).sort((a, b) => b.date.localeCompare(a.date));
  const last = entries[0];
  const review = (item.review || '').trim();
  const H = review ? 1350 : 1080; // square without a review
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Background: blurred backdrop on ink, with the lime card on top
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, H);
  const backdrop = await loadImage(item.backdrop || item.poster);
  if (backdrop) {
    ctx.save();
    ctx.filter = 'blur(18px) saturate(1.2)';
    const sc = Math.max(W / backdrop.width, H / backdrop.height);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(backdrop, (W - backdrop.width * sc) / 2, (H - backdrop.height * sc) / 2, backdrop.width * sc, backdrop.height * sc);
    ctx.restore();
  }
  ctx.fillStyle = 'rgba(243,238,227,0.08)';
  for (let y = 20; y < H; y += 40) for (let x = 20; x < W; x += 40) { ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); }

  box(ctx, 60, 60, W - 120, H - 120, { fill: PAPER, r: 40, shadow: 14, line: 8 });

  // Poster
  const posterImg = await loadImage(item.poster);
  drawPoster(ctx, posterImg, 110, 110, 380, 570);

  // Kicker + title
  const textX = 540;
  const textW = W - 120 - 50 - textX + 60;
  ctx.fillStyle = INK;
  font(ctx, 28, { mono: true, weight: 700 });
  const kind = item.type === 'show' ? 'TV SHOW' : 'MOVIE';
  ctx.fillText(item.rating !== null ? `${kind} · I RATED IT` : `${kind} · ON MY LIST`, textX, 150);

  font(ctx, 92);
  const titleLines = wrapLines(ctx, item.title.toUpperCase(), textW, 3);
  let y = 240;
  titleLines.forEach((l) => { fitText(ctx, l, textX, y, textW, 92); y += 86; });
  font(ctx, 34, { weight: 600, display: false });
  ctx.fillStyle = 'rgba(20,18,16,0.7)';
  const meta = [item.year, item.type === 'movie' && item.directors?.length ? item.directors[0] : item.network?.split(', ')[0]].filter(Boolean).join(' · ');
  if (meta) fitText(ctx, meta, textX, y - 20, textW, 34, { weight: 600, display: false });

  // Rating block
  if (item.rating !== null && item.rating !== undefined) {
    const ry = Math.max(y + 30, 470);
    box(ctx, textX, ry, 270, 170, { fill: LIME, r: 26, shadow: 10, line: 7 });
    ctx.fillStyle = INK;
    font(ctx, 140);
    ctx.fillText(item.rating.toFixed(1), textX + 26, ry + 142);
    font(ctx, 26, { mono: true, weight: 700 });
    ctx.fillText('/ 10', textX + 296, ry + 150);
    const full = Math.round(item.rating / 2);
    for (let i = 0; i < 5; i++) star(ctx, textX + 20 + i * 50, ry + 215, 22, i < full);
  } else if (item.favorite) {
    ctx.fillStyle = INK;
    font(ctx, 44);
    ctx.fillText('♥ A FAVOURITE', textX, Math.max(y + 60, 520));
  }

  // Shows without a review: episode progress and the best episode
  if (!review && item.type === 'show' && item.seasons?.length) {
    const eps = item.seasons.flatMap((se) => se.episodes.map((e) => ({ ...e, s: se.number })));
    const seen = eps.filter((e) => e.watched || e.rating !== null).length;
    const best = eps.filter((e) => e.rating !== null).sort((a, b) => b.rating - a.rating)[0];
    ctx.fillStyle = INK;
    font(ctx, 30, { mono: true, weight: 700 });
    const line = [`${seen}/${eps.length} EPISODES`, best ? `BEST S${best.s}E${best.number} · ${best.rating.toFixed(1)}` : ''].filter(Boolean).join('  ·  ');
    fitText(ctx, line, 110, 790, W - 220, 30, { mono: true, weight: 700 });
  }

  // Review
  let ty = 760;
  if (review) {
    ctx.fillStyle = INK;
    font(ctx, 120);
    ctx.fillText('“', 104, ty + 40);
    font(ctx, 42, { weight: 600, display: false });
    const lines = wrapLines(ctx, review, W - 260, 6);
    lines.forEach((l, i) => ctx.fillText(l, 170, ty + 10 + i * 58));
    ty += 10 + lines.length * 58 + 30;
  }

  // Footer: when watched + favourite + brand
  ctx.fillStyle = INK;
  ctx.fillRect(110, H - 200, W - 220, 5);
  font(ctx, 28, { mono: true, weight: 700 });
  const bits = [];
  if (last) bits.push(`${last.rewatch ? 'REWATCHED' : 'WATCHED'} ${formatDate(last.date, { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()}`);
  if (entries.length > 1) bits.push(`${entries.length}× IN MY DIARY`);
  if (item.favorite && item.rating !== null) bits.push('♥ FAVOURITE');
  fitText(ctx, bits.join('  ·  ') || 'FROM MY WATCHLISTD', 110, H - 140, W - 220, 28, { mono: true, weight: 700 });
  ctx.textAlign = 'right';
  font(ctx, 26, { mono: true, weight: 700 });
  ctx.fillText('WATCHLISTD', W - 110, H - 100);
  ctx.textAlign = 'left';
  return canvas;
}

export async function shareTitleCard(item) {
  const canvas = await renderTitleCard(item);
  const slug = item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'title';
  return shareCanvas(canvas, `watchlistd-${slug}.png`, item.title, `Share ${item.title}`);
}
