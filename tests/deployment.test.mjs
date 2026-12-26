import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const dist = path.resolve('dist');
const html = await readFile(path.join(dist, 'index.html'), 'utf8');
const manifest = JSON.parse(await readFile(path.join(dist, 'manifest-v2.webmanifest'), 'utf8'));
const worker = await readFile(path.join(dist, 'sw.js'), 'utf8');

async function localFile(url, scope) {
  assert.equal(url.origin, scope.origin);
  assert.ok(url.pathname.startsWith(scope.pathname), `Outside application scope: ${url.href}`);
  const relative = decodeURIComponent(url.pathname.slice(scope.pathname.length)) || 'index.html';
  const file = path.resolve(dist, relative);
  assert.ok(file.startsWith(dist + path.sep));
  assert.ok((await stat(file)).isFile(), `Missing build asset: ${relative}`);
  return file;
}

function workerHarness(scopeHref, { missing = [] } = {}) {
  const listeners = new Map();
  const stores = new Map();
  const added = [];
  let online = true;
  let claimed = false;
  const scope = new URL(scopeHref);
  const fetch = async (request) => {
    if (!online) throw new TypeError('Offline');
    return new Response('network:' + (request.url ?? request));
  };
  const caches = {
    async keys() { return [...stores.keys()]; },
    async delete(key) { return stores.delete(key); },
    async open(key) {
      if (!stores.has(key)) stores.set(key, new Map());
      const entries = stores.get(key);
      return {
        async addAll(urls) {
          for (const href of urls) {
            if (missing.includes(new URL(href).pathname)) throw new TypeError("404 unavailable: " + href);
            const file = await localFile(new URL(href), scope);
            entries.set(href, new Response(await readFile(file)));
            added.push(href);
          }
        },
        async match(url) { return entries.get(url)?.clone(); },
      };
    },
  };
  vm.runInNewContext(worker, {
    URL, Response, caches, fetch,
    self: {
      registration: { scope: scope.href },
      clients: { async claim() { claimed = true; } },
      async skipWaiting() {},
      addEventListener(name, listener) { listeners.set(name, listener); },
    },
  });
  return {
    added, stores,
    setOnline(value) { online = value; },
    claimed() { return claimed; },
    async lifecycle(name) {
      let completion;
      listeners.get(name)({ waitUntil(promise) { completion = promise; } });
      await completion;
    },
    request(url, { mode = 'cors', method = 'GET' } = {}) {
      let response;
      listeners.get('fetch')({
        request: { url, mode, method },
        respondWith(promise) { response = promise; },
      });
      return response;
    },
  };
}

for (const base of ['https://example.test/', 'https://example.test/pocket-notes/', 'https://example.test/classic-pocket-notes/', 'https://example.test/apps/renamed-notes/']) {
  test(`HTML, manifest, fonts and service worker resolve under ${new URL(base).pathname}`, async () => {
    const scope = new URL(base);
    const references = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
    assert.ok(references.some((url) => url.endsWith('.js')));
    assert.ok(references.some((url) => url.endsWith('.css')));
    for (const reference of references) {
      if (reference === 'https://3bot-notes.vercel.app/') {
        assert.ok(html.includes('<link rel="canonical" href="' + reference + '"'));
        continue;
      }
      assert.ok(reference.startsWith('./'), `Expected a portable URL: ${reference}`);
      const url = new URL(reference, scope);
      const file = await localFile(url, scope);
      if (file.endsWith('.css')) {
        const css = await readFile(file, 'utf8');
        for (const match of css.matchAll(/url\(([^)]+)\)/g)) {
          const font = match[1].replaceAll(/["']/g, '');
          if (!font.startsWith('data:')) await localFile(new URL(font, url), scope);
        }
      }
    }
    const manifestURL = new URL('manifest-v2.webmanifest', scope);
    for (const field of ['id', 'scope', 'start_url']) assert.equal(new URL(manifest[field], manifestURL).href, scope.href);
    for (const icon of manifest.icons) await localFile(new URL(icon.src, manifestURL), scope);
    await localFile(new URL('sw.js', scope), scope);
  });
}

test('deployed metadata and icon formats identify 3bot-notes', async () => {
  assert.match(html, /<title>3bot-notes<\/title>/);
  assert.match(html, /name="apple-mobile-web-app-title" content="3bot-notes"/);
  assert.equal(manifest.name, '3bot-notes');
  assert.equal(manifest.short_name, '3bot-notes');
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));
  const icons = [
    ...manifest.icons.map((icon) => [new URL(icon.src, 'https://example.test/').pathname.slice(1), Number(icon.sizes.split('x')[0])]),
    ['icons/v2/apple-touch-icon.png', 180],
    ...[16, 32, 48].map((size) => [`icons/v2/favicon-${size}.png`, size]),
  ];
  for (const [file, size] of icons) {
    const bytes = await readFile(path.join(dist, file));
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `Invalid PNG: ${file}`);
    assert.equal(bytes.readUInt32BE(16), size, `Wrong width: ${file}`);
    assert.equal(bytes.readUInt32BE(20), size, `Wrong height: ${file}`);
    if (file.includes('maskable') || file.includes('apple-touch')) {
      assert.equal(bytes[25], 2, `Home-screen icons should have an opaque RGB canvas: ${file}`);
    }
  }
  const favicon = await readFile(path.join(dist, 'icons/v2/favicon.ico'));
  assert.equal(favicon.readUInt16LE(0), 0);
  assert.equal(favicon.readUInt16LE(2), 1);
  assert.equal(favicon.readUInt16LE(4), 3);
  assert.deepEqual([0, 1, 2].map((index) => favicon[6 + index * 16]), [16, 32, 48]);
});

test('offline installation caches all shell assets even when the alternate host omits assetlinks', async () => {
  const harness = workerHarness('https://example.test/pocket-notes/', { missing: ['/pocket-notes/.well-known/assetlinks.json'] });
  await harness.lifecycle('install');
  const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name !== 'sw.js' && entry.name !== 'assetlinks.json');
  assert.equal(harness.added.length, files.length);
  assert.ok(!harness.added.some(url => url.endsWith('/.well-known/assetlinks.json')));
  assert.equal(harness.request('https://example.test/pocket-notes/.well-known/assetlinks.json'), undefined);
  assert.deepEqual(await readFile(path.join(dist, '.well-known/assetlinks.json')), await readFile('public/.well-known/assetlinks.json'));
  assert.ok(harness.added.every((url) => url.startsWith('https://example.test/pocket-notes/')));
});

test('offline navigation and bundled assets use this application cache; online navigation fetches fresh HTML', async () => {
  const base = 'https://example.test/pocket-notes/';
  const harness = workerHarness(base);
  await harness.lifecycle('install');
  const online = await harness.request(base, { mode: 'navigate' });
  assert.equal(await online.text(), 'network:' + base);
  harness.setOnline(false);
  const offline = await harness.request(base, { mode: 'navigate' });
  assert.equal(await offline.text(), html);
  const script = harness.added.find((url) => url.endsWith('.js'));
  assert.ok(script);
  const cachedScript = await harness.request(script + '?v=1');
  assert.equal(await cachedScript.text(), await readFile(await localFile(new URL(script), new URL(base)), 'utf8'));
});

test('worker activation removes only obsolete caches from its own repository scope', async () => {
  const harness = workerHarness('https://example.test/classic-pocket-notes/');
  const ownOld = 'classic-pocket-notes:' + encodeURIComponent('/classic-pocket-notes/') + ':old';
  const otherApp = 'classic-pocket-notes:' + encodeURIComponent('/another-notebook/') + ':old';
  const unrelated = 'unrelated-site-cache';
  harness.stores.set(ownOld, new Map());
  harness.stores.set(otherApp, new Map());
  harness.stores.set(unrelated, new Map());
  await harness.lifecycle('install');
  await harness.lifecycle('activate');
  assert.ok(!harness.stores.has(ownOld));
  assert.ok(harness.stores.has(otherApp));
  assert.ok(harness.stores.has(unrelated));
  assert.equal(harness.stores.size, 3);
  assert.ok(harness.claimed());
});

test('worker leaves other paths, external URLs, writes and unknown resources alone', () => {
  const harness = workerHarness('https://example.test/classic-pocket-notes/');
  for (const url of ['https://other.test/classic-pocket-notes/', 'https://example.test/another-app/',
    'https://example.test/classic-pocket-notes-other/', 'https://example.test/classic-pocket-notes/unknown.json']) {
    assert.equal(harness.request(url), undefined);
  }
  assert.equal(harness.request('https://example.test/classic-pocket-notes/', { mode: 'navigate', method: 'POST' }), undefined);
});

test('missing offline cache returns an explicit response rather than an invalid fetch result', async () => {
  const harness = workerHarness('https://example.test/classic-pocket-notes/');
  harness.setOnline(false);
  const response = await harness.request('https://example.test/classic-pocket-notes/', { mode: 'navigate' });
  assert.equal(response.status, 503);
  assert.match(await response.text(), /online once/);
});

test('production identity and response headers protect the local notebook', async () => {
  const config = JSON.parse(await readFile('vercel.json', 'utf8'));
  const headers = config.headers.find((rule) => rule.source === '/(.*)').headers;
  const csp = headers.find((item) => item.key === 'Content-Security-Policy').value;
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(html, /<link rel="canonical" href="https:\/\/3bot-notes\.vercel\.app\/" \/>/);
  assert.ok(!html.includes('netlify.app'));
});

test('privacy page uses the portable local icon', async () => {
  const privacy = await readFile(path.join(dist, 'privacy.html'), 'utf8');
  const icon = privacy.match(/<link rel="icon" href="([^"]+)"/)?.[1];
  assert.equal(icon, './icons/v2/favicon.ico?v=20261226-rebrand');
  await localFile(new URL(icon, 'https://example.test/pocket-notes/privacy.html'), new URL('https://example.test/pocket-notes/'));
});

test('offline navigation serves privacy and a branded 404 instead of the app shell', async () => {
  assert.match(worker, /privacy\.html/);
  assert.match(worker, /404\.html/);
  assert.match(worker, /skipWaiting/);
  const notFound = await readFile(path.join(dist, '404.html'), 'utf8');
  assert.match(notFound, /3bot-notes/);
  assert.match(notFound, /href="\.\/"/);
});


test('historical and active brand originals are exact and icon identity is consistent across web, PWA and TWA', async () => {
  const activeOriginal = await readFile('assets/branding/3bot-notes.jpg');
  assert.equal(activeOriginal.length, 386544);
  assert.equal(createHash('sha256').update(activeOriginal).digest('hex'), '01bb358cbe5e854e3d61cbfbc8e77e84b41a1a10ccecbee8205523535232469f');
  const original = await readFile('assets/branding/pocket-notes-original.png');
  assert.equal(createHash('sha256').update(original).digest('hex'), 'ce831f34a8f754798027b438df03cc48e1ba4b33962b27bc44354dcc77e2731c');
  assert.equal(original.readUInt32BE(16), 1254);
  assert.equal(original.readUInt32BE(20), 1254);
  const version = '?v=20261226-rebrand';
  assert.ok(manifest.icons.every(icon => icon.src.endsWith(version)));
  assert.equal(manifest.id, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, '#07112E');
  const twa = JSON.parse(await readFile('twa-manifest.json', 'utf8'));
  assert.equal(twa.packageId, 'com.threebot.pocketnotes');
  assert.equal(twa.host, '3bot-notes.vercel.app');
  assert.equal(twa.appVersionName, '1.1.1');
  assert.equal(twa.appVersionCode, 3);
  assert.deepEqual(twa.signingKey, { alias: 'pocketnotes', path: './android.keystore' });
  assert.equal(twa.iconUrl, 'https://3bot-notes.vercel.app/icons/v2/icon-512.png' + version);
  assert.equal(twa.maskableIconUrl, 'https://3bot-notes.vercel.app/icons/v2/icon-maskable-512.png' + version);
  assert.equal(twa.backgroundColor, '#07112E');
  assert.ok(html.includes('icons/v2/apple-touch-icon.png' + version));
  assert.ok(html.includes('icons/v2/favicon.ico' + version));
  assert.ok(html.includes('icons/v2/icon-512.png' + version));
  const transfer = await readFile('src/components/Transfer.tsx', 'utf8');
  assert.ok(transfer.includes('icons/v2/icon-192.png' + version));
  for (const page of ['privacy.html','404.html']) {
    const data = await readFile(path.join(dist, page), 'utf8');
    assert.ok(data.includes('icons/v2/favicon.ico' + version));
    assert.ok(data.includes('icons/v2/icon-192.png' + version));
    assert.ok(data.includes('./brand-page.css'));
    assert.match(data, /lang="ar" dir="rtl"/);
  }
  assert.match(worker,/brand-page\.css/);
  const scope = new URL('https://example.test/pocket-notes/');
  const harness = workerHarness(scope.href);
  await harness.lifecycle('install');
  harness.setOnline(false);
  for (const icon of manifest.icons) {
    const url = new URL(icon.src, scope);
    const response = await harness.request(url.href);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(bytes, await readFile(await localFile(url, scope)));
  }
  assert.equal(createHash('sha256').update(await readFile('public/.well-known/assetlinks.json')).digest('hex'),
    '4c081a5121af21db38ef844425e3cd1935ee55b1ca8e316abc2baac16cf03f04');
  assert.equal(createHash('sha256').update(await readFile('scripts/gen-signing-keystore.py')).digest('hex'),
    'cebf82cc1c149b5978263796ba37b308d67ef9887084aabcb68a65d93145f787');

});

test('production HTML includes early meta CSP and no-referrer for static and offline hosts', async () => {
  const config = JSON.parse(await readFile('vercel.json', 'utf8'));
  const headers = config.headers.find(rule => rule.source === '/(.*)').headers;
  const policy = headers.find(header => header.key === 'Content-Security-Policy').value
    .split(';').map(x => x.trim()).filter(x => !x.startsWith('frame-ancestors ')).join('; ');
  for (const page of ['index.html', 'privacy.html', '404.html']) {
    const markup = await readFile(path.join(dist, page), 'utf8');
    assert.equal(markup.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1], policy);
    assert.ok(!policy.includes('frame-ancestors'), 'frame-ancestors is not supported in meta');
    assert.ok(markup.indexOf('http-equiv="Content-Security-Policy"') < markup.indexOf('<link'));
    assert.match(markup, /<meta name="referrer" content="no-referrer"/);
  }
  assert.equal(headers.find(header => header.key === 'X-Frame-Options').value, 'DENY');
  assert.match(headers.find(header => header.key === 'Content-Security-Policy').value, /frame-ancestors 'none'/);
  assert.equal(headers.find(header => header.key === 'Cross-Origin-Opener-Policy')?.value, 'same-origin');
  const development = await readFile('index.html', 'utf8');
  assert.ok(!development.includes('http-equiv="Content-Security-Policy"'), 'production-only meta must not restrict Vite HMR');
});
