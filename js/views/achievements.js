// Achievements page: overall collection progress, tiered badge cards by
// group, and one-off special badges.

import { setTopbar, openSheet } from '../ui.js';
import { esc, formatDate } from '../utils.js';
import { evaluate, TIERS } from '../achievements.js';
import { badgeSVG } from '../components/badge.js';
import { countUp } from '../motion.js';

const num = (n) => Number(n).toLocaleString();
/** "entry" → "entries", "rewatch" → "rewatches", "perfect 10" → "perfect 10s". */
const unitWord = (n, unit) => {
  if (n === 1) return unit;
  if (/[^aeiou]y$/.test(unit)) return `${unit.slice(0, -1)}ies`;
  if (/(ch|sh|s|x)$/.test(unit)) return `${unit}es`;
  return `${unit}s`;
};
const monthYear = (d) => (d ? formatDate(d, { month: 'short', year: 'numeric' }) : '');

function cardHTML(c, i) {
  const top = c.unlocked ? c.tiers[c.unlocked - 1] : null;
  const shownTier = top ? c.unlocked - 1 : 0;
  const sub = top
    ? `${num(c.value)} ${unitWord(c.value, c.unit)}${top.date ? ` · ${monthYear(top.date)}` : ''}${c.note ? ` · ${esc(c.note)}` : ''}`
    : `${num(c.value)} so far${c.note ? ` · ${esc(c.note)}` : ''}`;
  return `
    <article class="ach-card ${top ? '' : 'none'}" data-cat="${i}" tabindex="0">
      <div class="ach-main">
        <div class="ach-badge">${badgeSVG(c.icon, { tier: TIERS[shownTier], index: shownTier, locked: !top, size: 64 })}</div>
        <div class="ach-text">
          <span class="ach-label">${esc(c.label)}</span>
          <h3 class="ach-name">${top ? esc(top.name) : 'Not unlocked yet'}</h3>
          <div class="ach-sub">${sub}</div>
          <span class="ach-chip" ${top ? `style="--tc:${top.tier.color}"` : ''}>${top ? `${top.tier.label} · tier ${c.unlocked} of ${c.tiers.length}` : `First tier at ${num(c.tiers[0].threshold)}`}</span>
        </div>
      </div>
      ${c.next ? `
        <div class="ach-next">
          <div class="ach-bar"><i style="width:${Math.round(c.next.progress * 100)}%"></i></div>
          <span>${num(c.next.threshold - c.value)} to <b>${esc(c.next.name)}</b></span>
        </div>` : '<div class="ach-next maxed"><span>Every tier unlocked</span></div>'}
      <div class="ach-tiers">
        ${c.tiers.map((t, ti) => `
          <div class="ach-tier ${t.done ? 'done' : ''}" title="${esc(t.name)} — ${num(t.threshold)}">
            ${badgeSVG(c.icon, { tier: t.tier, index: ti, locked: !t.done, size: 30, pips: false })}
            <span>${num(t.threshold)}</span>
          </div>`).join('')}
      </div>
    </article>`;
}

function specialHTML(s, i) {
  return `
    <article class="ach-card ach-special ${s.done ? '' : 'none'}" data-special="${i}">
      <div class="ach-main">
        <div class="ach-badge">${badgeSVG(s.icon, { special: true, locked: !s.done, size: 56, pips: false })}</div>
        <div class="ach-text">
          <span class="ach-label">${esc(s.label)}</span>
          <h3 class="ach-name">${esc(s.name)}</h3>
          <div class="ach-sub">${esc(s.desc)}</div>
          <span class="ach-chip" ${s.done ? 'style="--tc:#ff8fb1"' : ''}>${s.done ? `Unlocked${s.date ? ` · ${monthYear(s.date)}` : ''}` : 'Locked'}</span>
        </div>
      </div>
    </article>`;
}

export async function render(root) {
  setTopbar({ title: 'Achievements', back: true });
  const state = await evaluate();
  const pct = Math.round((state.unlocked / state.total) * 100);
  const groups = [...new Set(state.cats.map((c) => c.group))];

  root.innerHTML = `
    <section class="ach-collection">
      <span class="label">Collection</span>
      <div class="ach-count"><b data-count>${state.unlocked}</b> / ${state.total} badges unlocked <span class="faint">${pct}%</span></div>
      <div class="ach-bar big"><i style="width:${pct}%"></i></div>
      <div class="ach-tier-legend">${TIERS.map((t) => `<span><i style="background:${t.color}"></i>${t.label}</span>`).join('')}</div>
    </section>
    ${groups.map((g) => `
      <h2 class="section-title">${esc(g)}</h2>
      <div class="ach-grid">${state.cats.map((c, i) => (c.group === g ? cardHTML(c, i) : '')).join('')}</div>`).join('')}
    <h2 class="section-title">Special</h2>
    <div class="ach-grid specials">${state.specials.map(specialHTML).join('')}</div>`;

  countUp(root);

  root.addEventListener('click', (e) => {
    const card = e.target.closest('[data-cat]');
    if (card) openDetails(state.cats[Number(card.dataset.cat)]);
  });
}

function openDetails(c) {
  openSheet((sheet) => {
    sheet.insertAdjacentHTML('beforeend', `
      <div class="ach-sheet-head">
        ${badgeSVG(c.icon, { tier: TIERS[Math.max(0, c.unlocked - 1)], index: Math.max(0, c.unlocked - 1), locked: !c.unlocked, size: 72 })}
        <div><h2>${esc(c.label)}</h2><p class="sheet-sub">${c.hint ? `${esc(c.hint)} · ` : ''}currently ${num(c.value)}${c.note ? ` (${esc(c.note)})` : ''}</p></div>
      </div>
      <ul class="ach-tier-list">
        ${c.tiers.map((t, i) => `
          <li class="${t.done ? 'done' : ''}">
            ${badgeSVG(c.icon, { tier: t.tier, index: i, locked: !t.done, size: 40, pips: false })}
            <div><b>${esc(t.name)}</b><span class="faint small">${t.tier.label} · ${num(t.threshold)} ${unitWord(t.threshold, c.unit)}</span></div>
            <span class="ach-when small">${t.done ? (t.date ? formatDate(t.date) : 'Unlocked') : `${num(t.threshold - c.value)} to go`}</span>
          </li>`).join('')}
      </ul>`);
  });
}
