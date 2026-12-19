// Renders icons/icon.svg into the sources @capacitor/assets turns into the
// Android launcher icons and splash screens. Run with: npm run icons
import sharp from 'sharp';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const path = (p) => fileURLToPath(new URL(p, root));
const svg = readFileSync(path('icons/icon.svg'), 'utf-8');
const inner = svg.replace(/^<svg[^>]*>/, '').replace('</svg>', '');
const defs = inner.match(/<defs>[\s\S]*?<\/defs>/)[0];
const art = inner.replace(defs, '').replace(/<rect [^>]*\/>/g, ''); // ring + star, no background

const png = (input, size) => sharp(Buffer.from(input)).resize(size, size).png();
const wrap = (body, viewBox = '0 0 512 512') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${defs}${body}</svg>`;

mkdirSync(path('assets'), { recursive: true });
// Legacy (square) icon
await png(svg, 1024).toFile(path('assets/icon-only.png'));
// Adaptive icon: the artwork shrunk into the safe zone, on the same dark gradient
await png(wrap(`<g transform="translate(256 256) scale(0.5) translate(-256 -256)">${art}</g>`), 1024).toFile(path('assets/icon-foreground.png'));
await png(wrap('<rect width="512" height="512" fill="url(#bg)"/><rect width="512" height="512" fill="url(#glow)"/>'), 1024).toFile(path('assets/icon-background.png'));
// Splash screens
const splash = (bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2732 2732">${defs}<rect width="2732" height="2732" fill="${bg}"/>`
  + `<g transform="translate(1366 1366) scale(1.4) translate(-256 -256)">${art}</g></svg>`;
await sharp(Buffer.from(splash('#F3EEE3'))).png().toFile(path('assets/splash.png'));
await sharp(Buffer.from(splash('#13120F'))).png().toFile(path('assets/splash-dark.png'));
console.log('Icon sources written to assets/.');
