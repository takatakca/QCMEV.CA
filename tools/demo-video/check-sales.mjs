#!/usr/bin/env node
/**
 * Browser check of the Transactions page, against a running stack (SIMULATOR): more sales than one page holds, found again
 * by item, number, amount and period; a sale opened and the same list on the way back; totals and the CSV file for a
 * manager, neither for a cashier; cards instead of a table where there is no room for one.
 *
 *   node tools/demo-video/check-sales.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 *
 * Every run registers a new fictitious restaurant and makes about sixty simulated sales.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const demo = JSON.parse(fs.readFileSync(process.argv[2] ?? path.join(process.env.QCMEV_DEMO_DIR ?? '', 'demo.json'), 'utf8'));
const web = demo.web.replace(/\/$/, '');
const out = process.argv[3] ?? fs.mkdtempSync(path.join(os.tmpdir(), 'qcmev-sales-'));
fs.mkdirSync(out, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); };
const shot = (page, n) => page.screenshot({ path: path.join(out, `sales-${n}.png`), fullPage: true });
const visible = async (locator) => { try { await locator.first().waitFor({ state: 'visible', timeout: 10_000 }); return true; } catch { return false; } };
let onScreen; // the last page opened, for the picture of a failed wait
/** Waits until `read()` gives `wanted` (the page answers after the typing stops and the API has replied). */
async function becomes(read, wanted) {
  let last;
  for (const end = Date.now() + 12_000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
    last = await read().catch(() => undefined);
    if (JSON.stringify(last) === JSON.stringify(wanted)) return true;
  }
  console.log(`      got ${JSON.stringify(last)}, wanted ${JSON.stringify(wanted)}`);
  if (onScreen) await shot(onScreen, 'failed');
  return false;
}

/** Through the dashboard's own address; waits when a per-minute limit is reached (the other checks share it). */
async function api(method, p, body, token) {
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`${web}/api${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.status !== 429) {
      const text = await r.text();
      if (r.status >= 300) throw new Error(`${method} ${p} → ${r.status}: ${text.slice(0, 200)}`);
      return text ? JSON.parse(text) : null;
    }
    await new Promise((resolve) => setTimeout(resolve, i < 3 ? 1_200 : 12_000));
  }
  throw new Error(`${method} ${p}: still limited`);
}

const id = crypto.randomBytes(3).toString('hex');
const money = (cents) => (cents / 100).toLocaleString('fr-CA', { style: 'currency', currency: 'CAD' });
const plain = (s) => s.replace(/[\u00a0\u202f]/g, ' ').trim();

const browser = await chromium.launch();
try {
  // A restaurant with a certified register, a cashier, and sixty documents.
  const password = `Essai-${crypto.randomBytes(8).toString('hex')}`;
  await api('POST', '/operators/register', { name: `Restaurant Ventes ${id} (données fictives)`, neq: String(crypto.randomInt(1_000_000_000, 9_999_999_999)), noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001', adminUsername: `patron-${id}`, adminPassword: password, adminFirstName: 'Patronne', adminLastName: 'Essai' });
  const boss = await api('POST', '/auth/login', { username: `patron-${id}`, password });
  const token = boss.accessToken;
  const device = await api('POST', '/devices', { serialNumber: `VENTES-${id.toUpperCase()}`, name: 'Caisse essai', fileNumber: 'ER0001', authorizationCode: 'ABCD-1234' }, token);
  await api('POST', `/devices/${device.id}/certificate`, {}, token);
  await api('POST', '/operators/users', { username: `caisse-${id}`, password, firstName: 'Hélène', lastName: 'Roy' }, token);
  const first = await api('POST', '/auth/login', { username: `caisse-${id}`, password });
  const cashier = await api('PUT', '/auth/password', { currentPassword: password, newPassword: `${password}-2` }, first.accessToken);
  const sell = (description, unitPriceCents, by = token, extra = {}) => api('POST', '/transactions', { deviceId: device.id, items: [{ description, quantity: '1', unitPriceCents, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP', ...extra }, by);
  const special = await sell('Poutine aux trois fromages', 1733, token, { tipCents: 250 });
  await api('POST', `/transactions/${special.id}/cancel`, {}, token);
  await sell('Café filtre', 275, cashier.accessToken, { paymentMode: 'DEB' });
  await sell('Table 12', 4200, token, { documentKind: 'ADDITION', paymentMode: 'AUC' });
  for (let i = 1; i <= 56; i++) await sell(`Repas du midi ${i}`, 1000 + i);
  const expected = await api('GET', '/transactions/search', undefined, token);
  check('sixty documents are issued', expected.total === 60, String(expected.total));

  const signedIn = async (session, options) => {
    const context = await browser.newContext({ locale: 'fr-CA', acceptDownloads: true, ...options });
    context.on('response', (r) => { if (r.status() >= 400) console.log(`      ${r.status()} ${r.request().method()} ${r.url()}`); });
    await context.addInitScript(([t, u]) => { localStorage.setItem('takatak_token', t); localStorage.setItem('takatak_user', u); }, [session.accessToken, JSON.stringify(session.user)]);
    return (onScreen = await context.newPage());
  };
  const p = await signedIn(boss, { viewport: { width: 1280, height: 900 } });
  const rows = p.getByTestId('sale');
  /** Does something that starts one search, and waits for its answer on the screen. */
  const search = async (action) => {
    await new Promise((r) => setTimeout(r, 100)); // the API takes ten requests a second from one address
    const answer = p.waitForResponse((r) => r.url().includes('/api/transactions/search'), { timeout: 10_000 });
    await action();
    await answer;
    await p.locator('[aria-busy="true"]').waitFor({ state: 'detached', timeout: 5_000 });
  };
  const count = (page = p) => page.getByRole('navigation', { name: 'Pages' }).locator('span').first().innerText({ timeout: 500 }).then(plain);

  // 1. The list, page by page.
  await p.goto(`${web}/transactions`);
  check('fifty at a time, the newest first', await becomes(() => rows.count(), 50) && (await count()) === '1 à 50 sur 60' && (await rows.first().innerText()).includes('Repas du midi 56'));
  check('states are in words, not in codes', await rows.first().getByText('Acceptée').isVisible() && !/ACCEPTED|RFER|ARG\b/.test(await p.locator('main').innerText()));
  await shot(p, '1-list');
  await search(() => p.getByRole('button', { name: 'Suivantes' }).click());
  check('the second page has the other ten, down to the first sale', await becomes(() => rows.count(), 10) && (await count()) === '51 à 60 sur 60' && (await rows.last().innerText()).includes('Poutine aux trois fromages'));
  check('no page after the last', await p.getByRole('button', { name: 'Suivantes' }).isDisabled());

  // 2. Finding a sale.
  const box = p.getByLabel('Chercher');
  await search(() => box.pressSequentially('poutine aux trois', { delay: 15 }));
  check('by item, whatever the capitals: the sale and its refund', await becomes(count, '1 à 2 sur 2'));
  check('a refund names the invoice it refunds', await rows.first().getByText(`(no ${special.noTrans})`).isVisible() && await rows.first().getByText('Note de crédit').isVisible());
  check('the refunded sale says so', await rows.last().getByText('Remboursée').isVisible());
  check('the address keeps the search', new URL(p.url()).searchParams.get('recherche') === 'poutine aux trois' && !new URL(p.url()).searchParams.has('page'), p.url());
  await rows.last().getByRole('link').click();
  await p.waitForURL(new RegExp(`/transactions/${special.id}$`), { timeout: 15_000 });
  check('the sale opens, with its number, its time and its state in words', await visible(p.getByRole('heading', { name: new RegExp(`^Facture ${special.noTrans} · `) })) && await p.getByText('Acceptée').isVisible());
  await shot(p, '2-sale');
  await search(() => p.getByRole('link', { name: '← Retour aux transactions' }).click());
  check('on the way back, the same search', await becomes(count, '1 à 2 sur 2') && (await p.getByLabel('Chercher').inputValue()) === 'poutine aux trois');
  await rows.first().click({ position: { x: 300, y: 10 } });
  await p.waitForURL(/\/transactions\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  check('a click anywhere on the line opens it', true);
  await search(() => p.goBack());
  check('and so does the browser’s own « back »', await becomes(count, '1 à 2 sur 2'));
  const amount = (special.totalCents / 100).toFixed(2).replace('.', ',');
  await search(() => p.getByLabel('Chercher').fill(`${amount} $`));
  check(`by amount, as written on the invoice (${amount} $)`, await becomes(count, '1 à 2 sur 2'));
  await search(() => p.getByLabel('Chercher').fill('rien de tel'));
  check('nothing found: said plainly', await visible(p.getByText('Aucune transaction ne correspond')));
  await search(() => p.getByRole('button', { name: 'Effacer les filtres' }).first().click());
  check('« Effacer les filtres » shows everything again', await becomes(count, '1 à 50 sur 60') && (await p.getByLabel('Chercher').inputValue()) === '' && new URL(p.url()).search === '');

  // 3. Filters and totals.
  const total = async (name) => plain(await p.getByTestId('sales-totals').locator('div', { has: p.locator('dt', { hasText: name }) }).last().locator('dd').innerText());
  const t = expected.totals;
  check('totals: sales minus refunds, the addition left out', (await total('Ventes (58)')) === plain(money(t.salesCents)) && (await total('Notes de crédit (1)')) === plain(money(t.creditNotesCents)) && (await total('Total avec taxes')) === plain(money(t.totalCents)));
  await search(() => p.getByLabel('Document', { exact: true }).selectOption({ label: 'Additions, estimations, soumissions' }));
  check('by kind of document', await becomes(count, '1 à 1 sur 1') && await rows.first().getByText('Addition').isVisible());
  await search(() => p.getByLabel('Document', { exact: true }).selectOption({ label: 'Tous les documents' }));
  await search(() => p.getByLabel('Vendu par').selectOption({ label: 'Hélène Roy' }));
  check('by person', await becomes(count, '1 à 1 sur 1') && await rows.first().getByText('Café filtre').isVisible());
  await search(() => p.getByLabel('Vendu par').selectOption(''));
  await search(() => p.getByLabel('État au MEV-WEB').selectOption({ label: 'Refusées' }));
  check('by state: none refused', await visible(p.getByText('Aucune transaction ne correspond')));
  await search(() => p.getByLabel('État au MEV-WEB').selectOption(''));
  await search(() => p.getByLabel('Période').selectOption({ label: 'Hier' }));
  check('yesterday: nothing', await visible(p.getByText('Aucune transaction ne correspond')));
  await search(() => p.getByLabel('Période').selectOption({ label: 'Dates choisies' }));
  await p.getByLabel('Au (compris)').fill('2020-01-01');
  check('two dates the wrong way round: said, and nothing asked', await visible(p.getByText('La première date doit venir avant la deuxième.')));

  // 4. The file.
  await search(() => p.getByRole('button', { name: 'Effacer les filtres' }).first().click());
  const exportButton = p.getByRole('button', { name: 'Exporter (CSV)' });
  check('no export without a period, and why', await exportButton.isDisabled() && await p.getByText("Pour exporter, choisissez une période d'un an au plus.").isVisible());
  await search(() => p.getByLabel('Période').selectOption({ label: "Aujourd'hui" }));
  check('today: everything', await becomes(count, '1 à 50 sur 60'));
  const [download] = await Promise.all([p.waitForEvent('download', { timeout: 30_000 }), exportButton.click()]);
  const file = path.join(out, `sales-export-${id}.csv`);
  await download.saveAs(file);
  const csv = fs.readFileSync(file, 'utf8');
  fs.rmSync(file, { force: true });
  const lines = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
  check('the file is named after its period', /^ventes-\d{4}-\d{2}-\d{2}-au-\d{4}-\d{2}-\d{2}\.csv$/.test(download.suggestedFilename()), download.suggestedFilename());
  check('it opens with its accents in a spreadsheet, and holds the whole day', csv.startsWith('\uFEFF') && lines.length === 61 && lines[0].startsWith('Date;Heure;Numéro;Document;'), `${lines.length - 1} documents`);
  check('the refund is negative in it', lines.some((l) => l.includes(`;Note de crédit;oui;non;Poutine aux trois fromages;-17,33;`)));
  await p.reload();
  check('a reload keeps the period', await becomes(() => p.getByLabel('Période').inputValue(), 'today') && await becomes(count, '1 à 50 sur 60'));
  await search(() => p.getByRole('link', { name: 'Transactions', exact: false }).first().click());
  check('« Transactions » in the menu starts again without filters', await becomes(() => p.getByLabel('Période').inputValue(), '') && new URL(p.url()).search === '' && await becomes(count, '1 à 50 sur 60'));

  // 5. The API does not answer: no list, rather than the one of another search.
  await p.route('**/api/transactions/search**', (r) => r.abort());
  await p.getByLabel('Document', { exact: true }).selectOption({ label: 'Notes de crédit' });
  check('a failed search: said, without the previous list or its totals', await visible(p.getByText('Impossible de charger les transactions.')) && (await rows.count()) === 0 && (await p.getByTestId('sales-totals').count()) === 0);
  await p.unroute('**/api/transactions/search**');
  await search(() => p.getByRole('button', { name: 'Réessayer' }).click());
  check('« Réessayer » asks again', await becomes(count, '1 à 1 sur 1') && await rows.first().getByText('Note de crédit').isVisible());
  await search(() => p.getByLabel('Document', { exact: true }).selectOption({ label: 'Tous les documents' }));

  // 6. Less room: cards, nothing cut off.
  await p.setViewportSize({ width: 820, height: 1100 });
  const cards = p.locator('main li.card');
  check('on a tablet: cards instead of the table', await visible(cards) && !(await rows.first().isVisible()));
  check('nothing is wider than the screen', await p.evaluate(() => [...document.querySelectorAll('main, main .overflow-auto')].every((el) => el.scrollWidth <= el.clientWidth + 1)));
  await shot(p, '3-tablet');

  // 7. A cashier.
  const c = await signedIn(cashier, { viewport: { width: 1280, height: 900 } });
  await c.goto(`${web}/transactions`);
  check('a cashier finds the same sales', await becomes(() => count(c), '1 à 50 sur 60'));
  await c.getByText('Caissier · Mon compte').waitFor({ timeout: 8_000 });
  check('without the totals, the file, or who sold what', (await c.getByTestId('sales-totals').count()) === 0 && (await c.getByRole('button', { name: 'Exporter (CSV)' }).count()) === 0 && (await c.getByText('Vendu par').count()) === 0 && !(await c.locator('main').innerText()).includes('Patronne Essai'));
} catch (e) {
  check('unexpected error', false, e instanceof Error ? e.message : String(e));
} finally {
  await browser.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed · screenshots: ${out}`);
process.exit(failed ? 1 : 0);
