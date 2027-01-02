#!/usr/bin/env node
/**
 * Browser check of closing accounts (docs/FERMETURE-ET-CONSERVATION.md), against a running stack in SIMULATOR mode:
 *   closing someone's account from the team page (their open session ends, the account reopens when the access is given
 *   back), activity log (who did what, by person, page by page), closure of the business account (what stands in the way,
 *   confirmation, read only) and its reopening; FR/EN/ES. Passwords, roles and access: check-team.mjs.
 * Registers its own business (fictitious data), so it can run on any simulator stack.
 *
 *   node tools/demo-video/check-closure.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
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
const out = process.argv[3] ?? fs.mkdtempSync(path.join(os.tmpdir(), 'qcmev-closure-'));
fs.mkdirSync(out, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? ` — ${detail}` : ''}`); };
const shotOf = (locator, n) => locator.screenshot({ path: path.join(out, `closure-${n}.png`) });
const shot = (page, n) => page.screenshot({ path: path.join(out, `closure-${n}.png`), fullPage: true });
const visible = async (locator, timeout = 8_000) => { try { await locator.first().waitFor({ state: 'visible', timeout }); return true; } catch { return false; } };
const gone = async (locator) => { try { await locator.first().waitFor({ state: 'detached', timeout: 8_000 }); return true; } catch { return false; } };
const hex = (n) => crypto.randomBytes(n).toString('hex');
const phone = { ...devices['iPhone 13'] };
delete phone.defaultBrowserType;

const browser = await chromium.launch();
/** A browser that already knows Takatak MEV: the sign-up pop-up has its own check (check-site.mjs). */
const openPage = async (options) => {
  const context = await browser.newContext(options);
  await context.addInitScript(() => localStorage.setItem('qcmev_registered', '1'));
  return context.newPage();
};
const desktop = { viewport: { width: 1280, height: 900 } };
try {
  // ── A business of its own, with one certified device and a manager ──
  const setup = await browser.newContext();
  /** Sign-ins are limited to 10 a minute per address, and every check of a stack comes from the same one: wait, then go on. */
  const api = async (method, p, data, token) => {
    const send = () => setup.request.fetch(`${web}/api${p}`, { method, data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    let r = await send();
    for (let i = 0; i < 6 && r.status() === 429; i++) { await new Promise((done) => setTimeout(done, 15_000)); r = await send(); }
    if (!r.ok()) throw new Error(`${method} ${p} → ${r.status()} ${await r.text()}`);
    return r.json();
  };
  const business = `Casse-croûte Essai ${hex(2)}`;
  const admin = { username: `admin-${hex(4)}`, password: `Adm-${hex(10)}` };
  const manager = { username: `gerant-${hex(4)}`, password: `Ger-${hex(10)}` };
  const cashier = { username: `caisse-${hex(4)}`, password: `Cai-${hex(10)}` };
  await api('POST', '/operators/register', { name: business, neq: String(crypto.randomInt(1_000_000_000, 9_999_999_999)), noTPS: '000000000RT0001', noTVQ: '0000000000TQ0001', adminUsername: admin.username, adminPassword: admin.password, adminFirstName: 'Ada', adminLastName: 'Essai' });
  const token = (await api('POST', '/auth/login', admin)).accessToken;
  const device = await api('POST', '/devices', { serialNumber: `SN-${hex(4)}`, name: 'Caisse 1', fileNumber: 'ER0000', authorizationCode: 'XXXX-XXXX' }, token);
  await api('POST', `/devices/${device.id}/certificate`, {}, token);
  /** Someone who has already chosen their own password. */
  const hire = async (who, firstName, lastName, role) => {
    const temporary = `Tmp-${hex(10)}`;
    const { id } = await api('POST', '/operators/users', { username: who.username, password: temporary, firstName, lastName, role }, token);
    const first = await api('POST', '/auth/login', { username: who.username, password: temporary });
    await api('PUT', '/auth/password', { currentPassword: temporary, newPassword: who.password }, first.accessToken);
    return id;
  };
  await hire(manager, 'Maude', 'Gagnon', 'MANAGER');
  const cashierId = await hire(cashier, 'Jean', 'Tremblay', 'CASHIER');

  const signIn = async (page, who, labels) => {
    await page.goto(`${web}/login`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: labels.submit }).waitFor({ timeout: 10_000 });
    await page.getByLabel(labels.username).fill(who.username);
    await page.getByLabel(labels.password).fill(who.password);
    await page.getByRole('button', { name: labels.submit }).click();
    for (let i = 0; i < 6 && await visible(page.getByText(labels.tooMany), 1_500); i++) {
      await page.waitForTimeout(15_000);
      await page.getByRole('button', { name: labels.submit }).click();
    }
  };
  const FR = { submit: 'Se connecter', username: "Nom d'utilisateur", password: 'Mot de passe', tooMany: "Trop d'essais." };
  const ES = { submit: 'Iniciar sesión', username: 'Nombre de usuario', password: 'Contraseña', tooMany: 'Demasiados intentos.' };

  // ── 1. A cashier is signed in, in Spanish ──
  const d = await openPage({ locale: 'es-ES', ...desktop });
  await signIn(d, { username: cashier.username, password: 'no-es-la-buena' }, ES);
  await d.getByText('Credenciales no válidas').waitFor({ timeout: 8_000 });
  await signIn(d, cashier, ES);
  await d.waitForURL(`${web}/`);
  const menu = d.getByRole('navigation');
  await menu.getByRole('link', { name: /Nueva venta/ }).waitFor();
  check('a cashier is not offered the activity log', (await menu.getByRole('link', { name: /Registro de actividad/ }).count()) === 0);
  await d.goto(`${web}/activity`);
  check('the activity log is reserved', await visible(d.getByText('El registro está reservado a los gerentes y administradores.')) && (await d.getByTestId('activity').count()) === 0);
  await d.goto(`${web}/`, { waitUntil: 'networkidle' });

  // ── 2. The administrator closes their account from the team page ──
  const a = await openPage({ locale: 'fr-CA', ...desktop });
  await signIn(a, admin, FR);
  await a.waitForURL(`${web}/`);
  await a.getByRole('navigation').getByRole('link', { name: /Équipe/ }).click();
  const person = a.locator(`[data-testid="team-person"][data-username="${cashier.username}"]`);
  await person.waitFor();
  check('closing is offered only once the access is removed', (await person.getByRole('button', { name: 'Fermer le compte' }).count()) === 0);
  await person.getByRole('button', { name: "Retirer l'accès" }).click();
  await person.getByRole('button', { name: "Oui, retirer l'accès" }).click();
  await person.getByRole('button', { name: 'Fermer le compte' }).click();
  check('the consequences are explained first', await visible(person.getByText('la durée de conservation de ses renseignements commence')));
  await person.getByRole('button', { name: 'Oui, fermer le compte' }).click();
  check('the account is closed, and dated', await visible(a.getByText('Compte de Jean Tremblay fermé.')) && await visible(person.getByText(/Compte fermé le \d/)));
  await shot(a, '0-team-closed-fr');
  await d.getByRole('navigation').getByRole('link', { name: /Transacciones/ }).click();
  await d.waitForURL(`${web}/login`, { timeout: 10_000 });
  check('the open session of a closed account ends at the next gesture', true);
  await person.getByRole('button', { name: "Rendre l'accès" }).click();
  check('giving the access back reopens the account', await visible(a.getByText(/Accès rendu à Jean Tremblay/)) && await person.getByText(/Compte fermé le/).waitFor({ state: 'detached', timeout: 10_000 }).then(() => true, () => false)); // the list is read again after the message
  await api('POST', `/operators/users/${cashierId}/close`, {}, token);

  // ── 3. The activity log ──
  await a.getByRole('navigation').getByRole('link', { name: /Journal d'activité/ }).click();
  await a.waitForURL(`${web}/activity`);
  const log = a.getByTestId('activity');
  const entry = (...texts) => texts.reduce((row, text) => row.filter({ hasText: text }), log.getByRole('row'));
  check('the log says who did what, and to whom, in French', await visible(entry('Compte fermé', 'Ada Essai', 'Jean Tremblay')) && await visible(entry('Accès retiré', 'Ada Essai', 'Jean Tremblay')));
  check('what the system told MEV-WEB is not attributed to the person', await visible(entry('Retiré du MEV-WEB', 'automatique', 'Jean Tremblay')));
  check('page title and noindex', (await a.title()) === "Journal d'activité · Takatak MEV" && (await a.locator('meta[name="robots"]').getAttribute('content')) === 'noindex, nofollow', await a.title());
  await shot(a, '1-activity-fr');
  await a.getByLabel('Personne').selectOption({ label: 'Jean Tremblay' });
  await entry('Mot de passe refusé', 'Jean Tremblay').waitFor({ timeout: 8_000 });
  check('by person: only what they did, or what was done to them', (await log.getByRole('row').filter({ hasNotText: 'Jean Tremblay' }).count()) === 1); // the header
  await a.getByLabel('Personne').selectOption({ label: 'Tout le monde' });
  await entry('Certificat demandé').or(entry('Vente')).or(entry('Compte fermé')).first().waitFor();
  for (let i = 0; i < 12; i++) await api('GET', '/privacy/export', undefined, token).catch(() => undefined); // more entries than one page holds
  await a.reload();
  await entry('Compte fermé').or(entry('Réglage modifié')).first().waitFor();
  const before = await log.getByRole('row').count();
  await log.getByRole('button', { name: 'Afficher la suite' }).click();
  await a.waitForFunction((n) => document.querySelectorAll('[data-testid="activity"] tr').length > n, before, { timeout: 8_000 });
  check('the log is read page by page', (await log.getByRole('row').count()) > before);
  await a.getByTestId('language-switcher').getByRole('button', { name: 'en', exact: true }).click();
  check('the page is translated into English', await visible(a.getByRole('heading', { name: 'Activity log' })) && await visible(entry('Account closed', 'Jean Tremblay')));
  await a.getByTestId('language-switcher').getByRole('button', { name: 'fr', exact: true }).click();

  // ── 4. Closing the business account ──
  const g = await openPage({ locale: 'fr-CA', ...desktop });
  await signIn(g, manager, FR);
  await g.waitForURL(`${web}/`);
  await g.getByRole('navigation').getByRole('link', { name: /Paramètres/ }).click();
  await g.getByRole('heading', { name: 'Paramètres' }).waitFor();
  check('a manager is not offered the closure', (await g.getByTestId('business-closure').count()) === 0);
  await a.getByRole('navigation').getByRole('link', { name: /Paramètres/ }).click();
  const closure = a.getByTestId('business-closure');
  await closure.getByRole('button', { name: 'Préparer la fermeture...' }).click();
  const blockers = closure.getByTestId('closure-blockers');
  check('the certificate still active stands in the way', await visible(blockers.getByText("L'appareil Caisse 1 a encore un certificat actif.")) && (await closure.getByRole('button', { name: "Fermer le compte de l'entreprise" }).count()) === 0);
  await shotOf(closure, '2-closure-blocked-fr');
  await blockers.getByRole('button', { name: 'Désactiver ce certificat' }).click();
  check('deactivating it is explained and confirmed', await visible(blockers.getByText('Cet appareil ne pourra plus produire de factures.')));
  await blockers.getByRole('button', { name: 'Oui, le désactiver' }).click();
  check('once it is deactivated, the closure can be confirmed', await visible(closure.getByLabel(`Pour confirmer, écrivez le nom de l'entreprise : ${business}`)));
  const confirm = async (name, password) => {
    await closure.getByLabel(/Pour confirmer/).fill(name);
    await closure.getByLabel('Votre mot de passe').fill(password);
    await closure.getByRole('button', { name: "Fermer le compte de l'entreprise" }).click();
  };
  await shotOf(closure, '2b-closure-confirm-fr');
  await confirm('Un autre resto', admin.password);
  check('another name is refused', await visible(closure.getByText("Le nom écrit n'est pas celui de l'entreprise.")));
  await confirm(business, 'pas-le-bon-mot');
  check('a wrong password is refused', await visible(closure.getByText("Le mot de passe actuel n'est pas le bon.")));
  await confirm(business, admin.password);
  check('the business account is closed: banner on every page', await visible(a.getByTestId('closed-banner')) && await visible(closure.getByText("Le compte de l'entreprise est fermé", { exact: true })));
  await shot(a, '3-closed-fr');
  await a.getByRole('navigation').getByRole('link', { name: /Journal d'activité/ }).click();
  check('closed: the admin can still read, and the closure is in the log', await visible(entry("Compte de l'entreprise fermé", 'Ada Essai')) && await visible(a.getByTestId('closed-banner')));
  await a.getByRole('navigation').getByRole('link', { name: /Équipe/ }).click();
  await person.waitFor();
  check('closed: the team can be read, not changed', (await a.getByRole('main').getByRole('button').count()) === 0);
  await g.getByRole('navigation').getByRole('link', { name: /Transactions/ }).click();
  await g.waitForURL(`${web}/login`, { timeout: 10_000 });
  await signIn(g, manager, FR);
  check('closed: a manager is out, and told why', await visible(g.getByText("Le compte de l'entreprise est fermé. Seuls ses administrateurs peuvent encore le consulter.")));

  await a.getByRole('navigation').getByRole('link', { name: /Paramètres/ }).click();
  await closure.getByLabel('Votre mot de passe').fill(admin.password);
  await closure.getByRole('button', { name: 'Rouvrir le compte' }).click();
  check('reopened: the banner is gone', await gone(a.getByTestId('closed-banner')) && await visible(closure.getByRole('button', { name: 'Préparer la fermeture...' })));
  await signIn(g, manager, FR);
  await g.waitForURL(`${web}/`);
  check('reopened: the manager is back', true);
} catch (e) {
  check('unexpected error', false, (e instanceof Error ? e.message : String(e)).slice(0, 400));
} finally {
  await browser.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed · screenshots: ${out}`);
process.exit(failed ? 1 : 0);
