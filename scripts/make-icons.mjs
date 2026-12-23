// Draws the Watchlistd icon (a lime cinema ticket: checkmark for watched,
// star for rated) and renders every size the web app and the Android app
// need. Run with: npm run icons
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const path = (p) => fileURLToPath(new URL(p, root));

const INK = '#141210';
const LIME = '#C6F432';
const CORAL = '#FF6A45';
const PAPER = '#F3EEE3';
const TILT = -16; // degrees, tilted up to the right

/** The ticket, drawn in a 1024 box around (512, 512). `bg` fills the notches. */
function ticket(bg) {
  const id = `t${bg.slice(1)}`;
  return `
  <defs><clipPath id="${id}"><rect x="198" y="318" width="628" height="388" rx="62"/></clipPath></defs>
  <g transform="rotate(${TILT} 512 512)">
    <rect x="262" y="384" width="600" height="360" rx="48" fill="${CORAL}" stroke="${INK}" stroke-width="28"/>
    <rect x="212" y="332" width="600" height="360" rx="48" fill="${LIME}" stroke="${INK}" stroke-width="28"/>
    <g clip-path="url(#${id})">
      <circle cx="632" cy="332" r="46" fill="${bg}" stroke="${INK}" stroke-width="28"/>
      <circle cx="632" cy="692" r="46" fill="${bg}" stroke="${INK}" stroke-width="28"/>
    </g>
    <line x1="632" y1="404" x2="632" y2="622" stroke="${INK}" stroke-width="14" stroke-linecap="round" stroke-dasharray="20 26"/>
    <path d="M318 516 L392 588 L522 438" fill="none" stroke="${INK}" stroke-width="58" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M722 452 L738 494 L783 496 L748 524 L760 568 L722 543 L684 568 L696 524 L661 496 L706 494 Z" fill="${INK}" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
  </g>`;
}

const dots = (color, opacity) => {
  let out = `<g fill="${color}" opacity="${opacity}">`;
  for (let y = 128; y < 1024; y += 128) for (let x = 128; x < 1024; x += 128) out += `<circle cx="${x}" cy="${y}" r="9"/>`;
  return `${out}</g>`;
};

const svg = (body, size = 1024) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${body}</svg>`;
const scaled = (s, body) => `<g transform="translate(512 512) scale(${s}) translate(-512 -512)">${body}</g>`;
const background = (bg) => `<rect width="1024" height="1024" fill="${bg}"/>${dots(bg === INK ? PAPER : INK, bg === INK ? 0.1 : 0.12)}`;

// Square icon with rounded corners (favicon, PWA, legacy Android launcher)
const icon = svg(`<rect width="1024" height="1024" rx="224" fill="${INK}"/>${dots(PAPER, 0.1)}${scaled(1.2, ticket(INK))}`);
// Full-bleed version that survives any mask shape (PWA maskable, adaptive icon)
const maskable = svg(`${background(INK)}${scaled(1.05, ticket(INK))}`);

const png = (input, size) => sharp(Buffer.from(input)).resize(size, size).png();

mkdirSync(path('icons'), { recursive: true });
writeFileSync(path('icons/icon.svg'), icon);
writeFileSync(path('icons/maskable.svg'), maskable);
await png(icon, 192).toFile(path('icons/icon-192.png'));
await png(icon, 512).toFile(path('icons/icon-512.png'));
await png(maskable, 180).toFile(path('icons/apple-touch-icon.png'));
await png(maskable, 512).toFile(path('icons/maskable-512.png'));

// Sources for @capacitor/assets (Android launcher icons + splash screens)
mkdirSync(path('assets'), { recursive: true });
await png(maskable, 1024).toFile(path('assets/icon-only.png'));
// Adaptive icon: launchers crop to a circle or squircle around the middle ~2/3,
// so the ticket (corners ~364 units from the centre) is scaled to stay inside it.
await png(svg(scaled(0.86, ticket(INK))), 1024).toFile(path('assets/icon-foreground.png'));
await png(svg(background(INK)), 1024).toFile(path('assets/icon-background.png'));
const splash = (bg) => svg(`<rect width="2732" height="2732" fill="${bg}"/><g transform="translate(1366 1366) scale(1.4) translate(-512 -512)">${ticket(bg)}</g>`, 2732);
await sharp(Buffer.from(splash(PAPER))).png().toFile(path('assets/splash.png'));
await sharp(Buffer.from(splash(INK))).png().toFile(path('assets/splash-dark.png'));

console.log('Icons written to icons/ and assets/.');

// Shortcut icons (long-press the installed web app's icon): lime circle + ink
// symbol, the same as the Android app's shortcuts (android/.../drawable/shortcut_*.xml).
const GLYPHS = {
  search: 'M4.5 11a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0M20 20l-4.2-4.2',
  diary: 'M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 9h18M8 2v4M16 2v4',
  watchlist: 'M6 3h12v18l-6-4-6 4z',
};
for (const [name, d] of Object.entries(GLYPHS)) {
  const glyph = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="24" fill="${LIME}"/>`
    + `<g transform="translate(11.4 11.4) scale(1.05)"><path d="${d}" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
  await png(glyph, 96).toFile(path(`icons/shortcut-${name}.png`));
}
console.log('Shortcut icons written to icons/.');

// Android notification icons. The status bar icon must be a white
// silhouette (Android tints it), so it's the ticket with the notches,
// checkmark and star cut out. The large icon is the full-colour logo shown
// inside the notification.
const silhouette = svg(`
  <defs><mask id="cut">
    <g transform="translate(512 512) scale(1.32) translate(-512 -512) rotate(${TILT} 512 512)">
      <rect x="212" y="332" width="600" height="360" rx="56" fill="#fff"/>
      <circle cx="632" cy="332" r="58" fill="#000"/>
      <circle cx="632" cy="692" r="58" fill="#000"/>
      <path d="M632 420 V604" stroke="#000" stroke-width="22" stroke-linecap="round" stroke-dasharray="34 30"/>
      <path d="M318 516 L392 588 L522 438" fill="none" stroke="#000" stroke-width="64" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M722 448 L740 494 L789 496 L751 526 L764 573 L722 546 L680 573 L693 526 L655 496 L704 494 Z" fill="#000" stroke="#000" stroke-width="8" stroke-linejoin="round"/>
    </g>
  </mask></defs>
  <rect width="1024" height="1024" fill="#fff" mask="url(#cut)"/>`);
for (const [dir, size] of [['mdpi', 24], ['hdpi', 36], ['xhdpi', 48], ['xxhdpi', 72], ['xxxhdpi', 96]]) {
  mkdirSync(path(`android/app/src/main/res/drawable-${dir}`), { recursive: true });
  await png(silhouette, size).toFile(path(`android/app/src/main/res/drawable-${dir}/ic_stat_notify.png`));
}
mkdirSync(path('android/app/src/main/res/drawable-nodpi'), { recursive: true });
await png(icon, 256).toFile(path('android/app/src/main/res/drawable-nodpi/notif_logo.png'));
console.log('Notification icons written to android/app/src/main/res/.');
