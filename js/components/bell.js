// The bell on the Library page (and a dot on the Library tab) for new
// release notifications. It rings while there's something unread.

import { icons } from '../ui.js';
import { unreadCount } from '../notify.js';

export const bellHTML = () => `<a class="icon-btn bell-btn" id="bell-btn" href="#/notifications" aria-label="Notifications">${icons.bell}<span class="bell-badge" hidden></span></a>`;

/** Refresh the badge, the ringing and the tab dot. */
export function updateBell() {
  const n = unreadCount();
  const btn = document.getElementById('bell-btn');
  if (btn) {
    const badge = btn.querySelector('.bell-badge');
    badge.hidden = !n;
    badge.textContent = n > 9 ? '9+' : String(n);
    btn.classList.toggle('ringing', n > 0);
    btn.setAttribute('aria-label', n ? `Notifications, ${n} new` : 'Notifications');
  }
  document.querySelector('.tabbar a[data-tab="library"]')?.classList.toggle('has-dot', n > 0);
}

if (typeof window !== 'undefined') window.addEventListener('notifications-changed', updateBell);
