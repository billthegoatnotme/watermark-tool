// Run: node test-sw.js   Exercises sw.js with a small fake of the browser's service worker world.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const listeners = {};
const store = new Map();                       // cache name -> Map(url -> Response)
let online = true;
const fetched = [];

const fakeCaches = {
  async open(name) {
    if (!store.has(name)) store.set(name, new Map());
    const entries = store.get(name);
    return {
      async addAll(urls) { for (const url of urls) { const response = await fakeFetch(new Request(new URL(url, 'https://tool.example/'))); if (!response.ok) throw new Error('bad ' + url); entries.set(new URL(url, 'https://tool.example/').href, response.clone()); } },
      async put(request, response) { entries.set(request.url, response); },
      async match(request) { const hit = entries.get(typeof request === 'string' ? new URL(request, 'https://tool.example/').href : request.url); return hit ? hit.clone() : undefined; },
    };
  },
  async keys() { return [...store.keys()]; },
  async delete(name) { return store.delete(name); },
};

async function fakeFetch(request) {
  fetched.push(request.url);
  if (!online) throw new TypeError('offline');
  if (request.url.endsWith('/missing.js')) return new Response('nope', {status: 404});
  return new Response('body of ' + request.url, {status: 200});
}

const context = {
  self: {
    location: new URL('https://tool.example/sw.js'),
    addEventListener(type, handler) { listeners[type] = handler; },
    skipWaiting: async () => {}, clients: {claim: async () => {}},
  },
  caches: fakeCaches, fetch: fakeFetch, Response, Request, URL, Promise,
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(__dirname + '/sw.js', 'utf8'), context);

function run(type, extra) {
  let pending;
  listeners[type](Object.assign({waitUntil(p) { pending = p; }, respondWith(p) { pending = p; }}, extra));
  return pending;
}
const get = (url, init) => run('fetch', {request: Object.assign({url, method: 'GET', mode: 'cors'}, init || {})});
let count = 0;
async function test(name, body) { await body(); count += 1; console.log('ok  ' + name); }

(async () => {
  await test('install saves the app files', async () => {
    await run('install');
    const saved = [...store.get('watermark-tool-v1').keys()].map(url => url.replace('https://tool.example/', ''));
    for (const file of ['', 'index.html', 'watermark-core.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png']) assert.ok(saved.includes(file), 'missing ' + file);
  });

  await test('with a signal it serves the newest copy and keeps it', async () => {
    const response = await get('https://tool.example/index.html');
    assert.equal(await response.text(), 'body of https://tool.example/index.html');
  });

  await test('with no signal it serves the saved copy', async () => {
    online = false;
    const response = await get('https://tool.example/watermark-core.js');
    assert.equal(await response.text(), 'body of https://tool.example/watermark-core.js');
  });

  await test('a page opened with no signal falls back to the app', async () => {
    const response = await get('https://tool.example/?from=home-screen', {mode: 'navigate'});
    assert.ok((await response.text()).includes('index.html'));
  });

  await test('fonts are kept the first time and served from the saved copy after', async () => {
    online = true;
    const url = 'https://fonts.gstatic.com/s/sourcesans3/v1/a.woff2';
    await get(url);
    online = false;
    const before = fetched.length;
    const response = await get(url);
    assert.equal(await response.text(), 'body of ' + url);
    assert.equal(fetched.length, before, 'did not go to the network');
  });

  await test('a font with no signal and no copy does not throw', async () => {
    const response = await get('https://fonts.gstatic.com/s/other.woff2');
    assert.equal(response.status, 504);
  });

  await test('other sites and non-GET requests are left alone', async () => {
    online = true;
    let handled = false;
    listeners.fetch({request: new Request('https://example.org/x.js'), respondWith() { handled = true; }});
    assert.equal(handled, false);
    listeners.fetch({request: new Request('https://tool.example/index.html', {method: 'POST', body: 'x'}), respondWith() { handled = true; }});
    assert.equal(handled, false);
  });

  await test('a missing file is not saved', async () => {
    const response = await get('https://tool.example/missing.js');
    assert.equal(response.status, 404);
    assert.equal(store.get('watermark-tool-v1').has('https://tool.example/missing.js'), false);
  });

  await test('an old cache is removed on activate', async () => {
    store.set('watermark-tool-v0', new Map());
    await run('activate');
    assert.deepEqual([...store.keys()], ['watermark-tool-v1']);
  });

  console.log('\n' + count + ' tests passed');
})().catch(error => { console.error(error); process.exit(1); });
