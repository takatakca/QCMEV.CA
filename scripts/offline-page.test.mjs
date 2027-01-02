// node --test scripts/offline-page.test.mjs — the page shown when the service cannot be reached (frontend/public/sw.js and
// hors-ligne.html): it is the one in the cache, it needs nothing from the network, and the worker touches nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../frontend/public');
const page = readFileSync(path.join(site, 'hors-ligne.html'), 'utf8');
const worker = readFileSync(path.join(site, 'sw.js'), 'utf8');

/** sw.js, run with a browser made of a few lines. `answer`: what the network gives for the page that is opened. */
function browser(answer) {
  const handlers = {};
  const kept = new Map([['hors-ligne-old', new Map()]]);
  const seen = [];
  const context = {
    self: { addEventListener: (name, fn) => { handlers[name] = fn; }, skipWaiting: async () => { seen.push('skipWaiting'); }, clients: { claim: async () => { seen.push('claim'); } } },
    caches: {
      open: async (name) => { if (!kept.has(name)) kept.set(name, new Map()); return { add: async (request) => { kept.get(name).set(request.url, 'THE PAGE'); } }; },
      keys: async () => [...kept.keys()],
      delete: async (name) => kept.delete(name),
      match: async (url) => [...kept.values()].map((c) => c.get(url)).find(Boolean),
    },
    Request: class { constructor(url, options) { this.url = url; this.options = options; } },
    Response: { error: () => 'ERROR' },
    fetch: async (request) => { seen.push(request.url); if (answer === null) throw new TypeError('no connection'); return answer; },
  };
  vm.runInNewContext(worker, context);
  const run = async (name) => { let done; handlers[name]({ waitUntil: (p) => { done = p; } }); await done; };
  const open = async (request) => { let given; handlers.fetch({ request, respondWith: (p) => { given = p; } }); return given === undefined ? 'left to the browser' : given; };
  return { run, open, kept, seen };
}
const visit = { mode: 'navigate', url: '/transactions' };

test('the name of the cache says which page is in it: a change of the page reaches every browser', () => {
  const wanted = `hors-ligne-${createHash('sha256').update(page).digest('hex').slice(0, 8)}`;
  assert.match(worker, new RegExp(`const CACHE = '${wanted}';`), `hors-ligne.html has changed: write const CACHE = '${wanted}' in sw.js`);
});

test('the page fetches nothing, and says the same things in the three languages', () => {
  assert.doesNotMatch(page, /(src|href)=|@import|url\(|https?:\/\//);
  const words = vm.runInNewContext(`(${/var WORDS = (\{[\s\S]*?\n  \});/.exec(page)[1]})`);
  const keys = [...page.matchAll(/data-t="(\w+)"/g)].map((m) => m[1]).sort();
  for (const lang of ['fr', 'en', 'es']) {
    assert.deepEqual(Object.keys(words[lang]).sort(), keys, lang);
    for (const text of Object.values(words[lang])) assert.ok(text.trim(), lang);
  }
});

test('only a page that is opened is answered: the API, the files and the images go their way', async () => {
  const { open, seen } = browser(null);
  for (const mode of ['cors', 'same-origin', 'no-cors']) assert.equal(await open({ mode, url: '/api/transactions' }), 'left to the browser');
  assert.deepEqual(seen, []);
});

test('the page of the server when it answers, its own errors too; the one that is kept when it is away', async () => {
  for (const status of [200, 304, 307, 401, 404, 500]) {
    const b = browser({ status });
    await b.run('install');
    assert.equal((await b.open(visit)).status, status);
  }
  for (const answer of [null, { status: 502 }, { status: 503 }, { status: 504 }]) {
    const b = browser(answer);
    await b.run('install');
    assert.equal(await b.open(visit), 'THE PAGE');
  }
  // Nothing was kept yet (its very first visit): what the network said, or a plain error.
  assert.equal((await browser({ status: 503 }).open(visit)).status, 503);
  assert.equal(await browser(null).open(visit), 'ERROR');
});

test('a new worker takes over at once, and leaves no older page behind', async () => {
  const b = browser({ status: 200 });
  await b.run('install');
  await b.run('activate');
  assert.deepEqual([...b.kept.keys()].filter((name) => name.endsWith('old')), []);
  assert.equal(b.kept.size, 1);
  assert.deepEqual([...[...b.kept.values()][0].keys()], ['/hors-ligne.html']);
  assert.deepEqual(b.seen, ['skipWaiting', 'claim']);
});
