import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('dist');
// GitHub Pages and offline HTML do not receive Vercel's response headers.
// Derive their enforceable early meta policy from the production policy;
// frame-ancestors is header-only, so omit it here (Vercel retains it).
const config = JSON.parse(await readFile('vercel.json', 'utf8'));
const headerPolicy = config.headers.find(rule => rule.source === '/(.*)').headers
  .find(header => header.key === 'Content-Security-Policy').value;
const metaPolicy = headerPolicy.split(';').map(part => part.trim())
  .filter(part => part && !part.startsWith('frame-ancestors ')).join('; ');
for (const name of ['index.html', 'privacy.html', '404.html']) {
  const file = path.join(root, name);
  const markup = await readFile(file, 'utf8');
  const anchor = '<meta charset="UTF-8" />';
  if (!markup.includes(anchor)) throw new Error('Missing early charset in ' + name);
  await writeFile(file, markup.replace(anchor, anchor +
    '\n    <meta http-equiv="Content-Security-Policy" content="' + metaPolicy.replaceAll('&', '&amp;').replaceAll('"', '&quot;') + '" />' +
    '\n    <meta name="referrer" content="no-referrer" />'));
}
const files = (await readdir(root, { recursive: true, withFileTypes: true }))
  .filter((file) => file.isFile() && file.name !== 'sw.js')
  .map((file) => path.relative(root, path.join(file.parentPath, file.name)).replaceAll('\\', '/'))
  // Association metadata is retrieved by Android from the primary host, not
  // by the offline notebook. GitHub Pages may omit dotfiles (404). Do not
  // let an unavailable non-shell file fail the entire cache.addAll install.
  .filter(file => file !== '.well-known/assetlinks.json')
  .sort();
const hash = createHash('sha256');
for (const file of files) hash.update(file).update(await readFile(path.join(root, file)));
const version = hash.digest('hex').slice(0, 14);

await writeFile(path.join(root, 'sw.js'), `/* Generated from this build's exact asset list. */
const SCOPE = new URL(self.registration.scope);
// Retain the original cache namespace so upgrades retire obsolete caches.
const PREFIX = 'classic-pocket-notes:' + encodeURIComponent(SCOPE.pathname) + ':';
const CACHE = PREFIX + '${version}';
const ASSETS = ${JSON.stringify(files)}.map((file) => new URL(file, SCOPE).href);
const INDEX = new URL('index.html', SCOPE).href;
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE)
      .map((key) => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE);
      const relative = url.pathname.slice(SCOPE.pathname.length);
      const page = relative === '' || relative === 'index.html' ? INDEX
        : new URL(relative === 'privacy.html' ? 'privacy.html' : '404.html', SCOPE).href;
      const cached = await cache.match(page) || await cache.match(INDEX);
      return cached || new Response('Open Pocket Notes online once to enable offline access.', { status: 503 });
    }));
  } else {
    const asset = new URL(url.pathname, SCOPE.origin).href;
    if (ASSETS.includes(asset)) {
      event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(asset)) || fetch(request)));
    }
  }
});
`);
console.log(`Offline shell prepared (${files.length} local assets).`);
