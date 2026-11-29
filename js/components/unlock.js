// "Achievement unlocked" pop-up that slides in at the top of the screen.

import { esc } from '../utils.js';
import { haptic } from '../motion.js';
import { badgeSVG } from './badge.js';

let current = null;

export function showUnlock(fresh) {
  current?.remove();
  const one = fresh.length === 1 ? fresh[0] : null;
  const top = fresh.find((f) => f.kind === 'tier') || fresh[0];
  const art = top.kind === 'tier'
    ? badgeSVG(top.cat.icon, { tier: top.tier.tier, index: top.index, size: 46, pips: false })
    : badgeSVG(top.special.icon, { special: true, size: 46, pips: false });
  const title = one
    ? (one.kind === 'tier' ? one.tier.name : one.special.name)
    : `${fresh.length} achievements unlocked`;
  const sub = one
    ? (one.kind === 'tier' ? `${one.cat.label} · ${one.tier.tier.label}` : one.special.desc)
    : fresh.slice(0, 3).map((f) => (f.kind === 'tier' ? f.tier.name : f.special.name)).join(', ') + (fresh.length > 3 ? '…' : '');

  const el = document.createElement('a');
  el.href = '#/achievements';
  el.className = 'unlock-pop';
  el.innerHTML = `
    <div class="unlock-art">${art}</div>
    <div class="unlock-text">
      <span class="unlock-kicker">Achievement unlocked</span>
      <b>${esc(title)}</b>
      <span>${esc(sub)}</span>
    </div>`;
  document.body.appendChild(el);
  current = el;
  haptic(20);
  const hide = () => {
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 400);
  };
  el.addEventListener('click', hide);
  setTimeout(hide, 5000);
}
