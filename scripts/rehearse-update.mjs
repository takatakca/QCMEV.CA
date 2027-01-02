#!/usr/bin/env node
/**
 * Rehearses an update and its rollback, on throwaway containers of this machine: the same database is served by the version
 * before, then by this one, by the one before again (rollback), and by this one again. Everything is fictitious, in simulator
 * mode, and removed at the end. Nothing outside this machine is touched.
 *
 *   node scripts/rehearse-update.mjs <commit before> [<commit after, HEAD by default>]
 *
 * All along, a register keeps selling, and sends again what was not answered, as the site does. At each step: the version served
 * is the expected one, the open session still works, the documents already issued have not changed, and new ones are accepted.
 * In the end: every sale is there, once, accepted by MEV-WEB (the simulator), the signature chain has no gap, and a stop in the
 * middle of a rush leaves no sale without its answer.
 * Needs Docker, git and Node 22. COMPOSE_EXTRA=<file>: one more Compose file (e.g. how builds reach the network here).
 */
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (!process.argv[2]) { console.error('usage: node scripts/rehearse-update.mjs <commit before> [<commit after>]'); process.exit(2); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'qcmev-update-'));
const project = `qcmev-update-${randomBytes(3).toString('hex')}`;
const PORT = 13100;
const web = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (title, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${title}${detail ? ` — ${detail}` : ''}`); };

// ─── The two versions ───────────────────────────────────────────────────────
const env = { POSTGRES_USER: 'essai', POSTGRES_DB: 'qcmev', MEV_ENVIRONMENT: 'SIMULATOR', QCMEV_PUBLIC_REGISTRATION: 'true', QCMEV_WEB_BIND: `127.0.0.1:${PORT}`, QCMEV_RATE_LIMIT_PER_SECOND: '1000', QCMEV_RATE_LIMIT_PER_MINUTE: '100000' };
for (const secret of ['POSTGRES_PASSWORD', 'JWT_SECRET', 'PRIVATE_KEY_ENCRYPTION_KEY']) env[secret] = randomBytes(32).toString('hex');

function version(name, commit) {
  const sha = git('rev-parse', `${commit}^{commit}`);
  const dir = path.join(work, name);
  git('worktree', 'add', '--quiet', '--detach', dir, sha);
  fs.writeFileSync(path.join(dir, '.env'), Object.entries(env).map(([k, v]) => `${k}=${v}\n`).join(''));
  const services = { 'qcmev-backend': { image: `${project}-backend:${name}` }, frontend: { image: `${project}-frontend:${name}` } };
  const extra = { services };
  // Before this script existed, the simulator forgot everything with its container: Revenu Québec would not.
  const forgets = !fs.readFileSync(path.join(dir, 'docker-compose.yml'), 'utf8').includes('MEV_SIMULATOR_STATE_DIR:');
  if (forgets) {
    Object.assign(services['qcmev-backend'], { environment: { MEV_SIMULATOR_STATE_DIR: '/var/lib/qcmev/simulator' }, volumes: ['simulator-state:/var/lib/qcmev/simulator'] });
    extra.volumes = { 'simulator-state': {} };
  }
  fs.writeFileSync(path.join(work, `${name}.json`), JSON.stringify(extra));
  return { name, sha, dir, forgets };
}
/** docker compose, for one version of the same project. */
function compose(v, args, { quiet = true } = {}) {
  const files = [path.join(v.dir, 'docker-compose.yml'), path.join(work, `${v.name}.json`), process.env.COMPOSE_EXTRA].filter(Boolean).flatMap((f) => ['-f', f]);
  return new Promise((resolve, reject) => {
    const p = spawn('docker', ['compose', '-p', project, '--project-directory', v.dir, ...files, ...args], { env: { ...process.env, SOURCE_COMMIT: v.sha }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let all = '';
    p.stdout.on('data', (d) => { out += d; all += d; });
    p.stderr.on('data', (d) => { all += d; });
    p.on('error', reject);
    p.on('close', (code) => { if (!quiet || code) console.log(all.trimEnd().split('\n').slice(-25).join('\n')); if (code) reject(new Error(`docker compose ${args.join(' ')} → ${code}`)); else resolve(out.trim()); });
  });
}

// ─── A fictitious restaurant ────────────────────────────────────────────────
async function request(method, p, body, token, headers = {}) {
  const r = await fetch(`${web}/api${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* the site's own error page, while the API is away */ }
  return { status: r.status, body: json };
}
const ok = async (...args) => { const r = await request(...args); if (r.status >= 300) throw new Error(`${args[0]} ${args[1]} → ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const item = (description, unitPriceCents, quantity = '1') => ({ description, quantity, unitPriceCents, tax: 'FP' });
const shop = { admin: { username: 'patron-essai', password: `Essai-${randomBytes(9).toString('hex')}` }, token: '', device: '', documents: [] };

async function openShop() {
  await ok('POST', '/operators/register', { name: 'Restaurant Mise à jour (données fictives)', neq: '1234567890', noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001', adminUsername: shop.admin.username, adminPassword: shop.admin.password, adminFirstName: 'Ada', adminLastName: 'Essai', address: '1 rue Exemple', city: 'Montréal', postalCode: 'H2X 1Y4' });
  shop.token = (await ok('POST', '/auth/login', shop.admin)).accessToken;
  shop.device = (await ok('POST', '/devices', { serialNumber: 'ESSAI-MAJ', name: 'Caisse essai', fileNumber: 'ER0001', authorizationCode: 'ABCD-1234' }, shop.token)).id;
  await ok('POST', `/devices/${shop.device}/certificate`, {}, shop.token);
}
const sell = (extra = {}, items = [item('Poutine', 1299), item('Café', 275, '2')]) => ok('POST', '/transactions', { deviceId: shop.device, items, paymentMode: 'DEB', serviceType: 'CMP', ...extra }, shop.token);
const said = async (id) => (await ok('GET', `/transactions/${id}/receipt`, undefined, shop.token)).text80mm;
/** What was signed and transmitted, in the words of the API of both versions. */
const FACTS = ['noTrans', 'datTrans', 'transactionType', 'documentKind', 'printMode', 'printFormat', 'paymentMode', 'tableNumber', 'subtotalCents', 'tpsCents', 'tvqCents', 'totalCents', 'tipCents', 'signature', 'previousSignature', 'mevStatus', 'mevTransactionNumber', 'mevProcessedAt', 'relatedTransactionId'];
const facts = async (id) => { const tx = await ok('GET', `/transactions/${id}`, undefined, shop.token); return JSON.stringify([...FACTS.map((f) => tx[f] ?? null), ...tx.items.map((i) => [i.description, i.quantity, i.unitPriceCents, i.totalCents, i.tax])]); };

/** One document of each kind that both versions know, and what it says. */
async function issueEach(v) {
  const sale = await sell({ tipCents: 200 });
  const refunded = await sell();
  const each = [sale, refunded, await sell({ documentKind: 'ADDITION', paymentMode: 'AUC', tableNumber: '4' }), await sell({ documentKind: 'ESTIMATE', paymentMode: 'AUC' }), await sell({ printFormat: 'ELE' }),
    await ok('POST', `/transactions/${refunded.id}/cancel`, {}, shop.token), await ok('POST', `/transactions/${sale.id}/reprint`, { mode: 'RPR' }, shop.token)];
  check(`${v.name}: a sale, an addition, an estimate, an electronic invoice, a refund and a copy are accepted`, each.every((d) => d.mevStatus === 'ACCEPTED'), each.map((d) => d.mevStatus).join(' '));
  for (const d of each) shop.documents.push({ id: d.id, kind: d.documentKind, by: v.name, facts: await facts(d.id), text: await said(d.id) });
}

/** The lunch rush: a sale every 200 ms, sent again with the same key until it is answered. */
function rush() {
  const sales = [];
  let open = true;
  let longest = 0;
  const done = (async () => {
    while (open) {
      const name = `Commande ${sales.length + 1}`;
      const key = randomUUID();
      const since = Date.now();
      let tries = 0;
      for (;;) {
        tries += 1;
        const r = await request('POST', '/transactions', { deviceId: shop.device, items: [item(name, 500 + (sales.length % 90) * 10)], paymentMode: 'ARG', serviceType: 'CMP' }, shop.token, { 'Idempotency-Key': key }).catch(() => null);
        if (r?.status === 201) break;
        if (r && r.status < 500) throw new Error(`${name} → ${r.status} ${JSON.stringify(r.body)}`);
        await sleep(300);
      }
      longest = Math.max(longest, Date.now() - since);
      sales.push({ name, tries });
      await sleep(200);
    }
  })();
  return { sales, wait: () => { const w = longest; longest = 0; return w; }, stop: () => { open = false; return done; }, done };
}

/** What a proxy does: a connection opened in advance to each server, and never used. It must not hold up their stop. */
const openUnused = (v) => compose(v, ['exec', '--detach', 'frontend', 'node', '-e', "const { connect } = require('net'); connect(3000, '127.0.0.1').on('error', () => {}); connect(3001, 'qcmev-backend').on('error', () => {}); setTimeout(() => {}, 120000)"]);

const sql = (v, query) => compose(v, ['exec', '-T', 'postgres', 'psql', '-U', env.POSTGRES_USER, '-d', env.POSTGRES_DB, '-At', '-F', ' ', '-c', query]);

let before;
let after;
try {
  before = version('before', process.argv[2]);
  after = version('after', process.argv[3] ?? 'HEAD');
  console.log(`${project}: ${before.sha.slice(0, 8)} → ${after.sha.slice(0, 8)} → ${before.sha.slice(0, 8)} → ${after.sha.slice(0, 8)}`);
  for (const v of [before, after]) await compose(v, ['build']);
  if (before.forgets) await compose(before, ['run', '--rm', '--no-deps', '--user', '0', '--entrypoint', 'chown', 'qcmev-backend', '-R', 'app:app', '/var/lib/qcmev']);

  const serve = (v) => compose(v, ['up', '--detach', '--no-build', '--wait', '--wait-timeout', '180']);
  const served = async (v) => {
    const [api, site] = [await ok('GET', '/health/ready'), await (await fetch(`${web}/api/release`)).json()];
    check(`${v.name}: both containers serve ${v.sha.slice(0, 8)}`, api.release === v.sha && JSON.stringify(site).includes(v.sha), `${api.release} ${JSON.stringify(site)}`);
  };
  await serve(before);
  await served(before);
  await openShop();
  await issueEach(before);
  const register = rush();
  register.done.catch(() => undefined); // read at the end

  for (const [v, what] of [[after, 'update'], [before, 'rollback'], [after, 'update again']]) {
    const running = v === after ? before : after;
    await sleep(3_000);
    register.wait();
    await openUnused(running);
    const since = Date.now();
    await compose(running, ['stop', 'frontend', 'qcmev-backend']);
    const stopped = (Date.now() - since) / 1000;
    await serve(v);
    await sleep(1_500);
    console.log(`\n${what}: ${running.name} stopped in ${stopped.toFixed(1)} s; the register waited ${(register.wait() / 1000).toFixed(1)} s at most`);
    if (running === after) check('after: it stops without delay, whatever connections are open', stopped < 15, `${stopped.toFixed(1)} s`);
    await served(v);
    check(`${v.name}: the session that was open still is, and a new sign-in works`, (await request('GET', '/auth/me', undefined, shop.token)).status === 200 && (await request('POST', '/auth/login', shop.admin)).status < 300);
    const [altered, reworded] = [[], new Map()];
    for (const d of shop.documents) {
      const text = await said(d.id);
      if ((await facts(d.id)) !== d.facts || (d.by === v.name && text.join('\n') !== d.text.join('\n'))) altered.push(`${d.by} ${d.kind} ${d.id}`);
      else if (text.join('\n') !== d.text.join('\n')) reworded.set(`${d.by} ${d.kind}`, [...d.text.filter((l) => !text.includes(l)).map((l) => `- ${l.trim()}`), ...text.filter((l) => !d.text.includes(l)).map((l) => `+ ${l.trim()}`)]);
    }
    check(`${v.name}: the ${shop.documents.length} documents already issued are unchanged, and those it issued itself read the same`, !altered.length, altered.join(', '));
    // A version may lay out a document of the other one in its own words. Shown, for the person who decides to read them.
    for (const [kind, lines] of reworded) console.log(`      laid out differently by "${v.name}", ${kind}: ${lines.join(' | ')}`);
    await issueEach(v);
  }

  await register.stop();

  const burst = Array.from({ length: 30 }, (_, i) => request('POST', '/transactions', { deviceId: shop.device, items: [item(`Arrêt ${i + 1}`, 1000)], paymentMode: 'ARG', serviceType: 'CMP' }, shop.token).then((r) => r.status, () => 0));
  await sleep(400);
  await compose(after, ['stop', 'qcmev-backend']);
  const answered = (await Promise.all(burst)).map((status, i) => (status === 201 ? `Arrêt ${i + 1}` : null)).filter(Boolean);
  const issued = (await sql(after, `SELECT "description" FROM "TransactionItem" WHERE "description" LIKE 'Arrêt %'`)).split('\n').filter(Boolean);
  console.log(`\nstop in the middle of 30 sales: ${issued.length} issued, ${answered.length} answered`);
  check('every sale issued before the stop was answered', issued.length > 0 && issued.every((name) => answered.includes(name)), issued.filter((name) => !answered.includes(name)).join(', '));
  await serve(after);
  await ok('POST', `/devices/${shop.device}/flush-queue`, {}, shop.token);
  const refused = (await sql(after, `SELECT "noTrans" || ' ' || "mevStatus", CASE WHEN "mevErrors"::text LIKE '%NOTRANS-DUP%' THEN 'known' ELSE "mevErrors"::text END FROM "Transaction" WHERE "mevStatus" <> 'ACCEPTED' ORDER BY "deviceSeq"`)).split('\n').filter(Boolean);
  const [total, broken] = (await sql(after, `SELECT count(*), count(*) FILTER (WHERE "deviceSeq" <> n OR (n > 1 AND "previousSignature" <> before)) FROM (SELECT *, row_number() OVER (ORDER BY "deviceSeq") AS n, lag("signature") OVER (ORDER BY "deviceSeq") AS before FROM "Transaction") t`)).split(' ').map(Number);
  const stored = new Map((await sql(after, `SELECT replace("description", ' ', '_'), count(*) FROM "TransactionItem" WHERE "description" LIKE 'Commande %' GROUP BY 1`)).split('\n').map((l) => l.split(' ')));
  const twice = [...stored].filter(([, n]) => n !== '1');
  console.log(`\n${register.sales.length} sales during the rush, ${register.sales.filter((s) => s.tries > 1).length} sent more than once; ${total} transactions in all`);
  check('every sale of the rush is there', register.sales.length > 20 && register.sales.every((s) => stored.has(s.name.replace(' ', '_'))) && stored.size === register.sales.length, `${stored.size} of ${register.sales.length}`);
  // The version before may not finish its sales when it stops, twice here. A sale cut in the middle can be there twice, when this
  // version does not know the key of a request either (D-18); or be known to the simulator, which refuses to record it again.
  const has = (file) => fs.existsSync(path.join(before.dir, 'backend/src', file));
  const cut = has('common/graceful-stop.ts') ? 0 : 2;
  const spared = cut ? ', but for a sale that the version before was sending when it was cut' : '';
  check(`and only once${spared}`, twice.length <= (has('transactions/same-request.ts') ? 0 : cut), JSON.stringify(twice));
  check(`all of them are accepted by MEV-WEB (the simulator)${spared}`, refused.length <= cut && refused.every((t) => t.endsWith(' known')), refused.join(', '));
  check('one signature chain, without a gap', broken === 0, `${broken} broken`);
} catch (e) {
  check('unexpected error', false, e instanceof Error ? e.message : String(e));
  if (after) await compose(after, ['logs', '--tail', '40'], { quiet: false }).catch(() => undefined);
} finally {
  // Only what this run created: its project has a name of its own.
  if (after) await compose(after, ['down', '--remove-orphans']).catch(() => undefined);
  const mine = (...args) => { try { execFileSync('docker', args, { stdio: 'ignore' }); } catch { /* never created */ } };
  for (const volume of ['postgres-data', 'postgres-backups', 'simulator-state']) mine('volume', 'rm', `${project}_${volume}`);
  for (const v of [before, after].filter(Boolean)) {
    mine('image', 'rm', `${project}-backend:${v.name}`, `${project}-frontend:${v.name}`);
    git('worktree', 'remove', '--force', v.dir);
  }
  fs.rmSync(work, { recursive: true, force: true });
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
