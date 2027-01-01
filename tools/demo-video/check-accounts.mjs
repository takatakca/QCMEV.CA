#!/usr/bin/env node
/**
 * Browser check of the accounts (docs/COMPTES.md), against a running stack in SIMULATOR mode:
 *   team page, temporary password and its forced change, menu by role, access cut while the person is signed in, closure
 *   and reopening of an account, activity log, closure of the business account (read only) and its reopening; FR/EN/ES.
 * Registers its own business (fictitious data), so it can run on any simulator stack.
 *
 *   node tools/demo-video/check-accounts.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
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
const out = process.argv[3] ?? fs.mkdtempSync(path.join(os.tmpdir(), 'qcmev-accounts-'));
fs.mkdirSync(out, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? ` — ${detail}` : ''}`); };
const shot = (page, n) => page.screenshot({ path: path.join(out, `accounts-${n}.png`), fullPage: true });
const visible = async (locator) => { try { await locator.first().waitFor({ state: 'visible', timeout: 8_000 }); return true; } catch { return false; } };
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
  const api = async (method, p, data, token) => {
    const r = await setup.request.fetch(`${web}/api${p}`, { method, data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!r.ok()) throw new Error(`${method} ${p} → ${r.status()} ${await r.text()}`);
    return r.json();
  };
  const business = `Casse-croûte Essai ${hex(2)}`;
  const admin = { username: `admin-${hex(4)}`, password: `Adm-${hex(10)}` };
  const manager = { username: `gerant-${hex(4)}`, password: `Ger-${hex(10)}` };
  const cashier = `caisse-${hex(4)}`;
  await api('POST', '/operators/register', { name: business, neq: String(crypto.randomInt(1_000_000_000, 9_999_999_999)), noTPS: '000000000RT0001', noTVQ: '0000000000TQ0001', adminUsername: admin.username, adminPassword: admin.password, adminFirstName: 'Ada', adminLastName: 'Essai' });
  const token = (await api('POST', '/auth/login', admin)).accessToken;
  const device = await api('POST', '/devices', { serialNumber: `SN-${hex(4)}`, name: 'Caisse 1', fileNumber: 'ER0000', authorizationCode: 'XXXX-XXXX' }, token);
  await api('POST', `/devices/${device.id}/certificate`, {}, token);
  await api('POST', '/operators/users', { ...manager, firstName: 'Maude', lastName: 'Gagnon', role: 'MANAGER' }, token);

  // ── 1. The administrator, in French ──
  const a = await openPage({ locale: 'fr-CA', ...desktop });
  const signIn = async (page, who, labels) => {
    await page.goto(`${web}/login`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: labels.submit }).waitFor({ timeout: 10_000 });
    await page.getByLabel(labels.username).fill(who.username);
    await page.getByLabel(labels.password).fill(who.password);
    await page.getByRole('button', { name: labels.submit }).click();
  };
  const FR = { submit: 'Se connecter', username: "Nom d'utilisateur", password: 'Mot de passe' };
  const ES = { submit: 'Iniciar sesión', username: 'Nombre de usuario', password: 'Contraseña' };
  await signIn(a, admin, FR);
  await a.waitForURL(`${web}/`);
  await a.getByRole('navigation').getByRole('link', { name: /Équipe/ }).click();
  await a.waitForURL(`${web}/staff`);
  const row = (page, username) => page.locator(`[data-testid="staff-list"] li[data-username="${username}"]`);
  check('the team page lists the accounts, in French', await visible(a.getByRole('heading', { name: 'Équipe' })) && await visible(row(a, manager.username)) && await visible(row(a, admin.username)));
  check('page title and noindex', (await a.title()) === 'Équipe · Takatak MEV' && (await a.locator('meta[name="robots"]').getAttribute('content')) === 'noindex, nofollow', await a.title());
  check('no action on one\'s own account', (await row(a, admin.username).getByRole('button').allTextContents()).join() === 'Activité', (await row(a, admin.username).getByRole('button').allTextContents()).join());

  await a.getByRole('button', { name: '+ Ajouter une personne' }).click();
  const form = a.getByTestId('add-person');
  await form.getByLabel('Prénom').fill('Jean');
  await form.getByLabel('Nom', { exact: true }).fill('Tremblay');
  await form.getByLabel('Nom d’utilisateur').fill(manager.username);
  await form.getByRole('button', { name: 'Créer le compte' }).click();
  check('a username already taken is refused, in French', await visible(a.getByText('Ce nom d’utilisateur est déjà pris.')));
  await form.getByLabel('Nom d’utilisateur').fill(cashier);
  await form.getByRole('button', { name: 'Créer le compte' }).click();
  const secret = a.getByTestId('temporary-password');
  check('the account is created, its temporary password shown once', await visible(secret));
  const temporary = (await secret.locator('code').textContent()) ?? '';
  check('the temporary password can be read aloud', /^([a-hj-km-np-z2-9]{4}-){3}[a-hj-km-np-z2-9]{4}$/.test(temporary));
  check('the account shows « temporary password » and « registered with MEV-WEB »', await visible(row(a, cashier).getByText('Mot de passe temporaire')) && await visible(row(a, cashier).getByText('Inscrit au MEV-WEB')));
  await shot(a, '1-team-fr');
  await secret.getByRole('button', { name: 'C’est noté' }).click();
  check('once noted, the password is no longer on the page', await gone(secret) && !(await a.content()).includes(temporary));

  // ── 2. The cashier, on a phone, in Spanish ──
  const c = await openPage({ ...phone, locale: 'es-ES' });
  await signIn(c, { username: cashier, password: 'no-es-la-buena' }, ES);
  check('a refused sign-in stays on the page and says so, in Spanish', await visible(c.getByText('Credenciales no válidas')) && (await c.getByLabel(ES.username).inputValue()) === cashier);
  await c.getByLabel(ES.password).fill(temporary);
  await c.getByRole('button', { name: ES.submit }).click();
  await c.waitForURL(`${web}/password`);
  check('the temporary password leads to the choice of one\'s own, in Spanish', await visible(c.getByTestId('must-change')) && await visible(c.getByText('Elija la suya para continuar.')));
  check('the page is kept out of search engines, with the language switcher', (await c.locator('meta[name="robots"]').getAttribute('content')) === 'noindex, nofollow' && await c.getByTestId('language-switcher').isVisible());
  await shot(c, '2-password-es-phone');
  await c.goto(`${web}/transactions`);
  await c.waitForURL(`${web}/password`, { timeout: 10_000 });
  check('until then, every other page leads back to it', true);
  const own = `Mi frase secreta ${hex(3)}`;
  const choose = async (current, next, again) => {
    await c.getByLabel('Contraseña actual').fill(current);
    await c.getByLabel('Nueva contraseña', { exact: true }).fill(next);
    await c.getByLabel('Nueva contraseña, otra vez').fill(again);
    await c.getByRole('button', { name: 'Cambiar la contraseña' }).click();
  };
  await choose(temporary, own, `${own}x`);
  check('two different passwords are refused', await visible(c.getByText('Las dos contraseñas nuevas no son iguales.')));
  await choose('no-es-la-buena', own, own);
  check('a wrong current password is refused, without signing out', await visible(c.getByText('La contraseña actual es incorrecta.')) && c.url() === `${web}/password`);
  await choose(temporary, own, own);
  check('the password is changed', await visible(c.getByText('Listo. Sus otras sesiones han terminado.')));
  await c.getByRole('button', { name: 'Continuar' }).click();
  await c.waitForURL(`${web}/`);

  const d = await openPage({ locale: 'es-ES', ...desktop });
  await signIn(d, { username: cashier, password: own }, ES);
  await d.waitForURL(`${web}/`);
  const menu = d.getByRole('navigation');
  await menu.getByRole('link', { name: /Nueva venta/ }).waitFor();
  check('the cashier\'s menu has only what a cashier may use', (await menu.getByRole('link').count()) === 4 && (await menu.getByRole('link', { name: /Equipo|Informes|Configuración/ }).count()) === 0);
  await d.goto(`${web}/staff`);
  check('the team page is reserved', await visible(d.getByText('Esta página está reservada a los gerentes y administradores.')));
  await d.goto(`${web}/`);

  // ── 3. Access cut while the person is signed in, restored, closed ──
  await row(a, cashier).getByRole('button', { name: 'Couper l’accès' }).click();
  const question = a.getByTestId('question');
  check('the consequences are explained first', await visible(question.getByText('Ses sessions se terminent tout de suite')));
  await question.getByRole('button', { name: 'Annuler' }).click();
  check('« Annuler » changes nothing', await gone(question) && await visible(row(a, cashier).getByText('Actif', { exact: true })));
  await row(a, cashier).getByRole('button', { name: 'Couper l’accès' }).click();
  await question.getByRole('button', { name: 'Couper l’accès' }).click();
  check('the access is cut', await visible(a.getByText('L’accès de Jean Tremblay est coupé.')) && await gone(row(a, cashier)));
  await d.getByRole('navigation').getByRole('link', { name: /Transacciones/ }).click();
  await d.waitForURL(`${web}/login`, { timeout: 10_000 });
  check('the cashier\'s open session ends at the next gesture', true);
  await a.getByLabel(/Afficher les comptes coupés ou fermés \(1\)/).check();
  check('the account is still there, dated', await visible(row(a, cashier).getByText(/Accès coupé · /)));
  await row(a, cashier).getByRole('button', { name: 'Rétablir l’accès' }).click();
  check('restored: active, and registered with MEV-WEB again', await visible(a.getByText('L’accès de Jean Tremblay est rétabli.')) && await visible(row(a, cashier).getByText('Inscrit au MEV-WEB')));
  await row(a, cashier).getByRole('button', { name: 'Fermer le compte' }).click();
  await question.getByRole('button', { name: 'Fermer le compte' }).click();
  check('closed', await visible(a.getByText('Le compte de Jean Tremblay est fermé.')) && await visible(row(a, cashier).getByText(/Compte fermé · /)));

  // ── 4. The activity log ──
  await row(a, cashier).getByRole('button', { name: 'Activité' }).click();
  const log = a.getByTestId('activity');
  await log.getByRole('heading', { name: 'Activité de Jean Tremblay' }).waitFor();
  for (const text of ['Compte fermé', 'Accès rétabli', 'Accès coupé', 'Mot de passe changé', 'Mot de passe refusé', 'Compte créé']) check(`the log of the person has « ${text} »`, await visible(log.getByRole('cell', { name: text })));
  check('the log says who did it, and to whom', await visible(log.getByRole('row').filter({ hasText: 'Accès coupé' }).filter({ hasText: 'Ada Essai' }).filter({ hasText: 'Jean Tremblay' })));
  await shot(a, '3-team-closed-and-log-fr');
  await log.getByRole('button', { name: 'Voir toute l’activité' }).click();
  await log.getByRole('heading', { name: 'Journal d’activité' }).waitFor();
  const before = await log.getByRole('row').count();
  await log.getByRole('button', { name: 'Afficher la suite' }).click();
  await a.waitForFunction((n) => document.querySelectorAll('[data-testid="activity"] tr').length > n, before, { timeout: 8_000 });
  check('the log is read page by page', (await log.getByRole('row').count()) > before);
  await a.getByTestId('language-switcher').getByRole('button', { name: 'en', exact: true }).click();
  check('the page is translated into English', await visible(a.getByRole('heading', { name: 'Team' })) && await visible(log.getByRole('heading', { name: 'Activity log' })) && await visible(row(a, cashier).getByText(/Account closed · /)));
  await a.getByTestId('language-switcher').getByRole('button', { name: 'fr', exact: true }).click();

  // ── 5. Closing the business account ──
  a.on('dialog', (dialog) => dialog.accept());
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
  check('the certificate still active stands in the way', await visible(blockers.getByText('L’appareil Caisse 1 a encore un certificat actif.')) && (await closure.getByRole('button', { name: 'Fermer le compte de l’entreprise' }).count()) === 0);
  await shot(a, '4-closure-blocked-fr');
  await blockers.getByRole('button', { name: 'Désactiver ce certificat' }).click();
  check('once it is deactivated, the closure can be confirmed', await visible(closure.getByLabel(`Pour confirmer, écrivez le nom de l’entreprise : ${business}`)));
  const confirm = async (name, password) => {
    await closure.getByLabel(/Pour confirmer/).fill(name);
    await closure.getByLabel('Votre mot de passe').fill(password);
    await closure.getByRole('button', { name: 'Fermer le compte de l’entreprise' }).click();
  };
  await confirm('Un autre resto', admin.password);
  check('another name is refused', await visible(closure.getByText('Le nom écrit n’est pas celui de l’entreprise.')));
  await confirm(business, 'pas-le-bon-mot');
  check('a wrong password is refused', await visible(closure.getByText('Le mot de passe actuel est incorrect.')));
  await confirm(business, admin.password);
  check('the business account is closed: banner on every page', await visible(a.getByTestId('closed-banner')) && await visible(closure.getByText('Le compte de l’entreprise est fermé', { exact: true })));
  await shot(a, '5-closed-fr');
  await a.getByRole('navigation').getByRole('link', { name: /Équipe/ }).click();
  await row(a, manager.username).waitFor();
  check('closed: the team can be read, not changed', (await a.getByRole('button', { name: '+ Ajouter une personne' }).count()) === 0 && (await row(a, manager.username).getByRole('button').allTextContents()).join() === 'Activité');
  await g.getByRole('navigation').getByRole('link', { name: /Transactions/ }).click();
  await g.waitForURL(`${web}/login`, { timeout: 10_000 });
  await signIn(g, manager, FR);
  check('closed: a manager is out, and told why', await visible(g.getByText('Le compte de cette entreprise est fermé. Adressez-vous à son administrateur.')));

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
