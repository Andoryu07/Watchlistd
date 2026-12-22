// Settings card: download the offline catalog and save library images.

import { icons, toast, confirmSheet } from '../ui.js';
import { esc } from '../utils.js';
import { hasTmdb } from '../api.js';
import * as db from '../db.js';
import * as catalog from '../catalog.js';

const IMAGE_CACHE = 'images-saved'; // kept by the service worker, never trimmed
const TIER_KEY = 'catalog-tier';

const fmt = (n) => Number(n || 0).toLocaleString();
// Rough size on disk: each catalog title takes about 0.6 KB with its index row.
const sizeOf = (titles) => `${Math.max(1, Math.round((titles * 0.6) / 1024))} MB`;

function savedTier() {
  try { return localStorage.getItem(TIER_KEY) || 'broad'; } catch { return 'broad'; }
}

export function offlineCardHTML() {
  return `
    <section class="card offline-card" id="offline-card" data-sec="offline">
      <h2 class="card-title">${icons.download} Offline mode</h2>
      <p class="muted small">
        Your library always works offline. Download the catalog too and you can search
        and open titles without a connection, with their TMDB and IMDb ratings. Anything you add offline gets its full details
        (cast, episodes, runtime) as soon as you're back online, and new releases are added
        every week while you're connected.
      </p>
      <div id="cat-status" class="cat-status"></div>
      <div class="segmented cat-tiers" id="cat-tier">
        ${Object.entries(catalog.TIERS).map(([k, t]) => `<button data-tier="${k}">${t.label}</button>`).join('')}
      </div>
      <p class="faint small" id="cat-tier-text"></p>
      <div class="cat-progress" id="cat-progress" hidden>
        <div class="progress"><i style="width:0%"></i></div>
        <p class="small mono-label" id="cat-progress-text"></p>
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" id="cat-download">${icons.download} Download</button>
        <button class="btn" id="cat-cancel" hidden>Stop</button>
        <button class="btn" id="cat-remove" hidden>${icons.trash} Remove</button>
      </div>
      <div class="cat-images">
        <h3 class="mono-label">Library images</h3>
        <p class="faint small" id="img-text">Posters and backdrops of your library are kept as you browse. Save them all now to see every one offline.</p>
        <button class="btn" id="img-save">${icons.download} Save library images</button>
      </div>
    </section>`;
}

export function bindOfflineCard(root) {
  const card = root.querySelector('#offline-card');
  if (!card) return;
  const $ = (s) => card.querySelector(s);
  let tier = savedTier();
  let estimates = null;
  let info = null;

  const renderTier = () => {
    card.querySelectorAll('#cat-tier button').forEach((b) => b.classList.toggle('active', b.dataset.tier === tier));
    const t = catalog.TIERS[tier];
    const est = estimates?.[tier];
    $('#cat-tier-text').innerHTML = `${esc(t.text)}${est ? ` About ${fmt(est.movies)} movies and ${fmt(est.shows)} shows (~${sizeOf(est.movies + est.shows)}).` : ''}`;
  };

  const renderStatus = () => {
    const el = $('#cat-status');
    const has = info && (info.movies || info.shows);
    if (!hasTmdb()) {
      el.innerHTML = '<p class="small warn">The catalog comes from TMDB, so it needs an API key (see below).</p>';
    } else if (has) {
      const when = info.refreshedAt || info.fetchedAt;
      el.innerHTML = `
        <div class="cat-stats">
          <div><b>${fmt(info.movies)}</b><span>movies</span></div>
          <div><b>${fmt(info.shows)}</b><span>shows</span></div>
          <div><b>${sizeOf(info.movies + info.shows)}</b><span>on device</span></div>
        </div>
        <p class="faint small">${info.complete ? `${esc(catalog.TIERS[info.tier]?.label || '')} catalog${when ? ` · updated ${new Date(when).toLocaleDateString()}` : ''}` : 'Download not finished — tap Download to continue.'}</p>
        ${info.imdbCount ? `<p class="faint small">IMDb ratings for ${fmt(info.imdbCount)} titles${info.imdbAt ? ` · updated ${new Date(info.imdbAt).toLocaleDateString()}` : ''}</p>` : ''}`;
    } else {
      el.innerHTML = '<p class="faint small">No catalog on this device yet.</p>';
    }
    $('#cat-download').innerHTML = `${icons.download} ${has ? (info.complete ? 'Update' : 'Continue') : 'Download'}`;
    $('#cat-remove').hidden = !has || catalog.isDownloading();
    $('#cat-download').disabled = !hasTmdb();
  };

  const loadStatus = async () => {
    info = await catalog.status();
    if (info?.tier && catalog.TIERS[info.tier]) tier = info.tier;
    renderTier();
    renderStatus();
  };

  // Live progress, also for a download started before this page was opened.
  const unsubscribe = catalog.onProgress((p) => {
    if (!card.isConnected) { unsubscribe(); return; }
    $('#cat-progress').hidden = !p.running;
    $('#cat-cancel').hidden = !p.running;
    $('#cat-download').hidden = p.running;
    if (p.running) {
      $('#cat-remove').hidden = true;
      const pct = p.total ? Math.min(100, (p.fetched / p.total) * 100) : 0;
      $('#cat-progress i').style.width = `${pct.toFixed(1)}%`;
      $('#cat-progress-text').textContent = `${p.phase || ''} · ${fmt(p.fetched)}${p.total ? ` of ~${fmt(p.total)}` : ''} titles`;
    } else if (p.done || p.cancelled || p.error) {
      loadStatus();
    }
  });
  window.addEventListener('hashchange', unsubscribe, { once: true });

  $('#cat-tier').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tier]');
    if (!b) return;
    tier = b.dataset.tier;
    try { localStorage.setItem(TIER_KEY, tier); } catch { /* ignore */ }
    renderTier();
  });

  $('#cat-download').onclick = () => {
    if (!navigator.onLine) { toast('Connect to the internet to download the catalog'); return; }
    catalog.download(tier).then(() => {
      toast('Offline catalog ready');
    }).catch((err) => toast(`Download failed: ${err.message}`));
  };
  $('#cat-cancel').onclick = () => catalog.cancelDownload();
  $('#cat-remove').onclick = async () => {
    const ok = await confirmSheet({
      title: 'Remove the offline catalog?',
      message: 'Your library isn\'t affected — only the downloaded search catalog is deleted. You can download it again any time.',
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    await catalog.clear();
    toast('Offline catalog removed');
    loadStatus();
  };

  $('#img-save').onclick = async (e) => {
    const btn = e.currentTarget;
    if (!navigator.onLine) { toast('Connect to the internet to save images'); return; }
    btn.disabled = true;
    try {
      const n = await saveLibraryImages((done, total) => {
        $('#img-text').textContent = `Saving images… ${done} of ${total}`;
      });
      $('#img-text').textContent = `${fmt(n)} images saved on this device.`;
      toast('Library images saved');
    } catch (err) {
      $('#img-text').textContent = `Couldn't save images: ${err.message}`;
    } finally {
      btn.disabled = false;
    }
  };

  loadStatus();
  // Size estimates need one request per type; only fetch them when online.
  if (hasTmdb() && navigator.onLine) {
    const cached = (() => { try { return JSON.parse(sessionStorage.getItem('catalog-estimates')); } catch { return null; } })();
    if (cached) { estimates = cached; renderTier(); } else {
      Promise.all(Object.keys(catalog.TIERS).map((k) => catalog.estimate(k).then((v) => [k, v])))
        .then((list) => {
          estimates = Object.fromEntries(list);
          try { sessionStorage.setItem('catalog-estimates', JSON.stringify(estimates)); } catch { /* ignore */ }
          if (card.isConnected) renderTier();
        })
        .catch(() => {});
    }
  }
}

/** Put every library poster and backdrop into the kept image cache. Resolves the count. */
export async function saveLibraryImages(onProgress = () => {}) {
  if (!('caches' in window)) throw new Error('this browser has no offline storage for images');
  const [movies, shows] = await Promise.all([db.getAll('movies'), db.getAll('shows')]);
  const urls = [...new Set([...movies, ...shows].flatMap((x) => [x.poster, x.backdrop]).filter((u) => u && /^https:/.test(u)))];
  const cache = await caches.open(IMAGE_CACHE);
  let done = 0;
  const queue = [...urls];
  const worker = async () => {
    while (queue.length) {
      const url = queue.shift();
      try {
        if (!(await caches.match(url))) {
          let res = await fetch(url, { mode: 'cors' }).catch(() => null);
          if (!res || !res.ok) res = await fetch(url, { mode: 'no-cors' });
          await cache.put(url, res);
        }
      } catch { /* skip images that fail */ }
      onProgress(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return urls.length;
}
