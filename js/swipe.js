// Phones: swipe left / right on a main page to move between the tabs in the
// dock (Library, Diary, Search, Watchlist, Settings).
//
// The page follows the finger 1:1 (moved on the GPU, once per frame), keeps
// going in the direction you flicked when you let go, and the next tab
// slides in from that side. A short drag springs back.

export const TABS = ['#/library', '#/diary', '#/search', '#/watchlist', '#/settings'];

const EDGE = 24; // leave the screen edges to the system back gesture
const LOCK = 10; // px before deciding between a horizontal and vertical drag
const NO_SWIPE = 'input, textarea, select, [contenteditable="true"], .segmented, .rating-input, .rating, .graph-body, .heatmap, .qa-btns, [data-noswipe]';
const EASE_OUT = 'cubic-bezier(0.22, 0.8, 0.25, 1)';

/** True if the touch started on something that scrolls sideways itself. */
function scrollsSideways(el) {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 2) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

/** Slide the freshly rendered tab in from the side it's coming from (+1 = from the right). */
export function slideIn(view, from) {
  view.getAnimations().forEach((a) => a.cancel()); // drop the old page's slide-out
  view.style.transform = '';
  const anim = view.animate([
    { transform: `translate3d(${from * 28}%, 0, 0)`, opacity: 0.35 },
    { transform: 'translate3d(0, 0, 0)', opacity: 1 },
  ], { duration: 260, easing: EASE_OUT });
  anim.onfinish = anim.oncancel = () => { view.style.willChange = ''; };
}

/**
 * Start listening. `go(hash, from)` navigates; `from` is +1 when the new tab
 * comes in from the right (swiped left), -1 from the left.
 */
export function setupTabSwipes(view, go) {
  if (!('ontouchstart' in window)) return;
  let start = null;
  let frame = 0;

  const paint = () => {
    frame = 0;
    if (start) view.style.transform = `translate3d(${start.shown}px, 0, 0)`;
  };

  const springBack = (from) => {
    view.style.transform = '';
    const anim = view.animate([{ transform: `translate3d(${from}px, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }], { duration: 220, easing: EASE_OUT });
    anim.onfinish = anim.oncancel = () => { view.style.willChange = ''; };
  };

  // Listen on the whole document, so swiping on empty space below short
  // pages works too; only the content moves.
  document.addEventListener('touchstart', (e) => {
    start = null;
    if (e.touches.length !== 1) return;
    const idx = TABS.indexOf(location.hash);
    if (idx < 0 || document.querySelector('.sheet-backdrop, .qr-scan')) return;
    if (document.activeElement?.matches('input, textarea, select')) return; // typing: stay on this tab
    const t = e.touches[0];
    if (t.clientX < EDGE || t.clientX > window.innerWidth - EDGE) return;
    if (e.target.closest?.(NO_SWIPE) || e.target.closest?.('.tabbar') || scrollsSideways(e.target)) return;
    start = { x: t.clientX, y: t.clientY, idx, mode: null, dx: 0, shown: 0, samples: [] };
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!start) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (!start.mode) {
      if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
      start.mode = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'h' : 'v';
      if (start.mode === 'h') {
        view.getAnimations().forEach((a) => a.cancel());
        view.style.willChange = 'transform';
      }
    }
    if (start.mode !== 'h') return;
    const target = start.idx + (dx < 0 ? 1 : -1);
    const atEnd = target < 0 || target >= TABS.length;
    start.dx = dx;
    // Follow the finger; past the first / last tab, resist like a rubber band.
    start.shown = atEnd ? Math.sign(dx) * Math.min(60, Math.abs(dx) * 0.25) : dx;
    start.samples.push([e.timeStamp, t.clientX]);
    if (start.samples.length > 5) start.samples.shift();
    if (!frame) frame = requestAnimationFrame(paint);
  }, { passive: true });

  const end = () => {
    const s = start;
    start = null;
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    if (!s || s.mode !== 'h') return;
    // Flick speed over the last few moves (px per ms)
    const [t0, x0] = s.samples[0] || [0, 0];
    const [t1, x1] = s.samples[s.samples.length - 1] || [0, 0];
    const velocity = t1 > t0 ? (x1 - x0) / (t1 - t0) : 0;
    const target = s.idx + (s.dx < 0 ? 1 : -1);
    const flicked = Math.abs(velocity) > 0.35 && Math.sign(velocity) === Math.sign(s.dx);
    const far = Math.abs(s.dx) > window.innerWidth * 0.3;
    if (!(flicked || far) || target < 0 || target >= TABS.length) {
      springBack(s.shown);
      return;
    }
    // Carry on in the swipe's direction, then switch tabs.
    const dir = Math.sign(s.dx);
    const out = view.animate([
      { transform: `translate3d(${s.shown}px, 0, 0)`, opacity: 1 },
      { transform: `translate3d(${dir * window.innerWidth * 0.45}px, 0, 0)`, opacity: 0 },
    ], { duration: Math.max(90, 170 - Math.abs(velocity) * 40), easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
    view.style.transform = '';
    out.onfinish = () => go(TABS[target], -dir);
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', () => {
    const s = start;
    start = null;
    if (s?.mode === 'h') springBack(s.shown);
  }, { passive: true });
}
