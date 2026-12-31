// UI primitives shared across views: top bar, toast, bottom sheets, icons.

export const icons = {
  heart: '<svg viewBox="0 0 24 24"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  bellOff: '<svg viewBox="0 0 24 24"><path d="M8.7 3A6 6 0 0 1 18 8c0 2.7.4 4.6 1 6M17 17H3s3-2 3-9c0-.8.1-1.5.4-2.2"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="M2 2l20 20"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/></svg>',
  calendar: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/></svg>',
  film: '<svg viewBox="0 0 24 24"><rect x="2" y="3" width="20" height="18" rx="2"/><path d="M7 3v18M17 3v18M2 8h5M2 16h5M17 8h5M17 16h5M2 12h20"/></svg>',
  tv: '<svg viewBox="0 0 24 24"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M17 2l-5 5-5-5"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg>',
  repeat: '<svg viewBox="0 0 24 24"><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  text: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  trophy: '<svg viewBox="0 0 24 24"><path d="M8 3.5h8v5a4 4 0 0 1-8 0zM8 5.5H4.5a3.5 3.5 0 0 0 3.7 4.2M16 5.5h3.5a3.5 3.5 0 0 1-3.7 4.2M12 12.5v4M8.5 20.5h7M9.5 16.5h5v4h-5z"/></svg>',
  chart: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/></svg>',
  ticket: '<svg viewBox="0 0 24 24"><path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4z"/><path d="M14.5 6v2.5M14.5 11v2M14.5 15.5V18"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21.5s7-6.2 7-11.7a7 7 0 0 0-14 0c0 5.500 7 11.700 7 11.700z"/><circle cx="12" cy="9.800" r="2.500"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/></svg>',
};

/** Configure the sticky top bar for the current view. */
export function setTopbar({ title = 'Watchlistd', back = false, actions = '', overlay = false } = {}) {
  document.body.classList.toggle('overlay-top', overlay);
  document.getElementById('topbar-title').textContent = title;
  document.getElementById('back-btn').hidden = !back;
  document.getElementById('topbar-actions').innerHTML = actions;
  document.title = title === 'Watchlistd' ? title : `${title} · Watchlistd`;
}

let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/**
 * Open a bottom sheet. `render(sheetEl, close)` fills it.
 * Returns a promise resolved with whatever is passed to close().
 * Sheets animate in/out and can be swiped down to dismiss.
 */
export function openSheet(render) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop';
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    backdrop.appendChild(sheet);

    let closed = false;
    const close = (value) => {
      if (closed) return;
      closed = true;
      window.removeEventListener('hashchange', onNav);
      document.removeEventListener('keydown', onKey);
      const instant = matchMedia('(prefers-reduced-motion: reduce)').matches;
      backdrop.classList.add('closing');
      sheet.style.transform = '';
      setTimeout(() => {
        backdrop.remove();
        if (!document.querySelector('.sheet-backdrop')) document.body.style.overflow = '';
      }, instant ? 0 : 230);
      resolve(value);
    };
    const onNav = () => close(undefined);
    const onKey = (e) => { if (e.key === 'Escape') close(undefined); };

    const openedAt = Date.now();
    // Ignore taps on the backdrop right after opening (e.g. the end of a long-press).
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop && Date.now() - openedAt > 450) close(undefined); });
    window.addEventListener('hashchange', onNav);
    document.addEventListener('keydown', onKey);

    // Swipe down to dismiss (when the sheet is scrolled to the top).
    let startY = null;
    let dy = 0;
    let startT = 0;
    sheet.addEventListener('touchstart', (e) => {
      if (e.target.closest('input, textarea, select, .rating-input') || sheet.scrollTop > 0) return;
      startY = e.touches[0].clientY;
      startT = Date.now();
      dy = 0;
    }, { passive: true });
    sheet.addEventListener('touchmove', (e) => {
      if (startY === null) return;
      dy = e.touches[0].clientY - startY;
      if (dy <= 0) { sheet.style.transform = ''; return; }
      e.preventDefault();
      sheet.classList.add('dragging');
      sheet.style.transform = `translateY(${dy}px)`;
      backdrop.style.setProperty('--drag', String(Math.max(0, 1 - dy / 400)));
    }, { passive: false });
    sheet.addEventListener('touchend', () => {
      if (startY === null) return;
      const velocity = dy / Math.max(1, Date.now() - startT);
      sheet.classList.remove('dragging');
      backdrop.style.removeProperty('--drag');
      startY = null;
      if (dy > 120 || (dy > 40 && velocity > 0.6)) {
        sheet.style.transform = `translateY(${dy}px)`;
        close(undefined);
      } else {
        sheet.style.transform = '';
      }
    });

    document.body.appendChild(backdrop);
    document.body.style.overflow = 'hidden';
    sheet.innerHTML = '<div class="sheet-handle"></div>';
    render(sheet, close);
  });
}

/**
 * Put new HTML into `el` without flicker: rows (`data-key`) that were there
 * before keep their loaded picture and don't animate in again, and nothing at
 * all happens when the HTML is the same as last time.
 */
export function repaint(el, html) {
  if (el._html === html && el.firstChild) return;
  const next = document.createElement('div');
  next.innerHTML = html;
  const before = new Map([...el.querySelectorAll('[data-key]')].map((row) => [row.dataset.key, row]));
  next.querySelectorAll('[data-key]').forEach((row) => {
    const was = before.get(row.dataset.key);
    if (!was) return;
    row.classList.add('still');
    const [old, img] = [was.querySelector('img'), row.querySelector('img')];
    if (old && img && old.getAttribute('src') === img.getAttribute('src')) img.replaceWith(old);
  });
  el.replaceChildren(...next.childNodes);
  el._html = html;
}

/** Simple confirmation sheet. Resolves true when confirmed. */
export function confirmSheet({ title, message = '', confirmLabel = 'Delete', danger = true }) {
  return openSheet((sheet, close) => {
    sheet.insertAdjacentHTML('beforeend', `
      <h2></h2>
      <p class="sheet-sub"></p>
      <div class="btn-row">
        <button class="btn" data-act="cancel">Cancel</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok"></button>
      </div>`);
    sheet.querySelector('h2').textContent = title;
    sheet.querySelector('.sheet-sub').textContent = message;
    sheet.querySelector('[data-act="ok"]').textContent = confirmLabel;
    sheet.querySelector('[data-act="cancel"]').onclick = () => close(false);
    sheet.querySelector('[data-act="ok"]').onclick = () => close(true);
  }).then(Boolean);
}

export function emptyState({ icon = icons.film, title, text = '', action = '' }) {
  return `<div class="empty">${icon}<h2>${title}</h2>${text ? `<p>${text}</p>` : ''}${action}</div>`;
}

/**
 * Show a dismissible banner under the top bar.
 * actions: [{ label, primary, run }] — `run` may return a promise; the banner
 * closes after it unless it returns false.
 */
export function showBanner({ icon = '', title, text = '', actions = [] }) {
  const slot = document.getElementById('banner-slot');
  slot.innerHTML = `
    <div class="banner" role="status">
      <div class="banner-icon">${icon}</div>
      <div class="banner-body"><strong></strong><p></p></div>
      <div class="banner-actions">${actions.map((a, i) => `<button class="btn btn-sm ${a.primary ? 'btn-primary' : 'btn-ghost'}" data-i="${i}"></button>`).join('')}</div>
    </div>`;
  slot.querySelector('strong').textContent = title;
  slot.querySelector('p').textContent = text;
  slot.querySelectorAll('[data-i]').forEach((b) => {
    const action = actions[Number(b.dataset.i)];
    b.textContent = action.label;
    b.onclick = async () => {
      const keep = await action.run?.();
      if (keep !== false) hideBanner();
    };
  });
}

export function hideBanner() {
  const banner = document.querySelector('#banner-slot .banner');
  if (!banner) return;
  banner.classList.add('leaving');
  setTimeout(() => { document.getElementById('banner-slot').innerHTML = ''; }, 250);
}

/**
 * Render a long list in batches: the first batch right away, the next ones
 * as the user scrolls near the end (keeps big libraries / diaries snappy).
 * weight(item) lets one item count as several (e.g. a month of diary rows).
 */
export function renderInChunks(container, items, toHTML, { size = 120, weight = () => 1 } = {}) {
  container._chunker?.disconnect();
  let i = 0;
  const sentinel = document.createElement('div');
  sentinel.className = 'chunk-sentinel';
  container.appendChild(sentinel);
  const obs = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) step();
  }, { rootMargin: '1500px 0px' });
  function step() {
    let w = 0;
    let html = '';
    while (i < items.length && w < size) {
      html += toHTML(items[i], i);
      w += weight(items[i]);
      i++;
    }
    sentinel.insertAdjacentHTML('beforebegin', html);
    if (i >= items.length) {
      obs.disconnect();
      sentinel.remove();
    }
  }
  container._chunker = obs;
  step();
  if (i < items.length) obs.observe(sentinel);
}
