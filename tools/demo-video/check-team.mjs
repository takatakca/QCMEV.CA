#!/usr/bin/env node
/**
 * Browser check of the people of a restaurant (« Équipe », « Mon compte », sign-in), against a running stack (SIMULATOR):
 *   - sign-in: a wrong password says so and keeps the username; what to do with a forgotten one; someone who already has
 *     an access is not pushed to create an account;
 *   - an admin adds a cashier and hands over a temporary password; on her phone, in Spanish, the cashier can do nothing
 *     before choosing her own; then she sells, without the screens the API would refuse her;
 *   - a lost password, a new role, an access removed and given back: each takes effect at once in her open session;
 *   - one's own password: the other open sessions end; nobody can change their own role or access;
 *   - the three languages, nothing under the help bubble, no password kept in the browser.
 *
 *   node tools/demo-video/check-team.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 *
 * Every run registers a new fictitious restaurant (placeholder identity values, simulator only).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const demo = JSON.parse(fs.readFileSync(process.argv[2] ?? path.join(process.env.QCMEV_DEMO_DIR ?? '', 'demo.json'), 'utf8'));
const web = demo.web.replace(/\/$/, '');
const out = process.argv[3] ?? fs.mkdtempSync(path.join(os.tmpdir(), 'qcmev-team-'));
fs.mkdirSync(out, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); };
const shot = (page, n) => page.screenshot({ path: path.join(out, `team-${n}.png`), fullPage: true });
const visible = async (locator) => { try { await locator.first().waitFor({ state: 'visible', timeout: 8_000 }); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const phone = { ...devices['iPhone 13'] };
delete phone.defaultBrowserType;

/** Sign-in and sign-up are limited per minute and per address, and every check here has the same one: wait, then go on. */
async function patiently(attempt) {
  for (let i = 0; i < 8; i++) {
    const r = await attempt();
    if (r !== 'wait') return r;
    await sleep(10_000);
  }
  throw new Error('still limited after 80 s');
}

async function api(method, p, body, token) {
  return patiently(async () => {
    const r = await fetch(`${web}/api${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.status === 429) return 'wait';
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null };
  });
}

const WORDS = {
  fr: { user: "Nom d'utilisateur", password: 'Mot de passe', submit: 'Se connecter', limited: /Trop d'essais/ },
  es: { user: 'Nombre de usuario', password: 'Contraseña', submit: 'Iniciar sesión', limited: /Demasiados intentos/ },
};
/** A session that ended is on its own way there, and may interrupt us more than once. */
const toLogin = (page, tries = 10) => page.goto(`${web}/login`).catch(async (e) => { if (!tries) throw e; await page.waitForTimeout(300); return toLogin(page, tries - 1); });
/** Through the form. Answers the page reached, or the message shown. */
async function signIn(page, lang, username, password) {
  const w = WORDS[lang];
  return patiently(async () => {
    await toLogin(page);
    await page.getByRole('button', { name: w.submit }).waitFor({ timeout: 10_000 });
    await page.getByLabel(w.user, { exact: true }).fill(username);
    await page.getByLabel(w.password, { exact: true }).fill(password);
    await page.getByRole('button', { name: w.submit }).click();
    const alert = page.getByRole('alert').filter({ hasText: /\S/ });
    await Promise.race([page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15_000 }), alert.first().waitFor({ timeout: 15_000 })]);
    if (new URL(page.url()).pathname !== '/login') return new URL(page.url()).pathname;
    const text = await alert.first().innerText();
    return w.limited.test(text) ? 'wait' : text;
  });
}

/** Buttons, links and fields hidden by something else (the help bubble included) at the bottom of the page. */
async function covered(page) {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    for (const el of document.querySelectorAll('.overflow-auto')) el.scrollTop = el.scrollHeight;
  });
  await page.waitForTimeout(150);
  return page.evaluate(() => {
    const bubble = document.querySelector('[data-testid="help-bubble"]');
    const list = [];
    for (const el of document.querySelectorAll('button, a, input, select')) {
      const r = el.getBoundingClientRect();
      if (bubble?.contains(el) || r.width === 0 || r.height === 0 || r.top < 0 || r.bottom > window.innerHeight) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) list.push((el.textContent || el.getAttribute('aria-label') || el.id).trim().slice(0, 40));
    }
    return list;
  });
}

const id = crypto.randomBytes(3).toString('hex');
const boss = { username: `patronne-${id}`, password: `Essai-${crypto.randomBytes(8).toString('hex')}` };
const own = `La-Mienne-${crypto.randomBytes(6).toString('hex')}`;
const own2 = `Encore-Une-${crypto.randomBytes(6).toString('hex')}`;
const cashier = `helene.damourroy.${id}`;

const browser = await chromium.launch();
try {
  const office = await browser.newContext({ locale: 'fr-CA', viewport: { width: 1280, height: 900 } });
  const a = await office.newPage();

  // 1. Sign-in.
  const registered = await api('POST', '/operators/register', { name: `Restaurant Équipe ${id} (données fictives)`, neq: String(crypto.randomInt(1_000_000_000, 9_999_999_999)), noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001', adminUsername: boss.username, adminPassword: boss.password, adminFirstName: 'Patronne', adminLastName: 'Essai' });
  check('a fictitious restaurant is registered', registered.status === 201, String(registered.status));
  check('a wrong password says so', (await signIn(a, 'fr', boss.username, 'pas-le-bon-mot-de-passe')) === 'Identifiants invalides');
  await a.waitForTimeout(1_500);
  check('the sign-up pop-up does not interrupt someone signing in', (await a.getByTestId('signup-popup').count()) === 0);
  check('the message stays, and so does the username', await a.getByText('Identifiants invalides').isVisible() && (await a.getByLabel(WORDS.fr.user, { exact: true }).inputValue()) === boss.username);
  await a.getByRole('button', { name: 'Mot de passe oublié ?' }).click();
  check('a forgotten password: whom to ask', await visible(a.getByText(/Demandez un mot de passe temporaire à un administrateur/)) && await a.getByText(/seul administrateur/).isVisible());
  await shot(a, '1-login');
  check('the admin signs in', (await signIn(a, 'fr', boss.username, boss.password)) === '/');

  // 2. The admin adds a cashier.
  await a.getByRole('navigation').getByRole('link', { name: /Équipe/ }).click();
  const person = (username) => a.locator(`[data-testid="team-person"][data-username="${username}"]`);
  check('the menu leads to « Équipe », where the admin is listed', await visible(person(boss.username).getByText('Vous')) && (await a.title()) === 'Équipe · Takatak MEV');
  check('nobody can change their own role or access', (await person(boss.username).getByRole('button').count()) === 0);
  await a.getByRole('button', { name: '+ Ajouter une personne' }).click();
  await a.getByLabel('Prénom', { exact: true }).fill('Hélène');
  await a.getByLabel('Nom', { exact: true }).fill("D'Amour-Roy");
  const username = a.getByLabel("Nom d'utilisateur", { exact: true });
  check('a username is suggested from the name', (await username.inputValue()) === 'helene.damourroy', await username.inputValue());
  await username.fill('hé lène');
  await a.getByRole('button', { name: "Créer l'accès" }).click();
  check('a username with a space or an accent is refused before anything is sent', await visible(a.getByText("Nom d'utilisateur : 3 caractères ou plus, sans espace ni accent.")));
  await username.fill(boss.username);
  await a.getByRole('button', { name: "Créer l'accès" }).click();
  check('a username already taken is refused, in French', await visible(a.getByText("Ce nom d'utilisateur est déjà pris.")));
  await username.fill(cashier);
  await shot(a, '2-add');
  await a.getByRole('button', { name: "Créer l'accès" }).click();
  check('the access is ready, with what to hand over', await visible(a.getByText("Accès prêt pour Hélène D'Amour-Roy")) && (await a.getByTestId('given-username').innerText()) === cashier);
  const temporary = await a.getByTestId('given-password').innerText();
  check('the suggested password is easy to copy by hand', /^([a-z2-9]{4}-){3}[a-z2-9]{4}$/.test(temporary));
  check('she is a cashier who still has to choose her password', await visible(person(cashier).getByText('Caissier', { exact: true })) && await person(cashier).getByText('Mot de passe à choisir').isVisible() && await person(cashier).getByText('Jamais connecté').isVisible());
  await shot(a, '3-given');

  // 3. On her phone, in Spanish.
  const pocket = await browser.newContext({ ...phone, locale: 'es-ES' });
  const c = await pocket.newPage();
  await c.goto(`${web}/login`);
  await c.getByTestId('signup-popup').getByRole('button', { name: 'Ya tengo acceso: iniciar sesión' }).click();
  await c.reload();
  await c.waitForTimeout(1_500);
  check('« Ya tengo acceso » closes the sign-up pop-up for good', (await c.getByTestId('signup-popup').count()) === 0);
  check('the temporary password opens « Elija su contraseña »', (await signIn(c, 'es', cashier, temporary)) === '/account' && await visible(c.getByRole('heading', { name: 'Elija su contraseña' })));
  check('nothing under the help bubble, nothing wider than the phone', (await covered(c)).length === 0 && await c.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await shot(c, '4-first-password-phone');
  await c.goto(`${web}/transactions`);
  await c.waitForURL(/\/account$/, { timeout: 10_000 });
  check('no other page opens before that', await visible(c.getByRole('heading', { name: 'Elija su contraseña' })));
  const choose = async (page, lang, current, next, confirm = next) => {
    const l = lang === 'es'
      ? { current: /^Contraseña (actual|temporal)$/, next: 'Nueva contraseña (12 caracteres o más)', confirm: 'Confirmar la nueva contraseña', save: 'Cambiar la contraseña' }
      : { current: /^Mot de passe (actuel|temporaire)$/, next: 'Nouveau mot de passe (12 caractères ou plus)', confirm: 'Confirmer le nouveau mot de passe', save: 'Changer le mot de passe' };
    await page.getByLabel(l.current).fill(current);
    await page.getByLabel(l.next, { exact: true }).fill(next);
    await page.getByLabel(l.confirm, { exact: true }).fill(confirm);
    await page.getByRole('button', { name: l.save }).click();
  };
  await choose(c, 'es', temporary, 'corta');
  check('too short: refused', await visible(c.getByText('La contraseña debe tener 12 caracteres o más.')));
  await choose(c, 'es', temporary, `${'ñ'.repeat(36)}a`);
  check('longer than what is kept (72 bytes): refused, and said why', await visible(c.getByText(/Contraseña demasiado larga: 72 caracteres como máximo/)));
  await choose(c, 'es', temporary, own, `${own}x`);
  check('two different passwords: refused', await visible(c.getByText('Las dos contraseñas no coinciden.')));
  await choose(c, 'es', temporary, temporary);
  check('the temporary password cannot be kept', await visible(c.getByText('Elija una contraseña diferente de la actual.')));
  await choose(c, 'es', 'no-es-la-buena-contrasena', own);
  check('a wrong temporary password: refused, still signed in', await visible(c.getByText('La contraseña actual no es correcta.')));
  await choose(c, 'es', temporary, own);
  await c.waitForURL(`${web}/`, { timeout: 15_000 });
  check('her own password chosen: the dashboard opens, in her language', await visible(c.getByRole('heading', { name: 'Panel', exact: true })));
  check('no password is kept in the browser', !(await c.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).match(new RegExp(`${temporary}|${own}`)));

  // 4. What a cashier sees, and her first sale.
  const token = await a.evaluate(() => localStorage.getItem('takatak_token'));
  const register = (await api('POST', '/devices', { serialNumber: `EQUIPE-${id.toUpperCase()}`, name: 'Caisse essai', fileNumber: 'ER0001', authorizationCode: 'ABCD-1234' }, token)).body;
  const desk = await browser.newContext({ locale: 'fr-CA', viewport: { width: 1280, height: 900 } });
  const d = await desk.newPage();
  check('she signs in at the desk, in French', (await signIn(d, 'fr', cashier, own)) === '/');
  const menu = (page) => page.getByRole('navigation').getByRole('link').allInnerTexts().then((l) => l.map((x) => x.replace(/^\S+\s*/, '').trim()));
  await d.getByText('Caissier · Mon compte').waitFor({ timeout: 8_000 });
  const hers = await menu(d);
  check('her menu has no « Équipe » and no « Rapports »', hers.includes('Nouvelle vente') && !hers.includes('Équipe') && !hers.includes('Rapports'), hers.join(', '));
  await d.goto(`${web}/team`);
  check('the address of the team page only says whom it is for', await visible(d.getByText("L'équipe est réservée aux gérants et aux administrateurs.")) && (await d.getByTestId('team-person').count()) === 0);
  for (const [page, heading] of [['/devices', 'Appareils SEV'], ['/settings', 'Paramètres']]) {
    await d.goto(`${web}${page}`);
    await d.getByRole('heading', { name: heading }).waitFor({ timeout: 8_000 });
    await d.waitForLoadState('networkidle');
    check(`${page} shows a cashier no error and no action refused to her`, (await d.locator('.bg-red-50').count()) === 0 && (await d.getByRole('button', { name: /Enregistrer un appareil|certificat|Lier la cuisine/ }).count()) === 0);
  }
  await d.goto(`${web}/transactions/new`);
  await d.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached', timeout: 8_000 });
  await d.getByPlaceholder('Article').fill('Poutine');
  await d.locator('input[type="number"][step="0.01"]').first().fill('12.99');
  const issue = d.getByRole('button', { name: /Émettre/ });
  await issue.click();
  check('before any certificate, she is told why she cannot sell yet, and who can fix it', await visible(d.getByText("Votre nom n'est pas encore inscrit au MEV-WEB. Un gérant l'inscrit dans Équipe.")));
  const certificate = await api('POST', `/devices/${register.id}/certificate`, {}, token);
  check('the register gets its certificate, and both people are registered with MEV-WEB', certificate.status === 201 && certificate.body.usersRegistered === 2, JSON.stringify(certificate.body).slice(0, 120));
  await issue.click();
  await d.waitForURL(/\/transactions\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  check('she sells, and MEV-WEB accepts the sale under her name', await visible(d.getByText('Acceptée', { exact: true })));
  check('no credit note button for a cashier', await visible(d.getByRole('button', { name: 'Reproduction' })) && (await d.getByRole('button', { name: 'Note de crédit' }).count()) === 0);
  await shot(d, '5-cashier-sale');
  await a.goto(d.url());
  check('the admin has it', await visible(a.getByRole('button', { name: 'Note de crédit' })));

  // 5. A lost password.
  await a.goto(`${web}/team`);
  check('« Inscrit au MEV-WEB » for both', await visible(person(cashier).getByText('Inscrit au MEV-WEB')) && await person(boss.username).getByText('Inscrit au MEV-WEB').isVisible());
  await person(cashier).getByRole('button', { name: 'Mot de passe temporaire' }).click();
  check('a temporary password is asked twice', await visible(person(cashier).getByText(/Son mot de passe actuel ne fonctionnera plus/)));
  await person(cashier).getByRole('button', { name: 'Oui, le donner' }).click();
  await a.getByTestId('given-password').waitFor({ timeout: 10_000 });
  const second = await a.getByTestId('given-password').innerText();
  await d.goto(`${web}/transactions`);
  await d.waitForURL(/\/login$/, { timeout: 10_000 });
  check('her open sessions end at once', true);
  check('her old password no longer works', (await signIn(d, 'fr', cashier, own)) === 'Identifiants invalides');
  check('the new temporary one asks her to choose again', (await signIn(d, 'fr', cashier, second)) === '/account');
  await choose(d, 'fr', second, own2);
  await d.waitForURL(`${web}/`, { timeout: 15_000 });

  // 6. A new role.
  await a.getByLabel("Rôle de Hélène D'Amour-Roy").selectOption('MANAGER');
  await person(cashier).getByRole('button', { name: 'Enregistrer le rôle' }).click();
  check('her role changes', await visible(a.getByText("Hélène D'Amour-Roy : Gérant.")));
  await d.goto(`${web}/team`);
  check('a manager reads the team, and changes nothing', await visible(d.getByTestId('team-person')) && await visible(d.getByText(/Seul un administrateur peut ajouter une personne/)) && (await d.getByTestId('team-person').getByRole('button').count()) === 0 && (await d.getByRole('button', { name: '+ Ajouter une personne' }).count()) === 0);

  // 7. She leaves, and comes back.
  await person(cashier).getByRole('button', { name: "Retirer l'accès" }).click();
  check('removing an access is asked twice', await visible(person(cashier).getByText(/Retirer l'accès de Hélène D'Amour-Roy \?/)));
  await shot(a, '6-remove-asked');
  await person(cashier).getByRole('button', { name: 'Annuler' }).click();
  check('« Annuler » changes nothing', (await person(cashier).getByText('Accès retiré').count()) === 0);
  await person(cashier).getByRole('button', { name: "Retirer l'accès" }).click();
  await person(cashier).getByRole('button', { name: "Oui, retirer l'accès" }).click();
  check('her access is removed', await visible(a.getByText("Accès de Hélène D'Amour-Roy retiré.", { exact: true })) && await visible(person(cashier).getByText('Accès retiré')));
  await d.goto(`${web}/`);
  await d.waitForURL(/\/login$/, { timeout: 10_000 });
  check('her session is over, and she cannot sign in', (await signIn(d, 'fr', cashier, own2)) === 'Identifiants invalides');
  await person(cashier).getByRole('button', { name: "Rendre l'accès" }).click();
  check('her access is given back, and MEV-WEB knows her again', await visible(a.getByText(/Accès rendu à Hélène D'Amour-Roy/)) && await visible(person(cashier).getByText('Inscrit au MEV-WEB')));
  check('she signs in again with the password she had', (await signIn(d, 'fr', cashier, own2)) === '/');

  // 8. One's own password, languages, layout.
  const home = await browser.newContext({ locale: 'fr-CA' });
  const h = await home.newPage();
  check('the admin opens a second session', (await signIn(h, 'fr', boss.username, boss.password)) === '/');
  await a.getByRole('link', { name: /Mon compte/ }).click();
  await a.getByRole('heading', { name: 'Changer mon mot de passe' }).waitFor({ timeout: 8_000 });
  await choose(a, 'fr', boss.password, `${boss.password}-2`);
  check('the admin changes her own password and stays signed in', await visible(a.getByText('Mot de passe changé. Vos autres sessions sont fermées.')));
  check('/account: nothing under the help bubble', (await covered(a)).length === 0);
  await shot(a, '7-account');
  await h.goto(`${web}/team`);
  await h.waitForURL(/\/login$/, { timeout: 10_000 });
  check('her other session is over', true);
  await a.goto(`${web}/team`);
  await person(cashier).waitFor({ timeout: 8_000 });
  const hidden = await covered(a);
  check('/team: nothing under the help bubble', hidden.length === 0, hidden.join('; '));
  for (const [lang, title, add] of [['en', 'Team', '+ Add a person'], ['es', 'Equipo', '+ Agregar a una persona']]) {
    await a.getByTestId('language-switcher').getByRole('button', { name: lang, exact: true }).click();
    const ok = await visible(a.getByRole('heading', { name: title, exact: true })) && await visible(a.getByRole('button', { name: add }));
    const text = await a.locator('main').innerText();
    check(`/team in ${lang}, with no text left untranslated`, ok && !/\b(team|role|err|account)\.\w+/.test(text) && !/Mot de passe|Retirer|Rendre|Gérant/.test(text));
  }
  await shot(a, '8-team-es');
} catch (e) {
  check('unexpected error', false, e instanceof Error ? e.message : String(e));
} finally {
  await browser.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed · screenshots: ${out}`);
process.exit(failed ? 1 : 0);
