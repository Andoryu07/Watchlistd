// Notifications: what came out (the inbox), what's coming up for the titles
// you follow, and phone notification settings in the Android app.

import { setTopbar, icons, toast, confirmSheet } from '../ui.js';
import { esc, formatDate, todayISO, parseISODate } from '../utils.js';
import * as notify from '../notify.js';

const isNative = Boolean(window.Capacitor?.isNativePlatform?.());

function ago(iso) {
  const d = new Date(iso);
  const days = Math.floor((parseISODate(todayISO()) - parseISODate(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10))) / 864e5);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return formatDate(iso.slice(0, 10));
}

function whenLabel(date) {
  const days = Math.round((parseISODate(date) - parseISODate(todayISO())) / 864e5);
  if (days === 0) return { big: 'Today', small: '' };
  if (days === 1) return { big: 'Tmrw', small: '' };
  const d = parseISODate(date);
  return { big: String(d.getDate()), small: d.toLocaleDateString(undefined, { month: 'short' }) };
}

const thumb = (x) => `<span class="notif-poster">${x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy">` : icons[x.type === 'movie' ? 'film' : 'tv']}</span>`;

export async function render(root) {
  setTopbar({ title: 'Notifications', back: true, actions: `<button class="icon-btn" id="n-read" aria-label="Mark all as read">${icons.check}</button>` });

  const draw = async () => {
    const box = notify.inbox();
    const { events, waiting } = await notify.upcoming();
    const perm = await notify.permission();
    const following = new Set([...events, ...waiting].map((x) => x.itemId)).size;
    if (!root.isConnected) return;

    root.innerHTML = `<div class="notif-page">
      <section class="notif-section">
        <div class="section-head"><h2 class="section-title">New</h2>${box.length ? '<button class="btn btn-ghost btn-sm" id="n-clear">Clear</button>' : ''}</div>
        ${box.length ? `<ul class="notif-list">${box.map((x) => `
          <li><a class="notif ${x.read ? '' : 'unread'}" href="${esc(x.href)}" data-key="${esc(x.key)}">
            ${thumb(x)}
            <span class="notif-body"><b>${esc(x.title)}</b><span>${esc(x.text)}</span><small class="faint">${esc(ago(x.at))}</small></span>
            ${x.read ? '' : '<span class="notif-dot" aria-label="New"></span>'}
          </a></li>`).join('')}</ul>`
          : `<div class="notif-empty">${icons.bell}<p><b>Nothing new yet.</b> When a movie you follow comes out or a new episode airs, it shows up here${isNative ? ' and as a phone notification' : ''}. So do showtimes of movies on your <a class="link" href="#/planner">planner</a>.</p></div>`}
      </section>

      <section class="notif-section">
        <div class="section-head"><h2 class="section-title">Coming up</h2><span class="faint small">${following} followed</span></div>
        ${events.length || waiting.length ? `<ul class="notif-list">${events.slice(0, 60).map((x) => {
          const w = whenLabel(x.date);
          return `
          <li><a class="notif upcoming" href="${esc(x.href)}">
            <span class="notif-date"><b>${esc(w.big)}</b>${w.small ? `<small>${esc(w.small)}</small>` : ''}</span>
            ${thumb(x)}
            <span class="notif-body"><b>${esc(x.title)}</b><span>${esc(x.text.replace(/^Out today$/, 'Release day').replace(/ is out: /, ': '))}</span><small class="faint">${esc(formatDate(x.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</small></span>
          </a></li>`;
        }).join('')}${waiting.map((x) => `
          <li><a class="notif upcoming waiting" href="${esc(x.href)}">
            <span class="notif-date"><b>?</b></span>
            ${thumb(x)}
            <span class="notif-body"><b>${esc(x.title)}</b><span class="faint">${esc(x.text)}</span></span>
          </a></li>`).join('')}</ul>`
          : `<div class="notif-empty">${icons.calendar}<p><b>You're not following anything yet.</b> Open an upcoming movie or a show that's still running and tap <b>Notify me</b>, or hold its poster.</p></div>`}
      </section>

      <section class="card notif-settings">
        <h2 class="card-title">${icons.bell} Phone notifications</h2>
        ${isNative ? `
          ${perm === 'granted'
            ? '<p class="small">On. They arrive even when the app is closed.</p>'
            : `<p class="small warn">Off: Watchlistd isn't allowed to show notifications, so new releases only appear here.</p>
               <button class="btn btn-primary btn-sm" id="n-perm">${icons.bell} Turn on</button>`}
          <div class="field notif-time"><label for="n-time">Time of day</label><input type="time" id="n-time" value="${esc(notify.notifyTime())}"></div>
          <p class="faint small">Dates come from TMDB and are checked about once a day while you use the app. Episodes are announced for the day they air in their home country.</p>
          <button class="btn btn-sm" id="n-test">${icons.bell} Send a test notification</button>
          <p class="faint small">It arrives about 5 seconds after you tap, so you can close the app first.</p>`
        : `<p class="small">On the website, new releases appear here (and as the bell's badge) when you open Watchlistd. The Android app also sends them as phone notifications, even when it's closed.</p>
           <button class="btn btn-sm" id="n-test">${icons.bell} Test the bell</button>`}
      </section></div>`;

    root.querySelectorAll('.notif[data-key]').forEach((a) => a.addEventListener('click', () => notify.markRead(a.dataset.key)));
    root.querySelector('#n-clear')?.addEventListener('click', async () => {
      if (!(await confirmSheet({ title: 'Clear notifications?', message: 'This empties the list here. What you follow stays as it is.', confirmLabel: 'Clear', danger: false }))) return;
      notify.clearInbox();
      draw();
    });
    root.querySelector('#n-test')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await notify.sendTest();
        toast(r === 'sent' ? 'Test notification on its way: arriving in about 5 seconds'
          : r === 'denied' ? 'Notifications are off for Watchlistd: allow them in Android settings → Apps → Watchlistd'
            : 'Added a test notification above');
      } catch (err) {
        toast(`Couldn't send it: ${err.message}`);
      }
      draw();
    });
    root.querySelector('#n-perm')?.addEventListener('click', async () => {
      const state = await notify.ensurePermission();
      if (state === 'granted') { toast('Phone notifications on'); await notify.check({ refresh: false }); } else toast('Allow notifications for Watchlistd in Android settings → Apps');
      draw();
    });
    root.querySelector('#n-time')?.addEventListener('change', (e) => { if (e.target.value) { notify.setNotifyTime(e.target.value); toast(`Notifications at ${e.target.value}`); } });
  };

  document.getElementById('n-read').onclick = () => { notify.markRead(); toast('All marked as read'); draw(); };
  await draw();
  notify.check().then((added) => { if (added && root.isConnected) draw(); });
  const onChange = () => { if (root.isConnected && !root.contains(document.activeElement)) draw(); };
  window.addEventListener('notifications-changed', onChange);
  // Opening the page counts as seeing them: the badge clears when you leave.
  return () => {
    window.removeEventListener('notifications-changed', onChange);
    notify.markRead();
  };
}
