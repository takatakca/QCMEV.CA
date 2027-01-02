// node --test scripts/   — unit tests of verify-live.mjs against an in-process fake deployment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseArgs, sameCommit, verifyLive } from './verify-live.mjs';

const SHA = 'fc277e613029a04e1bbee0e8e0ede29d45f74c31';
const SECURITY = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'", 'permissions-policy': 'camera=()',
};

function fakeDeployment(overrides = {}) {
  const o = { apiRelease: SHA, dashRelease: SHA, environment: 'SIMULATOR', certified: false, database: 'ready', foodhub: 404, privacy: 'Responsable : Pierre Lévesque', home: 'Takatak MEV. Pas encore certifiée par Revenu Québec.', headers: SECURITY, ...overrides };
  return http.createServer((req, res) => {
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', ...o.headers }); res.end(JSON.stringify(body)); };
    if (req.url === '/api/health/ready') return json(o.database === 'ready' ? 200 : 503, { status: 'ok', service: 'takatak-mev', environment: o.environment, certified: o.certified, release: o.apiRelease, database: o.database });
    if (req.url === '/api/release') return json(200, { service: 'takatak-mev-dashboard', release: o.dashRelease });
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html', ...o.headers }); return res.end(`<p>${o.home}</p>`); }
    if (req.url === '/login') { res.writeHead(200, { 'content-type': 'text/html', ...o.headers }); return res.end('<html>login</html>'); }
    if (req.url === '/confidentialite') { res.writeHead(200, { 'content-type': 'text/html', ...o.headers }); return res.end(`<p>${o.privacy}</p>`); }
    if (req.url?.startsWith('/api/v1/integrations')) { res.writeHead(o.foodhub); return res.end(); }
    res.writeHead(404); res.end();
  });
}

async function run(overrides, args = []) {
  const server = fakeDeployment(overrides);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    return await verifyLive(parseArgs(['--url', url, '--allow-http', ...args]));
  } finally {
    server.close();
  }
}
const failed = (report) => report.checks.filter((c) => !c.ok).map((c) => c.name);

test('a healthy deployment serving the expected commit is verified', async () => {
  const report = await run({}, ['--sha', SHA.slice(0, 7)]);
  assert.deepEqual(failed(report), []);
  assert.equal(report.ok, true);
});

test('a different served commit is not verified', async () => {
  const report = await run({ apiRelease: 'a'.repeat(40), dashRelease: 'a'.repeat(40) }, ['--sha', SHA]);
  assert.deepEqual(failed(report), ['served commit is the expected one']);
});

test('dashboard and API on different commits, or an unknown release, are caught', async () => {
  assert.ok(failed(await run({ dashRelease: 'b'.repeat(40) })).includes('dashboard and API serve the same commit'));
  assert.ok(failed(await run({ apiRelease: 'unknown', dashRelease: 'unknown' })).includes('dashboard release (/api/release)'));
});

test('an unready database, an exposed Food Hub API, missing headers and a missing privacy officer each fail', async () => {
  assert.ok(failed(await run({ database: 'down' })).includes('API ready (/api/health/ready)'));
  assert.ok(failed(await run({ foodhub: 200 })).includes('Food Hub API not exposed'));
  assert.ok(failed(await run({ headers: {} })).includes('security headers'));
  assert.ok(failed(await run({ privacy: 'no officer' })).includes('privacy policy (Loi 25)'));
});

test('the home page says of the certification what the API says', async () => {
  assert.deepEqual(failed(await run({ home: 'Takatak MEV' })), ['home page']);
  assert.deepEqual(failed(await run({ certified: true })), ['home page']);
  assert.deepEqual(failed(await run({ certified: true, home: 'Takatak MEV' })), []);
});

test('PROD is never accepted without certification', async () => {
  assert.ok(failed(await run({ environment: 'PROD', certified: false })).includes('no fiscal PROD without certification'));
});

test('plain HTTP is refused unless explicitly allowed; arguments are validated', async () => {
  const server = fakeDeployment();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const report = await verifyLive(parseArgs(['--url', `http://127.0.0.1:${server.address().port}`]));
    assert.ok(failed(report).includes('served over HTTPS'));
  } finally {
    server.close();
  }
  assert.throws(() => parseArgs([]), /--url is required/);
  assert.throws(() => parseArgs(['--url', 'https://x', '--sha', 'main']), /commit id/);
  assert.equal(sameCommit('abc1234', 'abc1234def'), true);
  assert.equal(sameCommit('unknown', 'unknown'), false);
});
