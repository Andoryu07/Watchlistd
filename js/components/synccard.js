// Settings card: sync between devices through a private GitHub repository.

import { icons, toast, confirmSheet } from '../ui.js';
import { esc } from '../utils.js';
import * as sync from '../sync.js';

function ago(iso) {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 24 ? `${h} h ago` : new Date(iso).toLocaleDateString();
}

export function syncCardHTML() {
  return `<section class="card sync-card" id="sync-card"></section>`;
}

export function bindSyncCard(root) {
  const card = root.querySelector('#sync-card');
  if (!card) return;

  const draw = () => {
    if (!card.isConnected) return;
    const conf = sync.getConfig();
    const st = sync.getState();
    if (conf) {
      card.innerHTML = `
        <h2 class="card-title">${icons.refresh} Sync between devices</h2>
        <div class="sync-status ${st.lastError ? 'error' : 'ok'}">
          <span class="sync-dot"></span>
          <div>
            <b>${st.busy ? 'Syncing…' : st.lastError ? 'Sync problem' : 'Synced'}</b>
            <span class="faint small">${esc(conf.repo)} · last synced ${ago(st.lastSync)}</span>
            ${st.lastError ? `<span class="small warn">${esc(st.lastError)}</span>` : ''}
          </div>
        </div>
        <p class="faint small">Changes sync on their own: when the app opens, when you come back to it and shortly after you change something. Your library also stays on this device, so it works offline.</p>
        <div class="btn-row">
          <button class="btn btn-primary" id="sync-now">${icons.refresh} Sync now</button>
          <button class="btn" id="sync-off">Disconnect</button>
        </div>`;
      card.querySelector('#sync-now').onclick = async (e) => {
        e.currentTarget.disabled = true;
        try {
          const r = await sync.syncNow();
          toast(r.pulled ? `Synced · ${r.pulled} change${r.pulled === 1 ? '' : 's'} from other devices` : 'Everything is in sync');
        } catch (err) {
          toast(`Sync failed: ${err.message}`);
        }
        draw();
      };
      card.querySelector('#sync-off').onclick = async () => {
        const ok = await confirmSheet({
          title: 'Disconnect sync?',
          message: 'This device stops syncing. Your library stays here and in the repository; you can connect again any time.',
          confirmLabel: 'Disconnect',
          danger: false,
        });
        if (!ok) return;
        sync.disconnect();
        toast('Sync turned off on this device');
        draw();
      };
      return;
    }

    card.innerHTML = `
      <h2 class="card-title">${icons.refresh} Sync between devices</h2>
      <p class="muted small">
        Keep your phone, the Android app and your PC in step. Your library is stored in a
        <b>private GitHub repository of yours</b> — no account anywhere else, and only you can read it.
      </p>
      <ol class="sync-steps small">
        <li><a class="link" href="https://github.com/new?name=watchlistd-sync&visibility=private" target="_blank" rel="noopener">Create a private repository</a>, e.g. <code>watchlistd-sync</code> (leave it empty).</li>
        <li><a class="link" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Create a fine-grained token</a>:
          <i>Repository access → Only select repositories</i> → pick it, then
          <i>Permissions → Repository → Contents → Read and write</i>.</li>
        <li>Paste both below. Do the same on each device (the same token works everywhere).</li>
      </ol>
      <div class="field"><label for="sync-repo">Repository</label>
        <input id="sync-repo" type="text" autocomplete="off" spellcheck="false" placeholder="your-name/watchlistd-sync"></div>
      <div class="field"><label for="sync-token">Token</label>
        <input id="sync-token" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…"></div>
      <button class="btn btn-primary btn-block" id="sync-connect">${icons.refresh} Connect &amp; sync</button>
      <p class="faint small sync-note">The token is stored only on this device. If both devices already have a library, they're merged: nothing is lost, and the same title saved on both becomes one.</p>`;
    card.querySelector('#sync-connect').onclick = async (e) => {
      const btn = e.currentTarget;
      const repo = card.querySelector('#sync-repo').value;
      const token = card.querySelector('#sync-token').value;
      if (!repo.trim() || !token.trim()) { toast('Fill in the repository and the token'); return; }
      btn.disabled = true;
      btn.textContent = 'Connecting…';
      try {
        const r = await sync.connect(repo, token);
        toast(r.pulled ? `Connected · ${r.pulled} change${r.pulled === 1 ? '' : 's'} from your other devices` : 'Connected · library uploaded');
        if (!r.private) toast('Heads up: that repository is public, so anyone can read your library. Make it private on GitHub.');
      } catch (err) {
        sync.disconnect();
        toast(err.message);
        btn.disabled = false;
        btn.innerHTML = `${icons.refresh} Connect &amp; sync`;
        return;
      }
      draw();
    };
  };

  window.addEventListener('sync-state', draw);
  window.addEventListener('hashchange', () => window.removeEventListener('sync-state', draw), { once: true });
  draw();
}
