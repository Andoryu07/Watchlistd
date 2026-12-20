// In-app QR code scanner (for setting up sync from another device's code).
// Uses the browser's built-in BarcodeDetector where there is one (Chrome on
// Android), and the bundled jsQR decoder everywhere else.

import { icons } from '../ui.js';

export const canScan = () => Boolean(navigator.mediaDevices?.getUserMedia);

async function makeDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats?.();
      if (!formats || formats.includes('qr_code')) {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        return async (video) => (await det.detect(video))[0]?.rawValue || null;
      }
    } catch { /* fall back to jsQR */ }
  }
  await import('../vendor/jsqr.js');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return null;
    const scale = Math.min(1, 720 / Math.max(w, h)); // smaller frames decode faster
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return self.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
}

/**
 * Open a full-screen camera view and resolve with the text of the first QR
 * code that `accept(text)` approves, or null if closed. Other codes show a
 * hint and scanning continues.
 */
export function scanQr({ title = 'Scan QR code', hint = '', accept = () => true, rejectHint = 'That\'s not the right code.' } = {}) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'qr-scan';
    overlay.innerHTML = `
      <video playsinline muted></video>
      <div class="qr-scan-frame"><span></span></div>
      <div class="qr-scan-top">
        <b>${title}</b>
        <button class="icon-btn" type="button" aria-label="Close">${icons.x}</button>
      </div>
      <p class="qr-scan-hint">${hint}</p>`;
    document.body.appendChild(overlay);
    const video = overlay.querySelector('video');
    const hintEl = overlay.querySelector('.qr-scan-hint');
    let stream = null;
    let done = false;

    const finish = (value) => {
      if (done) return;
      done = true;
      stream?.getTracks().forEach((t) => t.stop());
      overlay.classList.add('closing');
      setTimeout(() => overlay.remove(), 180);
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape') finish(null); };
    document.addEventListener('keydown', onKey);
    overlay.querySelector('.qr-scan-top button').onclick = () => finish(null);

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      } catch (err) {
        hintEl.textContent = err.name === 'NotAllowedError'
          ? 'Camera access was blocked. Allow it in the browser or app settings, or paste the setup link instead.'
          : 'No camera available. Paste the setup link instead.';
        overlay.classList.add('failed');
        return;
      }
      if (done) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      const detect = await makeDetector();
      let lastBad = '';
      const tick = async () => {
        if (done) return;
        try {
          const text = await detect(video);
          if (text && accept(text)) {
            navigator.vibrate?.(40);
            finish(text);
            return;
          }
          if (text && text !== lastBad) {
            lastBad = text;
            hintEl.textContent = rejectHint;
          }
        } catch { /* keep trying */ }
        setTimeout(tick, 160);
      };
      tick();
    })();
  });
}
