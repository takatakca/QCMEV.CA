#!/usr/bin/env node
/**
 * Browser check of the dashboard (frontend/src/pages/index.tsx) and of the urgent banner, against a running stack in
 * SIMULATOR mode: the first steps of a new business (a device added without its details is completed, each device gets its
 * own certificate), a sale that waits and is sent from the dashboard, what a cashier sees, and the urgent cases, in
 * FR/EN/ES and in the width of a phone (beside the menu, which has its own width on every page). The urgent cases (24 hours, 48 hours, an expiry) are the real answer of the API with its dates
 * changed on the way to the page; the rules themselves are checked by backend/test/integration/mev-status.spec.ts.
 * Registers its own business (fictitious data), so it can run on any simulator stack.
 *
 *   node tools/demo-video/check-dashboard.mjs <demo.json with {"web", "api"}> [<screenshots dir>]
 *
 * `api`: the backend itself. The simulator's switch (MEV-WEB unreachable) is not served by the website.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const demo = JSON.parse(fs.readFileSync(process.argv[2] ?? path.join(process.env.QCMEV_DEMO_DIR ?? '', 'demo.json'), 'utf8'));
const web = demo.web.replace(/\/$/, '');
const out = process.argv[3] ?? fs.mkdtempSync(path.join(os.tmpdir(), 'qcmev-dashboard-'));
fs.mkdirSync(out, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? ` — ${detail}` : ''}`); };
const shot = (page, n) => page.screenshot({ path: path.join(out, `dashboard-${n}.png`), fullPage: true });
const visible = async (locator, timeout = 8_000) => { try { await locator.first().waitFor({ state: 'visible', timeout }); return true; } catch { return false; } };
const hex = (n) => crypto.randomBytes(n).toString('hex');
/** A phone screen (390 px) for the page itself, beside the menu (256 px). */
const narrow = { ...devices['iPhone 13'], viewport: { width: 390 + 256, height: 844 } };
delete narrow.defaultBrowserType;
const FULL = { fileNumber: 'ER0000', authorizationCode: 'XXXX-XXXX' };

const browser = await chromium.launch();
let mevDown = async () => undefined;
/** A browser that already knows Takatak MEV: the sign-up pop-up has its own check (check-site.mjs). */
const openPage = async (options) => {
  const context = await browser.newContext(options);
  await context.addInitScript(() => localStorage.setItem('qcmev_registered', '1'));
  return context.newPage();
};
try {
  const setup = await browser.newContext();
  /** Sign-ins are limited to 10 a minute per address, and every check of a stack comes from the same one: wait, then go on. */
  const api = async (method, p, data, token, base = `${web}/api`) => {
    const send = () => setup.request.fetch(`${base}${p}`, { method, data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    let r = await send();
    for (let i = 0; i < 6 && r.status() === 429; i++) { await new Promise((done) => setTimeout(done, 15_000)); r = await send(); }
    if (!r.ok()) throw new Error(`${method} ${p} → ${r.status()} ${await r.text()}`);
    return r.json();
  };
  mevDown = (down) => api('POST', '/mev-simulator/_control', { mevDown: down }, undefined, demo.api);
  const admin = { username: `admin-${hex(4)}`, password: `Adm-${hex(10)}` };
  await api('POST', '/operators/register', { name: `Casse-croûte Essai ${hex(2)}`, address: '1 rue Exemple', city: 'Longueuil', postalCode: 'J4K 1A1', neq: String(crypto.randomInt(1_000_000_000, 9_999_999_999)), noTPS: '000000000RT0001', noTVQ: '0000000000TQ0001', adminUsername: admin.username, adminPassword: admin.password, adminFirstName: 'Ada', adminLastName: 'Essai' });
  const session = await api('POST', '/auth/login', admin);
  const token = session.accessToken;
  /** Signed in without the form: the limit of the sign-in page is shared by every check of the stack. */
  const signIn = async (page, s) => {
    await page.goto(`${web}/login`, { waitUntil: 'networkidle' });
    await page.evaluate(({ accessToken, user }) => { localStorage.setItem('takatak_token', accessToken); localStorage.setItem('takatak_user', JSON.stringify(user)); }, s);
  };
  const addDevice = (name, extra = {}) => api('POST', '/devices', { serialNumber: `SN-${hex(4)}`, name, ...extra }, token);
  const sell = (deviceId) => api('POST', '/transactions', { deviceId, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 1299, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP' }, token);

  // ── First steps ──
  const page = await openPage({ locale: 'fr-CA', viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, session);
  const home = async (p = page) => { await p.goto(`${web}/`, { waitUntil: 'networkidle' }); };
  const states = (p = page) => p.getByTestId('device').evaluateAll((rows) => rows.map((r) => r.dataset.state));
  await home();
  check('a new business is told to add a device, once: in its first steps', await visible(page.getByTestId('step-device').getByRole('link', { name: 'Ajouter une caisse' })) && await page.getByTestId('attention').count() === 0);
  const first = await addDevice('Caisse 1', FULL);
  const second = await addDevice('Terrasse');
  await home();
  check('each device says what it lacks', JSON.stringify(await states()) === JSON.stringify(['noCertificate', 'incomplete']), JSON.stringify(await states()));
  await shot(page, '1-first-steps');
  await page.getByRole('button', { name: 'Compléter (Terrasse)' }).click();
  await page.getByLabel('N° de dossier').fill(FULL.fileNumber);
  await page.getByLabel("Code d'autorisation").fill('trop-court');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  check('a badly typed authorization code is explained', await visible(page.getByText("Le code d'autorisation a la forme XXXX-XXXX.")));
  await page.getByLabel("Code d'autorisation").fill(FULL.authorizationCode.toLowerCase());
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  check('a device added without its details is completed here', await visible(page.getByText('Renseignements enregistrés pour Terrasse.')));
  for (const name of ['Caisse 1', 'Terrasse']) {
    await page.getByRole('button', { name: `Demander le certificat (${name})` }).click();
    check(`${name}: its own certificate, from the dashboard`, await visible(page.getByText(`Certificat reçu pour ${name}.`), 20_000));
  }
  check('nothing left to settle, and both devices are ready; the first steps go on', await page.getByTestId('first-steps').isVisible() && await page.getByTestId('all-good').count() === 0 && JSON.stringify(await states()) === JSON.stringify(['ready', 'ready']) && await page.getByTestId('attention').count() === 0);
  await shot(page, '2-ready');

  // ── The Settings page shows one certificate, and renews that one ──
  await page.goto(`${web}/settings`, { waitUntil: 'networkidle' });
  const asked = page.waitForRequest((r) => /\/devices\/[^/]+\/certificate$/.test(r.url()));
  check('Settings: the certificate shown says whose it is', await visible(page.getByRole('definition').filter({ hasText: /^Terrasse$/ })) && await visible(page.getByText('Actif', { exact: true })));
  await page.getByRole('button', { name: /Renouveler le certificat/ }).click();
  check('Settings: its button renews that one', (await asked).url().includes(second.id) && await visible(page.getByText('Demande de certificat soumise avec succès'), 20_000));
  await page.route('**/api/certificates', async (route) => { const response = await route.fetch(); await route.fulfill({ response, json: (await response.json()).map((c) => ({ ...c, validUntil: new Date(Date.now() - 86_400_000).toISOString() })) }); });
  await page.reload({ waitUntil: 'networkidle' });
  check('Settings: an expired certificate is not « Actif »', await visible(page.getByText('Expiré', { exact: true })) && await page.getByText('Actif', { exact: true }).count() === 0);
  await page.unroute('**/api/certificates');

  // ── A sale that waits ──
  await mevDown(true);
  await sell(first.id);
  await home();
  check('a waiting sale: its count, its 48-hour limit, and nothing alarming yet', await visible(page.getByText('1 vente en attente')) && await visible(page.getByText(/À transmettre avant le .+ à \d+ h \d+/)) && await visible(page.getByTestId('all-good')));
  check('MEV-WEB does not answer: the page says so, and that invoicing goes on', await visible(page.getByText('Ne répond pas')) && await visible(page.getByText('Vous pouvez continuer à facturer')) && await visible(page.getByText('Prêt, hors ligne')));

  /** The real answer of the API, with its dates moved. */
  const hoursAgo = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
  const pretend = async (p, change) => {
    await p.unroute('**/api/operators/mev-status');
    if (change) await p.route('**/api/operators/mev-status', async (route) => { const response = await route.fetch(); const body = await response.json(); change(body); await route.fulfill({ response, json: body }); });
  };
  const device = { id: first.id, name: 'Caisse 1' };
  const waiting30h = (s) => { s.attention = [{ code: 'salesWaiting', level: 'critical', device, count: 1, at: hoursAgo(-18) }]; };
  await pretend(page, waiting30h);
  await home();
  check('after 30 hours it is urgent, with a button', await visible(page.locator('[data-testid="attention-salesWaiting"][data-level="critical"]')) && await visible(page.getByRole('button', { name: 'Envoyer maintenant (Caisse 1)' })));
  await page.getByRole('button', { name: 'Envoyer maintenant (Caisse 1)' }).click();
  check('MEV-WEB still down: the page says it will be tried again', await visible(page.getByText("Le MEV-WEB n'a pas encore pris ces ventes."), 20_000));
  await shot(page, '3-waiting');
  await mevDown(false);
  await pretend(page, null);
  const sent = page.waitForResponse((r) => r.url().includes('/flush-queue'));
  await page.getByRole('button', { name: 'Envoyer maintenant (Caisse 1)' }).click();
  check('MEV-WEB back: the sale goes out from the dashboard', (await (await sent).json()).pendingCount === 0 && await visible(page.getByText('Caisse 1 : les ventes en attente sont transmises.'), 20_000) && await visible(page.getByText('Tout est transmis.')));

  // ── The banner of the other pages ──
  const late = (s) => { s.attention = [{ code: 'salesOverdue', level: 'critical', device, count: 2, at: hoursAgo(3) }, { code: 'certificateExpired', level: 'critical', device: { id: 'x', name: 'Terrasse' }, at: hoursAgo(30) }, { code: 'salesRefused', level: 'warning', device, count: 1, at: hoursAgo(90) }]; s.devices[1].state = 'certificateExpired'; };
  await page.goto(`${web}/settings`, { waitUntil: 'networkidle' });
  check('no banner when nothing is urgent', await page.getByTestId('urgent-banner').count() === 0);
  await pretend(page, late);
  await page.goto(`${web}/settings`, { waitUntil: 'networkidle' });
  const banner = page.getByTestId('urgent-banner');
  check('every page shows the most urgent thing, and how many others', await visible(banner.getByText(/Caisse 1 : 2 ventes ne sont toujours pas transmises au MEV-WEB/)) && await visible(banner.getByText('(et 1 autre point urgent)')));
  await shot(page, '4-banner');
  await banner.getByRole('link', { name: 'Voir quoi faire' }).click();
  await page.waitForURL(`${web}/`);
  check('its link opens the list, most urgent first, without a second banner', await visible(page.getByTestId('attention')) && JSON.stringify(await page.getByTestId('attention').getByRole('listitem').evaluateAll((l) => l.map((x) => x.dataset.testid))) === JSON.stringify(['attention-salesOverdue', 'attention-certificateExpired', 'attention-salesRefused']) && await banner.count() === 0);
  check('the refused sales have their link', (await page.getByRole('link', { name: 'Voir les ventes refusées' }).getAttribute('href')) === '/transactions?etat=TO_SETTLE');
  await shot(page, '5-urgent');
  for (const [language, words] of [['en', ['To do', 'Caisse 1: 2 sales have still not been sent to MEV-WEB.', 'Renew the certificate', 'Certificate expired']], ['es', ['Por resolver', 'Caisse 1: 2 ventas siguen sin transmitirse al MEV-WEB.', 'Renovar el certificado', 'Certificado vencido']]]) {
    await page.getByTestId('language-switcher').getByRole('button', { name: language, exact: true }).click();
    const seen = await Promise.all(words.map((w) => visible(page.getByText(w))));
    check(`the whole dashboard in ${language === 'en' ? 'English' : 'Spanish'}`, seen.every(Boolean) && !/vente|facturer|Appareils prêts/.test(await page.getByRole('main').innerText()), JSON.stringify(words.filter((_, i) => !seen[i])));
    await shot(page, `6-${language}`);
  }
  check('no error on the page', errors.length === 0, errors.join(' | '));

  // ── A cashier, in the width of a phone ──
  const cashier = { username: `caisse-${hex(4)}`, password: `Cai-${hex(10)}` };
  const temporary = `Tmp-${hex(10)}`;
  await api('POST', '/operators/users', { username: cashier.username, password: temporary, firstName: 'Léa', lastName: 'Essai', role: 'CASHIER' }, token);
  const firstSession = await api('POST', '/auth/login', { username: cashier.username, password: temporary });
  const mobile = await openPage({ ...narrow, locale: 'fr-CA' });
  let calls = 0;
  mobile.on('request', (r) => { if (r.url().includes('/mev-status')) calls += 1; });
  await signIn(mobile, firstSession);
  await mobile.goto(`${web}/account`, { waitUntil: 'networkidle' });
  check('with a temporary password the banner asks nothing', calls === 0 && await visible(mobile.getByText('Choisissez votre mot de passe')), String(calls));
  const own = await api('PUT', '/auth/password', { currentPassword: temporary, newPassword: cashier.password }, firstSession.accessToken);
  await signIn(mobile, own);
  await pretend(mobile, late);
  await home(mobile);
  const expired = mobile.getByTestId('attention-certificateExpired');
  check('a cashier is told to warn the manager, without a button that would be refused', await visible(expired.getByText('Prévenez votre gérant.')) && await expired.getByRole('button').count() === 0);
  check('a cashier can send the waiting sales', await visible(mobile.getByRole('button', { name: 'Envoyer maintenant (Caisse 1)' })));
  const wide = await mobile.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.textContent.slice(0, 40)));
  check('in the width of a phone, nothing sticks out: texts, buttons, cards', wide.length === 0, JSON.stringify(wide.slice(0, 5)));
  await shot(mobile, '7-phone');
} catch (e) {
  check('no unexpected error', false, e instanceof Error ? e.stack : String(e));
} finally {
  await mevDown(false).catch(() => undefined);
  await browser.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed} passed, ${failed} failed · screenshots: ${out}`);
process.exit(failed ? 1 : 0);
