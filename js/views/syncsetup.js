// Opened from a setup link / QR code made on another device:
// #/sync/<code> asks to connect this device to the same sync repository.

import { setTopbar, icons, emptyState, toast } from '../ui.js';
import { esc } from '../utils.js';
import * as sync from '../sync.js';

export async function render(root, code) {
  setTopbar({ title: 'Set up sync', back: true });
  // The code holds the token: take it out of the address bar and history.
  history.replaceState(null, '', `${location.pathname}#/settings`);
  const setup = sync.parseSetup(code);
  if (!setup) {
    root.innerHTML = emptyState({ icon: icons.refresh, title: 'That setup link is broken', text: 'Make a new one on a device that\'s already connected: Settings → Sync → Connect another device.', action: '<a class="btn btn-primary" href="#/settings/sync">Sync settings</a>' });
    return;
  }
  const current = sync.getConfig();
  root.innerHTML = `
    <section class="card sync-card">
      <h2 class="card-title">${icons.refresh} Connect this device?</h2>
      <p class="muted">This device will sync its library with <b>${esc(setup.repo)}</b>, like your other devices.
        If it already has titles, they're merged in — nothing is lost.</p>
      ${current && current.repo !== setup.repo ? `<p class="small warn">It's currently syncing with ${esc(current.repo)}; this switches it over.</p>` : ''}
      <div class="btn-row">
        <a class="btn" href="#/library">Not now</a>
        <button class="btn btn-primary" id="setup-go">${icons.refresh} Connect &amp; sync</button>
      </div>
    </section>`;
  root.querySelector('#setup-go').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Connecting…';
    try {
      const r = await sync.connect(setup.repo, setup.token);
      toast(r.pulled ? `Connected · ${r.pulled} change${r.pulled === 1 ? '' : 's'} from your other devices` : 'Connected');
      location.hash = '#/library';
    } catch (err) {
      sync.disconnect();
      toast(err.message);
      btn.disabled = false;
      btn.innerHTML = `${icons.refresh} Connect &amp; sync`;
    }
  };
}
