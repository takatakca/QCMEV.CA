#!/usr/bin/env node
/**
 * Prove what a QCMEV deployment actually serves — no dependency, Node 18+.
 *
 *   node scripts/verify-live.mjs --url https://qcmev.ca [--sha <commit>] [--json report.json]
 *   node scripts/verify-live.mjs --url http://127.0.0.1:3000 --allow-http --sha "$GITHUB_SHA"   (CI, Compose stack)
 *
 * Checks, all through the public dashboard address (the only port exposed by docker-compose.yml):
 *   - HTTPS (unless --allow-http) and HSTS on HTTPS;
 *   - /api/health/ready: database ready; environment and `certified` reported as they are (never upgraded);
 *   - /api/release (dashboard) and /api/health (API) name the same commit, and --sha when given;
 *   - security headers on /login, no X-Powered-By;
 *   - the public home page says of the certification what the API says: not certified yet, or nothing of the kind;
 *   - /confidentialite (Loi 25) reachable and naming the person in charge (Pierre Lévesque);
 *   - the Food Hub integration API and the simulator's write endpoints are NOT reachable through the dashboard.
 * Exit code 0 only when every check passes. Prints one line per check; --json writes the same as a report.
 */
import fs from 'node:fs';

export function parseArgs(argv) {
  const opts = { url: '', sha: '', allowHttp: false, json: '', timeoutMs: 15_000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') opts.url = argv[++i] ?? '';
    else if (a === '--sha') opts.sha = (argv[++i] ?? '').trim().toLowerCase();
    else if (a === '--allow-http') opts.allowHttp = true;
    else if (a === '--json') opts.json = argv[++i] ?? '';
    else if (a === '--timeout-ms') opts.timeoutMs = Number(argv[++i] ?? 15_000);
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!opts.url) throw new Error('--url is required');
  opts.url = opts.url.replace(/\/+$/, '');
  if (opts.sha && !/^[0-9a-f]{7,40}$/.test(opts.sha)) throw new Error('--sha must be a 7- to 40-character commit id');
  return opts;
}

/** Same commit? Either side may be abbreviated (7+ characters); 'unknown' never matches. */
export function sameCommit(a, b) {
  if (!a || !b || a === 'unknown' || b === 'unknown') return false;
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x.startsWith(y) || y.startsWith(x);
}

const SECURITY_HEADERS = ['x-content-type-options', 'referrer-policy', 'x-frame-options', 'content-security-policy', 'permissions-policy'];

export async function verifyLive(opts, fetchImpl = fetch) {
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail: String(detail) });
  const get = async (path, init = {}) => {
    const res = await fetchImpl(`${opts.url}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(opts.timeoutMs), ...init });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, text, json };
  };
  const guard = async (name, fn) => {
    try { await fn(); } catch (e) { add(name, false, e instanceof Error ? e.message : String(e)); }
  };

  const https = opts.url.startsWith('https://');
  add('served over HTTPS', https || opts.allowHttp, https ? opts.url : `${opts.url} (HTTP allowed by --allow-http)`);

  let apiRelease = 'unknown';
  let dashRelease = 'unknown';
  let certified = false;
  await guard('API ready (/api/health/ready)', async () => {
    const r = await get('/api/health/ready');
    const body = r.json ?? {};
    add('API ready (/api/health/ready)', r.status === 200 && body.status === 'ok' && body.database === 'ready', `HTTP ${r.status}, database ${body.database ?? '?'}`);
    add('environment reported as is', typeof body.environment === 'string' && typeof body.certified === 'boolean',
      `${body.environment ?? '?'} · certified=${body.certified}`);
    add('no fiscal PROD without certification', !(body.environment === 'PROD' && body.certified !== true), `${body.environment} / ${body.certified}`);
    certified = body.certified === true;
    apiRelease = body.release ?? r.headers.get('x-qcmev-release') ?? 'unknown';
  });
  await guard('dashboard release (/api/release)', async () => {
    const r = await get('/api/release');
    dashRelease = r.json?.release ?? 'unknown';
    add('dashboard release (/api/release)', r.status === 200 && dashRelease !== 'unknown', `HTTP ${r.status}, ${dashRelease}`);
  });
  add('dashboard and API serve the same commit', sameCommit(dashRelease, apiRelease), `${dashRelease} / ${apiRelease}`);
  if (opts.sha) add('served commit is the expected one', sameCommit(apiRelease, opts.sha) && sameCommit(dashRelease, opts.sha), `${apiRelease} vs ${opts.sha}`);

  await guard('dashboard /login', async () => {
    const r = await get('/login');
    add('dashboard /login', r.status === 200, `HTTP ${r.status}`);
    const missing = SECURITY_HEADERS.filter((h) => !r.headers.get(h));
    add('security headers', missing.length === 0, missing.length ? `missing ${missing.join(', ')}` : SECURITY_HEADERS.join(', '));
    if (https) add('HSTS', /max-age=\d{7,}/.test(r.headers.get('strict-transport-security') ?? ''), r.headers.get('strict-transport-security') ?? 'missing');
    add('no X-Powered-By', !r.headers.get('x-powered-by'), r.headers.get('x-powered-by') ?? '');
  });
  await guard('home page', async () => {
    const r = await get('/');
    const saysNotYet = /pas encore certifiée/i.test(r.text);
    add('home page', r.status === 200 && r.text.includes('Takatak MEV') && saysNotYet === !certified, `HTTP ${r.status}, ${saysNotYet ? 'says it is not certified yet' : 'says nothing of a missing certification'}`);
  });
  await guard('privacy policy (Loi 25)', async () => {
    const r = await get('/confidentialite');
    add('privacy policy (Loi 25)', r.status === 200 && r.text.includes('Pierre Lévesque'), `HTTP ${r.status}`);
  });
  await guard('Food Hub API not exposed', async () => {
    const r = await get('/api/v1/integrations/foodhub/health');
    add('Food Hub API not exposed', r.status === 404, `HTTP ${r.status}`);
  });
  await guard('simulator writes not exposed', async () => {
    const r = await get('/api/mev-simulator/transaction', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    add('simulator writes not exposed', r.status === 404 || r.status === 405, `HTTP ${r.status}`);
  });

  return { url: opts.url, checkedAt: new Date().toISOString(), release: { api: apiRelease, dashboard: dashRelease }, ok: checks.every((c) => c.ok), checks };
}

async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) {
    console.error(`${e.message}\nUsage: node scripts/verify-live.mjs --url <https://…> [--sha <commit>] [--allow-http] [--json <file>]`);
    process.exit(2);
  }
  const report = await verifyLive(opts);
  for (const c of report.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? ` — ${c.detail}` : ''}`);
  console.log(`\n${report.ok ? 'VERIFIED' : 'NOT VERIFIED'} · ${report.url} · API ${report.release.api} · dashboard ${report.release.dashboard} · ${report.checkedAt}`);
  if (opts.json) fs.writeFileSync(opts.json, `${JSON.stringify(report, null, 2)}\n`);
  process.exit(report.ok ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
