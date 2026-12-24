// Test runner: serves the app, opens it in headless Chromium (Playwright)
// and runs every tests/*.test.mjs. Offline on purpose: requests to other
// sites are blocked, so results never depend on TMDB or the network.
//
//   npm test                 run everything
//   npm test -- lists        only files/tests whose name contains "lists"

import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { availableParallelism } from 'node:os';
import { chromium } from 'playwright';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

function serve() {
  const server = http.createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = path === '/' || path === '\\' ? 'index.html' : path;
    try {
      const body = await readFile(join(ROOT, file));
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const filter = process.argv[2] || '';
const server = await serve();
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const files = (await readdir(join(ROOT, 'tests'))).filter((f) => f.endsWith('.test.mjs')).sort();

let passed = 0;
const failures = [];
const started = Date.now();

async function runTest(label, fn) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: 'block', acceptDownloads: true });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now();
  try {
    await page.goto(`${base}#/library`);
    await fn({ page, base, context });
    if (errors.length) throw new Error(`Page errors: ${errors.join(' | ')}`);
    passed++;
    console.log(`  ✓ ${label} (${Date.now() - t0} ms)`);
  } catch (err) {
    failures.push({ label, err });
    console.log(`  ✗ ${label}\n      ${String(err.message || err).split('\n').join('\n      ')}`);
  }
  await context.close();
}

const queue = [];
for (const file of files) {
  const { tests } = await import(pathToFileURL(join(ROOT, 'tests', file)).href);
  for (const [name, fn] of Object.entries(tests)) {
    const label = `${file.replace('.test.mjs', '')} › ${name}`;
    if (!filter || label.toLowerCase().includes(filter.toLowerCase())) queue.push([label, fn]);
  }
}
// Every test has its own browser context, so a few can run side by side.
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
  while (queue.length) await runTest(...queue.shift());
}));

await browser.close();
server.close();
console.log(`\n${passed} passed, ${failures.length} failed (${((Date.now() - started) / 1000).toFixed(1)} s)`);
process.exit(failures.length ? 1 : 0);
