// Phones: swipe left / right on a main page to move between the tabs in the
// dock (Library, Diary, Search, Watchlist, Settings). The page follows the
// finger a little while dragging, then slides over to the next tab.

export const TABS = ['#/library', '#/diary', '#/search', '#/watchlist', '#/settings'];

const EDGE = 24; // leave the screen edges to the system back gesture
const LOCK = 12; // px before deciding between a horizontal and vertical drag
const NO_SWIPE = 'input, textarea, select, [contenteditable="true"], .segmented, .rating-input, .rating, .graph-body, .heatmap, .qa-btns, [data-noswipe]';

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

/**
 * Start listening. `go(hash, direction)` navigates; direction is 'forward'
 * (to the next tab) or 'back' (to the previous one).
 */
export function setupTabSwipes(view, go) {
  if (!('ontouchstart' in window)) return;
  let start = null;

  const reset = () => {
    view.style.transition = 'transform 0.2s ease, opacity 0.2s ease';
    view.style.transform = '';
    view.style.opacity = '';
    setTimeout(() => { view.style.transition = ''; }, 220);
  };

  // Listen on the whole document, so swiping on empty space below short
  // pages works too; only the content moves while dragging.
  document.addEventListener('touchstart', (e) => {
    start = null;
    if (e.touches.length !== 1) return;
    const idx = TABS.indexOf(location.hash);
    if (idx < 0 || document.querySelector('.sheet-backdrop')) return;
    const t = e.touches[0];
    if (t.clientX < EDGE || t.clientX > window.innerWidth - EDGE) return;
    if (e.target.closest?.(NO_SWIPE) || e.target.closest?.('.tabbar') || scrollsSideways(e.target)) return;
    start = { x: t.clientX, y: t.clientY, at: Date.now(), idx, mode: null, dx: 0 };
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!start) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (!start.mode) {
      if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
      start.mode = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'h' : 'v';
    }
    if (start.mode !== 'h') return;
    const target = start.idx + (dx < 0 ? 1 : -1);
    // Resist at the ends (no tab before Library or after Settings).
    const damp = target < 0 || target >= TABS.length ? 0.12 : 0.35;
    start.dx = dx;
    view.style.transition = 'none';
    view.style.transform = `translateX(${dx * damp}px)`;
    view.style.opacity = String(1 - Math.min(Math.abs(dx) / window.innerWidth, 1) * 0.35);
  }, { passive: true });

  const end = () => {
    if (!start || start.mode !== 'h') { start = null; return; }
    const { dx, idx, at } = start;
    start = null;
    const fast = Date.now() - at < 350 && Math.abs(dx) > 40;
    const far = Math.abs(dx) > Math.min(110, window.innerWidth * 0.28);
    const target = idx + (dx < 0 ? 1 : -1);
    if ((fast || far) && target >= 0 && target < TABS.length) {
      view.style.transform = '';
      view.style.opacity = '';
      go(TABS[target], dx < 0 ? 'forward' : 'back');
    } else {
      reset();
    }
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', () => { if (start) reset(); start = null; }, { passive: true });
}
