// Animation helpers: page transitions, shared poster morph, tab indicator,
// image fade-in, number count-up and haptics. Everything is skipped when the
// user prefers reduced motion.

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Short vibration on Android (ignored elsewhere). */
export function haptic(ms = 8) {
  try { if (navigator.vibrate && !reducedMotion()) navigator.vibrate(ms); } catch { /* ignore */ }
}

/** Replay a one-shot CSS animation class on an element. */
export function pop(el, cls = 'pop') {
  if (!el || reducedMotion()) return;
  el.classList.remove(cls);
  void el.offsetWidth; // restart the animation
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}

// ---------- Page transitions ----------

/**
 * Run a DOM update inside a View Transition when the browser supports it.
 * `direction` is 'forward', 'back' or 'tab' and selects the animation.
 */
export async function withTransition(update, direction = 'tab') {
  if (!document.startViewTransition || reducedMotion()) {
    await update();
    return;
  }
  document.documentElement.dataset.nav = direction;
  const vt = document.startViewTransition(update);
  // A transition the browser skips (e.g. the layout changed mid-animation) rejects
  // these. Handle them straight away, before awaiting anything, so it isn't
  // reported as an uncaught error.
  vt.ready.catch(() => {});
  vt.finished.catch(() => {}).finally(() => {
    document.querySelectorAll('[style*="view-transition-name"]').forEach((el) => { el.style.viewTransitionName = ''; });
  });
  try {
    await vt.updateCallbackDone;
  } catch { /* the update itself threw: let the caller's error handling run */ }
}

/**
 * Give the tapped poster a shared transition name so it morphs into the
 * detail page header. Call from a click handler before navigating.
 */
export function tagPoster(el) {
  if (!document.startViewTransition || !el) return;
  document.querySelectorAll('[style*="view-transition-name"]').forEach((x) => { x.style.viewTransitionName = ''; });
  // On a title page the header poster already owns the name: release it.
  document.querySelectorAll('.hero-poster').forEach((h) => { if (h !== el) h.style.viewTransitionName = 'none'; });
  el.style.viewTransitionName = 'poster';
}

// Tag posters automatically when a tile / row linking to a title is tapped.
document.addEventListener('click', (e) => {
  const link = e.target.closest('a.tile, a.fav-item, .diary-row, .result, .rec-open, .top-row, .cw-card');
  if (link) tagPoster(link.querySelector('.poster'));
}, true);

// ---------- Tab indicator ----------

let lastIndex = null;

/**
 * Slide the highlight behind the active tab. The edge in the direction of
 * travel leads and the other follows a moment later, so the pill stretches
 * and settles instead of jumping. Works for the bottom bar and the side rail.
 */
export function moveTabIndicator() {
  const bar = document.getElementById('tabbar');
  if (!bar) return;
  let ind = bar.querySelector('.tab-indicator');
  if (!ind) {
    ind = document.createElement('span');
    ind.className = 'tab-indicator';
    bar.prepend(ind);
  }
  const tabs = [...bar.querySelectorAll('a[data-tab]')];
  const active = bar.querySelector('a.active');
  if (!active) { ind.style.opacity = '0'; return; }
  const vertical = getComputedStyle(bar).flexDirection === 'column';
  const index = tabs.indexOf(active);
  const first = lastIndex === null || ind.style.opacity === '0';
  const forward = lastIndex !== null && index > lastIndex;
  lastIndex = index;

  const [start, end] = vertical ? ['top', 'bottom'] : ['left', 'right'];
  const pos = vertical ? active.offsetTop : active.offsetLeft;
  const size = vertical ? active.offsetHeight : active.offsetWidth;
  const total = vertical ? bar.clientHeight : bar.clientWidth;

  if (first || reducedMotion()) {
    ind.style.transition = 'none';
  } else {
    const lead = '0.32s cubic-bezier(0.3, 0.7, 0.2, 1)';
    const trail = '0.46s cubic-bezier(0.5, 0, 0.1, 1) 0.04s';
    ind.style.transition = `${start} ${forward ? trail : lead}, ${end} ${forward ? lead : trail}, transform 0.32s, opacity 0.2s`;
  }
  ind.style.opacity = '1';
  // The green search button covers it: smaller there, so it doesn't stick out
  // around the button while that shrinks when pressed
  ind.style.transform = active.classList.contains('tab-add') ? 'scale(0.7)' : '';
  ind.style[start] = `${pos}px`;
  ind.style[end] = `${total - pos - size}px`;
  if (vertical) { ind.style.left = ''; ind.style.right = ''; } else { ind.style.top = ''; ind.style.bottom = ''; }
  if (first) requestAnimationFrame(() => { ind.style.transition = ''; });
}
window.addEventListener('resize', moveTabIndicator);

// ---------- Images ----------

// Fade images in once loaded; hide broken ones so the placeholder shows.
document.addEventListener('load', (e) => {
  if (e.target.tagName === 'IMG') e.target.classList.add('loaded');
}, true);
document.addEventListener('error', (e) => {
  if (e.target.tagName === 'IMG') e.target.classList.add('broken');
}, true);

export function markLoadedImages(root) {
  root.querySelectorAll('img').forEach((img) => {
    if (img.complete && img.naturalWidth) img.classList.add('loaded');
  });
}

// ---------- Numbers ----------

/** Count numeric stat values up from zero. */
export function countUp(root, selector = '[data-count]') {
  const els = root.querySelectorAll(selector);
  if (reducedMotion()) return;
  els.forEach((el) => {
    const target = Number(el.textContent.trim());
    if (!Number.isFinite(target) || target <= 0 || el.children.length) return;
    const start = performance.now();
    const dur = Math.min(900, 400 + target * 8);
    const tick = (now) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - (1 - t) ** 3;
      el.textContent = String(Math.round(target * eased));
      if (t < 1) requestAnimationFrame(tick);
    };
    el.textContent = '0';
    requestAnimationFrame(tick);
  });
}
