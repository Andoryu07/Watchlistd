// A ring of cards you turn left and right, like a carousel seen from a bit
// above: the card in front is big, the others go round behind it. It turns
// with your finger, keeps going when you flick it and stops on a card.
//
// Only transform and opacity change while it moves, once per frame.

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const MAX_STEP = 8; // with more cards than this the ones at the back are out of sight

/**
 * mountRing(el, { count, start, onSettle(i), onOpen(i) }): `el` holds the
 * cards as children. Returns { go(i), turn(±1), index(), destroy() }.
 */
export function mountRing(el, { count, start = 0, onSettle = () => {}, onOpen = () => {} }) {
  const cards = [...el.children];
  let pos = start; // which card is in front; fractions while turning, any whole number of rounds
  let settled = start;
  let anim = 0;
  let drag = null;
  let suppressClick = false;

  const mod = (i) => ((i % count) + count) % count;
  const around = Math.min(count, MAX_STEP);
  const step = (Math.PI * 2) / around;

  function paint() {
    const w = el.clientWidth;
    const card = cards[0].offsetWidth;
    const radius = Math.min(w / 2 - card * 0.2, card * 1.55); // side cards peek out at the edges
    cards.forEach((c, i) => {
      let d = mod(i - pos); // 0 = in front
      if (d > count / 2) d -= count;
      const away = Math.abs(d);
      const angle = d * step;
      const depth = (1 + Math.cos(angle)) / 2; // 1 in front, 0 at the back
      const gone = count > MAX_STEP ? Math.max(0, Math.min(1, MAX_STEP / 2 - away)) : 1;
      const scale = 0.5 + depth * 0.5;
      c.style.transform = `translate3d(${(Math.sin(angle) * radius).toFixed(1)}px, ${((depth - 1) * card * 0.74).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
      c.style.opacity = String(gone.toFixed(2));
      c.style.zIndex = String(Math.round(depth * 100));
      c.style.setProperty('--shade', ((1 - depth) * 0.62).toFixed(2));
      c.style.pointerEvents = gone < 0.3 ? 'none' : '';
      c.classList.toggle('front', away < 0.5);
    });
  }

  function settle() {
    pos = mod(Math.round(pos));
    paint();
    cards.forEach((c, i) => { c.tabIndex = i === pos ? 0 : -1; c.setAttribute('aria-hidden', String(i !== pos)); });
    if (settled !== pos) { settled = pos; onSettle(pos); }
  }

  function to(target) {
    cancelAnimationFrame(anim);
    if (reduced()) { pos = target; settle(); return; }
    const from = pos;
    const time = Math.min(620, 300 + Math.abs(target - from) * 110);
    let t0 = 0;
    const frame = (now) => {
      t0 ||= now;
      const t = Math.min(1, (now - t0) / time);
      pos = from + (target - from) * (1 - (1 - t) ** 3);
      if (t < 1) { paint(); anim = requestAnimationFrame(frame); } else { pos = target; settle(); }
    };
    anim = requestAnimationFrame(frame);
  }
  /** Turn to a card the short way round. */
  const go = (i) => {
    let d = mod(i - pos);
    if (d > count / 2) d -= count;
    to(Math.round(pos + d));
  };
  const turn = (by) => { if (count > 1) to(Math.round(pos) + by); };

  // ---------- Dragging ----------
  const onDown = (e) => {
    if (count < 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    suppressClick = false;
    drag = { id: e.pointerId, x: e.clientX, from: pos, moved: false, samples: [[e.timeStamp, e.clientX]] };
  };
  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved) {
      if (Math.abs(dx) < 6) return;
      drag.moved = true;
      cancelAnimationFrame(anim);
      drag.x = e.clientX;
      drag.from = pos;
      try { el.setPointerCapture(e.pointerId); } catch { /* already gone */ }
      return;
    }
    drag.samples.push([e.timeStamp, e.clientX]);
    if (drag.samples.length > 5) drag.samples.shift();
    pos = drag.from - dx / (cards[0].offsetWidth * 0.95);
    cancelAnimationFrame(anim);
    anim = requestAnimationFrame(paint);
  };
  const onUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { moved, samples, from } = drag;
    drag = null;
    if (!moved) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 60);
    const [t0, x0] = samples[0];
    const [t1, x1] = samples.at(-1);
    const speed = t1 > t0 && e.timeStamp - t1 < 80 ? (x1 - x0) / (t1 - t0) : 0; // px per ms
    let target = Math.round(pos - speed * 0.75);
    // A flick always moves at least one card, however short
    if (Math.abs(speed) > 0.3 && target === Math.round(from)) target -= Math.sign(speed);
    to(target);
  };
  const onClick = (e) => {
    const i = cards.indexOf(e.target.closest('.wheel-card'));
    if (i < 0) return;
    e.preventDefault();
    if (suppressClick) return;
    if (i === settled) onOpen(i); else go(i);
  };
  const onKey = (e) => {
    if (e.target.closest?.('input, textarea, select') || document.querySelector('.sheet-backdrop')) return;
    if (e.key === 'ArrowLeft') turn(-1);
    else if (e.key === 'ArrowRight') turn(1);
  };

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  const sizes = new ResizeObserver(paint);
  sizes.observe(el);
  settle();

  return {
    go,
    turn,
    index: () => settled,
    destroy() {
      cancelAnimationFrame(anim);
      sizes.disconnect();
      document.removeEventListener('keydown', onKey);
    },
  };
}
