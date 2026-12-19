// Copies the web app into www/ for Capacitor (`npx cap sync android`).
// The app itself has no build step: this only gathers the files the APK needs.
import { rmSync, mkdirSync, cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}www`;
const FILES = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'icons', 'fonts'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of FILES) cpSync(`${root}${f}`, `${out}/${f}`, { recursive: true });
console.log(`Web app copied to www/ (${FILES.join(', ')})`);
