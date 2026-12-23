// Settings card: sync between devices through a private GitHub repository.

import { icons, toast, confirmSheet, openSheet } from '../ui.js';
import { esc } from '../utils.js';
import * as sync from '../sync.js';
import { canScan, scanQr } from './qrscan.js';

function ago(iso) {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 24 ? `${h} h ago` : new Date(iso).toLocaleDateString();
}

export function syncCardHTML() {
  return `<section class="card sync-card" id="sync-card" data-sec="sync"></section>`;
}

/** Sheet with a QR code / link that sets up sync on another device. */
async function openPairing() {
  const link = sync.setupLink();
  if (!link) return;
  let svg = '';
  try {
    const { default: qrcode } = await import('../vendor/qrcode.js');
    const qr = qrcode(0, 'L');
    qr.addData(link);
    qr.make();
    svg = qr.createSvgTag({ cellSize: 4, margin: 3, scalable: true });
  } catch (err) {
    console.warn('QR code failed', err);
  }
  openSheet((sheet) => {
    sheet.insertAdjacentHTML('beforeend', `
      <h2>Connect another device</h2>
      <p class="sheet-sub">Scan this with the other device's camera to set up sync in its browser, or copy the link and paste it into the token field there (in the Android app too).</p>
      ${svg ? `<div class="pair-qr">${svg}</div>` : ''}
      <div class="btn-row">
        <button class="btn btn-primary" id="pair-copy">${icons.upload} Copy setup link</button>
        <button class="btn" id="pair-share">Share…</button>
      </div>
      <p class="small warn pair-warn">The code holds your sync token: anyone who scans it can read and change your synced library. Don't share screenshots of it.</p>`);
    sheet.querySelector('#pair-copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(link);
        toast('Setup link copied');
      } catch {
        prompt('Copy this setup link:', link);
      }
    };
    const share = sheet.querySelector('#pair-share');
    if (!navigator.share) share.hidden = true;
    share.onclick = () => navigator.share({ title: 'Watchlistd sync setup', text: link }).catch(() => {});
  });
}

// ---------- Token expiry ----------

const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function expiryHTML(conf) {
  const exp = conf.expiry;
  const days = sync.daysLeft(conf);
  const fromGithub = exp?.source === 'github';
  const isNative = Boolean(window.Capacitor?.isNativePlatform?.());
  let line;
  if (exp && exp.at === null) line = 'The token never expires.';
  else if (days !== null && days < 0) line = `<b>The token expired on ${fmtDate(exp.at)}.</b> Sync has stopped: replace it with a new one.`;
  else if (days !== null) {
    const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
    line = `${days <= 7 ? '<b>' : ''}The token expires on ${fmtDate(exp.at)} (${when}).${days <= 7 ? '</b> Create a new one and replace it below.' : ''}`;
  } else {
    line = 'When the token expires isn\'t known yet.';
  }
  // Where the date comes from, and (until GitHub's own date is known) a field to set it.
  let source = '';
  if (fromGithub) source = `Read from GitHub${isNative ? '' : ' by your Android app'}.`;
  else if (isNative) source = 'Watchlistd reads it from GitHub the next time it syncs.';
  else if (exp?.source === 'manual' && exp.at) source = 'Set by hand: the Android app replaces it with GitHub\'s own date when it syncs. Change it here:';
  else source = 'Browsers can\'t read it from GitHub, but the Android app does when it syncs (with this same token) and shares it here. Until then you can set it yourself:';
  const today = new Date().toISOString().slice(0, 10);
  const manualValue = exp?.source === 'manual' && exp.at ? exp.at.slice(0, 10) : '';
  const field = fromGithub || exp?.at === null ? '' : `
      <div class="sync-exp-row">
        <input type="date" id="sync-exp-date" class="sync-exp-date" min="${today}" value="${manualValue}" aria-label="Token expiry date">
        ${manualValue ? '<button class="btn btn-ghost btn-sm" type="button" id="sync-exp-clear">Clear</button>' : ''}
      </div>`;
  line += ` <span class="faint">${source}</span>${field}`;
  const warn = days !== null && days <= 7;
  return `
    <div class="sync-expiry ${warn ? 'warn-box' : ''}">
      <p class="small">${line}</p>
      <div class="sync-replace" id="sync-replace" hidden>
        <div class="token-row">
          <input id="sync-new-token" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="New token (github_pat_…)">
          <button class="btn btn-sm btn-primary" type="button" id="sync-new-go">Replace</button>
        </div>
        <span class="faint small">Make one with the same settings as before (<a class="link" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">new fine-grained token</a>, this repository, Contents: read and write). Then on your other devices use <b>Connect another device</b> again.</span>
      </div>
      <button class="btn btn-ghost btn-sm" type="button" id="sync-replace-open">${icons.refresh} Replace token</button>
    </div>`;
}

function bindExpiry(card, redraw) {
  const date = card.querySelector('#sync-exp-date');
  if (date) {
    date.onchange = () => {
      if (!date.value) return;
      if (date.value < new Date().toISOString().slice(0, 10)) {
        toast('That date has already passed. Pick the day the token expires.');
        return;
      }
      sync.setManualExpiry(date.value);
      toast('Expiry date saved');
      redraw();
    };
  }
  const clear = card.querySelector('#sync-exp-clear');
  if (clear) clear.onclick = () => { sync.setManualExpiry(''); toast('Expiry date cleared'); redraw(); };
  const open = card.querySelector('#sync-replace-open');
  const box = card.querySelector('#sync-replace');
  open.onclick = () => { box.hidden = false; open.hidden = true; card.querySelector('#sync-new-token').focus(); };
  card.querySelector('#sync-new-go').onclick = async (e) => {
    const btn = e.currentTarget;
    const value = card.querySelector('#sync-new-token').value;
    const setup = sync.parseSetup(value);
    btn.disabled = true;
    try {
      await sync.replaceToken(setup ? setup.token : value);
      toast('Token replaced · syncing again');
      redraw();
    } catch (err) {
      toast(err.message);
      btn.disabled = false;
    }
  };
}

// What's typed in the setup form survives redraws (e.g. after a failed attempt).
const draft = { repo: '', token: '' };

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
        ${expiryHTML(conf)}
        <p class="faint small">Changes sync on their own: when the app opens, when you come back to it and shortly after you change something. Your library also stays on this device, so it works offline.</p>
        <div class="btn-row">
          <button class="btn btn-primary" id="sync-now">${icons.refresh} Sync now</button>
          <button class="btn" id="sync-pair">${icons.plus} Connect another device</button>
        </div>
        <button class="btn btn-ghost btn-sm sync-off" id="sync-off">Disconnect this device</button>`;
      card.querySelector('#sync-pair').onclick = () => openPairing();
      bindExpiry(card, draw);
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
      <div class="sync-tip">
        <p class="small"><b>Already connected on another device?</b> There, open Settings → Sync → <b>Connect another device</b>, then ${canScan() ? 'scan its QR code here' : 'paste its setup link into the token field below'}.</p>
        ${canScan() ? `<button class="btn btn-primary btn-block" type="button" id="sync-scan">${icons.search} Scan QR code</button>` : ''}
      </div>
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
      <p class="mono-label sync-or">First device? Set it up with a token</p>
      <div class="field"><label for="sync-repo">Repository</label>
        <input id="sync-repo" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="your-name/watchlistd-sync"></div>
      <div class="field"><label for="sync-token">Token or setup link</label>
        <div class="token-row">
          <input id="sync-token" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="github_pat_…">
          <button class="btn btn-sm" type="button" id="sync-show">Show</button>
        </div>
        <span class="faint small" id="sync-token-info"></span></div>
      <button class="btn btn-primary btn-block" id="sync-connect">${icons.refresh} Connect &amp; sync</button>
      <p class="faint small sync-note">The token is stored only on this device. If both devices already have a library, they're merged: nothing is lost, and the same title saved on both becomes one.</p>`;
    const tokenInput = card.querySelector('#sync-token');
    const repoInput = card.querySelector('#sync-repo');
    repoInput.value = draft.repo;
    tokenInput.value = draft.token;
    repoInput.addEventListener('input', () => { draft.repo = repoInput.value; });
    card.querySelector('#sync-show').onclick = (ev) => {
      const show = tokenInput.type === 'password';
      tokenInput.type = show ? 'text' : 'password';
      ev.currentTarget.textContent = show ? 'Hide' : 'Show';
    };
    // Live check of what was pasted: a setup link fills in both fields.
    const info = card.querySelector('#sync-token-info');
    tokenInput.addEventListener('input', () => {
      draft.token = tokenInput.value;
      const setup = sync.parseSetup(tokenInput.value) || sync.parseSetup(repoInput.value);
      if (setup) {
        repoInput.value = draft.repo = setup.repo;
        tokenInput.value = draft.token = setup.token;
        info.textContent = `Setup link recognised: ${setup.repo}.`;
        return;
      }
      const t = sync.cleanToken(tokenInput.value);
      info.textContent = t ? (sync.tokenProblem(t) || `Looks like a whole token (${t.length} characters).`) : '';
    });
    const scanBtn = card.querySelector('#sync-scan');
    if (scanBtn) {
      scanBtn.onclick = async () => {
        const text = await scanQr({
          title: 'Scan the sync QR code',
          hint: 'Point the camera at the code from Settings → Sync → Connect another device.',
          accept: (t) => Boolean(sync.parseSetup(t)),
          rejectHint: 'That QR code isn\'t a Watchlistd sync code.',
        });
        const setup = text && sync.parseSetup(text);
        if (!setup) return;
        repoInput.value = draft.repo = setup.repo;
        tokenInput.value = draft.token = setup.token;
        card.querySelector('#sync-connect').click();
      };
    }
    card.querySelector('#sync-connect').onclick = async (e) => {
      const btn = e.currentTarget;
      const setup = sync.parseSetup(tokenInput.value) || sync.parseSetup(repoInput.value);
      const repo = setup ? setup.repo : repoInput.value;
      const token = setup ? setup.token : tokenInput.value;
      if (!repo.trim() || !token.trim()) { toast('Fill in the repository and the token'); return; }
      btn.disabled = true;
      btn.textContent = 'Connecting…';
      try {
        const r = await sync.connect(repo, token);
        toast(r.pulled ? `Connected · ${r.pulled} change${r.pulled === 1 ? '' : 's'} from your other devices` : 'Connected · library uploaded');
        if (!r.private) toast('Heads up: that repository is public, so anyone can read your library. Make it private on GitHub.');
      } catch (err) {
        draft.repo = repoInput.value;
        draft.token = tokenInput.value;
        if (sync.getConfig()) sync.disconnect(); // it failed after saving: undo
        toast(err.message);
        btn.disabled = false;
        btn.innerHTML = `${icons.refresh} Connect &amp; sync`;
        return;
      }
      draft.repo = '';
      draft.token = '';
      draw();
    };
  };

  window.addEventListener('sync-state', draw);
  window.addEventListener('hashchange', () => window.removeEventListener('sync-state', draw), { once: true });
  draw();
}
