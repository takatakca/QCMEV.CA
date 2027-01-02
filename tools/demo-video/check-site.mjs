#!/usr/bin/env node
/**
 * Browser check of the TAKATAK site directives (2026-12-06) on the dashboard, against a running stack:
 *   - Loi 25: privacy policy reachable from every public page, in FR/EN/ES, naming Pierre Lévesque, with a working
 *     « exercer mes droits » request (mailto) and a notice on the sign-up form; no third-party request at all
 *     (nothing loads that would need consent); security headers on every page.
 *   - Language: FR / EN / ES switcher always visible, browser language by default, choice remembered.
 *   - Sign-up pop-up: in the visitor's language, leads to /register, no amount unless the owner's notes give one
 *     (NEXT_PUBLIC_NEW_CUSTOMER_OFFER), never again for a registered or signed-in browser, « Plus tard » remembered.
 *   - Help bubble: bottom right, small, never on top of a button or link — checked on a phone-sized screen.
 *   - Signed in: the menu keeps the switcher, translates the navigation, links the policy; translated page titles,
 *     <html lang="fr-CA"> in the served HTML, signed-in screens kept out of search engines (noindex).
 *   - Loi 25 in self-service: a signed-in manager downloads her own information as structured JSON (no secret, no
 *     identity value), corrects her name, and the export is refused without a session.
 *   - The served commit: /api/release and /api/health name the same commit (EXPECTED_SHA when given).
 *
 *   node tools/demo-video/check-site.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const demo = JSON.parse(fs.readFileSync(process.argv[2] ?? path.join(process.env.QCMEV_DEMO_DIR ?? '', 'demo.json'), 'utf8'));
const web = demo.web.replace(/\/$/, '');
const out = process.argv[3] ?? fs.mkdtempSync(path.join(os.tmpdir(), 'qcmev-site-'));
fs.mkdirSync(out, { recursive: true });
const expectedSha = (process.env.EXPECTED_SHA ?? '').toLowerCase();

const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); };
const shot = (page, n) => page.screenshot({ path: path.join(out, `site-${n}.png`), fullPage: true });
/** Visible within a few seconds: the page renders in French first, then switches to the visitor's language. */
const visible = async (locator) => { try { await locator.first().waitFor({ state: 'visible', timeout: 6_000 }); return true; } catch { return false; } };
const phone = { ...devices['iPhone 13'] };
delete phone.defaultBrowserType;

/** Nothing on top of any visible button or link (the help bubble included), at the bottom of the page. */
async function nothingCovered(page) {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    for (const el of document.querySelectorAll('.overflow-auto')) el.scrollTop = el.scrollHeight; // signed-in layout
  });
  await page.waitForTimeout(150);
  return page.evaluate(() => {
    const bubble = document.querySelector('[data-testid="help-bubble"]');
    const header = document.querySelector('[data-testid="public-header"]');
    const top = header ? header.getBoundingClientRect().bottom : 0; // content scrolled beneath the sticky header is not « covered »
    const covered = [];
    for (const el of document.querySelectorAll('button, a, input, select, textarea')) {
      if (bubble?.contains(el) || header?.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.top + r.height / 2 < top || r.top >= window.innerHeight) continue;
      const x = Math.min(Math.max(r.left + r.width / 2, 0), window.innerWidth - 1);
      const y = Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1);
      const hit = document.elementFromPoint(x, y);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) covered.push(`${el.tagName} « ${(el.textContent || el.getAttribute('aria-label') || el.id).trim().slice(0, 40)} »`);
      const b = bubble?.getBoundingClientRect();
      if (b && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top) covered.push(`under the bubble: ${el.tagName} « ${(el.textContent || el.id).trim().slice(0, 40)} »`);
    }
    return covered;
  });
}

const browser = await chromium.launch();
try {
  // 1. A Spanish-speaking visitor on a phone.
  const es = await browser.newContext({ ...phone, locale: 'es-ES' });
  const thirdParty = new Set();
  es.on('request', (r) => { if (!r.url().startsWith(web) && !r.url().startsWith('data:')) thirdParty.add(new URL(r.url()).origin); });
  const p = await es.newPage();
  const loginResponse = await p.goto(`${web}/login`);
  await p.getByRole('button', { name: 'Iniciar sesión' }).waitFor({ timeout: 10_000 });
  check('the browser language is the default (es)', (await p.evaluate(() => document.documentElement.lang)) === 'es');
  check('the page title is translated', (await p.title()) === 'Iniciar sesión · Takatak MEV', await p.title());
  const served = await (await es.request.get(`${web}/login`)).text();
  check('the served HTML declares French by default (<html lang="fr-CA">)', /<html[^>]*lang="fr-CA"/.test(served));
  check('the language switcher is visible', await p.getByTestId('language-switcher').isVisible());
  const popup = p.getByTestId('signup-popup');
  await popup.waitFor({ timeout: 5_000 });
  check('the sign-up pop-up opens, in Spanish', await visible(p.getByRole('heading', { name: /facturación obligatoria/ })));
  const offer = process.env.NEXT_PUBLIC_NEW_CUSTOMER_OFFER ?? '';
  check(offer ? 'the owner\'s new-customer offer is shown' : 'no amount is shown when the notes give none',
    offer ? await p.getByTestId('signup-offer').isVisible() : (await p.getByTestId('signup-offer').count()) === 0);
  await shot(p, '1-popup-es-phone');
  await p.getByRole('button', { name: 'Más tarde' }).click();
  check('« Más tarde » closes it', (await popup.count()) === 0);
  await p.reload();
  await p.waitForTimeout(1_500);
  check('it does not come back after « Más tarde »', (await popup.count()) === 0);
  const coveredLogin = await nothingCovered(p);
  check('phone, /login: the help bubble covers no button or link', coveredLogin.length === 0, coveredLogin.join('; '));
  check('phone, /login: a privacy link is visible', await p.getByRole('link', { name: 'Privacidad' }).isVisible());
  const headers = loginResponse.headers();
  const wanted = ['x-content-type-options', 'referrer-policy', 'x-frame-options', 'content-security-policy', 'permissions-policy'];
  check('security headers on the page', wanted.every((h) => headers[h]), wanted.filter((h) => !headers[h]).join(', '));
  check('no X-Powered-By', !headers['x-powered-by']);

  await p.goto(`${web}/register`);
  await p.getByRole('heading', { name: 'Crear una cuenta Takatak MEV' }).waitFor({ timeout: 10_000 });
  check('/register follows the language, without a pop-up', (await popup.count()) === 0);
  check('/register: the Loi 25 notice links to the policy', await p.getByTestId('privacy-notice').getByRole('link').isVisible());
  const coveredRegister = await nothingCovered(p);
  check('phone, /register: the help bubble covers no button or link', coveredRegister.length === 0, coveredRegister.join('; '));
  const switcherBox = await p.getByTestId('language-switcher').boundingBox();
  check('phone, scrolled to the bottom: the language switcher is still on screen', switcherBox && switcherBox.y >= 0 && switcherBox.y < 80, JSON.stringify(switcherBox));
  const overlaps = await p.evaluate(() => {
    window.scrollTo(0, 0);
    const header = document.querySelector('[data-testid="public-header"]');
    const bar = header?.getBoundingClientRect();
    if (!bar) return ['no header'];
    // At rest, no field, button or link of the page sits under the language bar (it is in the page flow).
    return [...document.querySelectorAll('input, select, textarea, button, a')].filter((el) => {
      if (header.contains(el)) return false;
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top < bar.bottom && r.bottom > bar.top;
    }).map((el) => el.id || el.textContent);
  });
  check('phone: the language bar sits above the content, not on top of a field', overlaps.length === 0, overlaps.join(', '));
  await shot(p, '2-register-es-phone');

  await p.getByRole('button', { name: '¿Necesita ayuda?' }).click();
  check('the help bubble opens its panel', await visible(p.getByRole('dialog', { name: 'Ayuda' })));
  await p.getByRole('dialog', { name: 'Ayuda' }).getByRole('link', { name: /Privacidad/ }).click();
  await p.waitForURL(/\/confidentialite/);
  check('/confidentialite in Spanish names Pierre Lévesque', await visible(p.getByText(/Pierre Lévesque es la persona responsable/)));
  const mailto = await p.getByTestId('rights-mailto').getAttribute('href');
  check('the « ejercer mis derechos » request is a working mail link', /^mailto:[^?]+@[^?]+\?subject=/.test(mailto ?? ''), mailto?.slice(0, 60));
  const coveredPrivacy = await nothingCovered(p);
  check('phone, /confidentialite: the help bubble covers no button or link', coveredPrivacy.length === 0, coveredPrivacy.join('; '));
  await shot(p, '3-privacy-es-phone');
  check('no request to any third party (nothing to consent to)', thirdParty.size === 0, [...thirdParty].join(', '));
  await es.close();

  // 2. A French browser switches to English: remembered.
  const fr = await browser.newContext({ locale: 'fr-CA', viewport: { width: 1280, height: 900 } });
  const q = await fr.newPage();
  await q.goto(`${web}/login`);
  await q.getByRole('button', { name: 'Se connecter' }).waitFor({ timeout: 10_000 });
  await q.getByTestId('signup-popup').waitFor({ timeout: 5_000 });
  check('French browser: the pop-up is in French', await visible(q.getByRole('heading', { name: /facturation obligatoire/ })));
  await q.getByRole('button', { name: 'Créer mon compte' }).click();
  await q.waitForURL(/\/register/);
  check('the pop-up leads to /register', true);
  await q.getByRole('button', { name: 'en', exact: true }).click();
  await q.getByRole('heading', { name: 'Create a Takatak MEV account' }).waitFor();
  await q.reload();
  await q.getByRole('heading', { name: 'Create a Takatak MEV account' }).waitFor({ timeout: 10_000 });
  check('the language choice is remembered', true);
  await q.goto(`${web}/confidentialite`);
  check('/confidentialite in English names Pierre Lévesque', await visible(q.getByText(/Pierre Lévesque is the person in charge/)));
  await q.getByRole('button', { name: 'fr', exact: true }).click();
  check('/confidentialite in French names Pierre Lévesque', await visible(q.getByText(/Pierre Lévesque est la personne responsable/)));
  await shot(q, '4-privacy-fr');
  await fr.close();

  // 3. A registered browser never sees the pop-up.
  const known = await browser.newContext({ locale: 'fr-CA' });
  await known.addInitScript(() => localStorage.setItem('qcmev_registered', '1'));
  const r = await known.newPage();
  await r.goto(`${web}/login`);
  await r.getByRole('button', { name: 'Se connecter' }).waitFor({ timeout: 10_000 });
  await r.waitForTimeout(1_500);
  check('a registered browser never gets the pop-up', (await r.getByTestId('signup-popup').count()) === 0);
  await known.close();

  // 3b. Someone who is signing in on a new browser is not interrupted: the pop-up would take the focus away.
  const typing = await browser.newContext({ locale: 'fr-CA' });
  await typing.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.getElementById('login-username')?.focus()));
  const w = await typing.newPage();
  await w.goto(`${web}/login`, { waitUntil: 'networkidle' });
  await w.keyboard.type('caissier', { delay: 150 });
  await w.waitForTimeout(500);
  check('someone typing in the sign-in form never gets the pop-up', (await w.getByTestId('signup-popup').count()) === 0 && (await w.getByLabel("Nom d'utilisateur").inputValue()) === 'caissier');
  await typing.close();

  // 5. A Spanish-speaking manager registers through the translated form, then uses the signed-in menu.
  const mgr = await browser.newContext({ locale: 'es-ES', viewport: { width: 1280, height: 900 } });
  const m = await mgr.newPage();
  const neq = String(crypto.randomInt(1_000_000_000, 9_999_999_999));
  const user = `gerente${crypto.randomInt(100_000, 999_999)}`;
  const pass = `Clave-${crypto.randomBytes(9).toString('hex')}`;
  await m.goto(`${web}/register`);
  await m.getByRole('heading', { name: 'Crear una cuenta Takatak MEV' }).waitFor({ timeout: 10_000 });
  const fill = (label, v) => m.getByLabel(label, { exact: true }).fill(v);
  await fill('Nombre comercial (el de sus facturas)', `Restaurante Prueba ${user}`);
  await fill('NEQ (10 dígitos)', neq);
  await fill('N.º de TPS (GST)', '123456789RT0001');
  await fill('N.º de TVQ (QST)', '1234567890TQ0001');
  await fill('Dirección del establecimiento', '2 rue Exemple');
  await fill('Código postal', 'H2X 1Y4');
  await fill('Ciudad', 'Montréal');
  await fill('Nombre', 'Gerente');
  await fill('Apellido', 'Prueba');
  await fill('Nombre de usuario', user);
  await fill('Contraseña (12 caracteres o más)', pass);
  await fill('Confirmar la contraseña', `${pass}x`);
  await m.getByRole('button', { name: 'Crear la cuenta' }).click();
  check('the Spanish form refuses two different passwords, in Spanish', await visible(m.getByText('Las dos contraseñas no coinciden.')));
  await fill('Confirmar la contraseña', pass);
  await m.getByRole('button', { name: 'Crear la cuenta' }).click();
  await m.waitForURL(/\/devices/, { timeout: 20_000 });
  check('the account is created through the Spanish form', true);
  const nav = m.getByRole('navigation');
  check('signed in: the menu is in Spanish', await visible(nav.getByRole('link', { name: /Dispositivos/ })) && await visible(m.getByRole('button', { name: /Cerrar sesión/ })));
  check('signed in: the language switcher is in the menu', await m.getByTestId('language-switcher').filter({ visible: true }).isVisible());
  check('signed in: the menu links the privacy policy', await visible(m.getByRole('link', { name: 'Privacidad' })));
  check('signed in: the page title is translated', (await m.title()) === 'Dispositivos · Takatak MEV', await m.title());
  check('signed in: the screen is kept out of search engines', (await m.locator('meta[name="robots"]').getAttribute('content')) === 'noindex, nofollow');
  const coveredDevices = await nothingCovered(m);
  check('signed in, /devices: the help bubble covers no button or link', coveredDevices.length === 0, coveredDevices.join('; '));
  // 5b. Loi 25 in self-service (Settings): the manager downloads her own information as structured JSON, corrects
  //     her name, and the next download carries the correction. No secret and no identity value in the file.
  await m.goto(`${web}/settings`);
  check('signed in, /settings: the Loi 25 self-service card is shown in Spanish', await visible(m.getByRole('heading', { name: 'Mis datos personales (Ley 25)' })));
  const exportOnce = async () => {
    const [download] = await Promise.all([m.waitForEvent('download', { timeout: 15_000 }), m.getByTestId('privacy-export').click()]);
    const file = path.join(out, `export-${crypto.randomInt(1e9)}.json`);
    await download.saveAs(file);
    const text = fs.readFileSync(file, 'utf8');
    fs.rmSync(file, { force: true }); // personal information of the test account: never left in the screenshots folder
    return { name: download.suggestedFilename(), text, data: JSON.parse(text) };
  };
  let exported = null;
  try { exported = await exportOnce(); } catch (e) { check('Loi 25: the export downloads', false, e instanceof Error ? e.message : String(e)); }
  if (exported) {
    check('Loi 25: the export downloads as a dated JSON file', /^qcmev-mes-renseignements-\d{4}-\d{2}-\d{2}\.json$/.test(exported.name), exported.name);
    check('Loi 25: the export is structured and names its legal basis', exported.data.format === 'qcmev-renseignements-personnels' && exported.data.version === 1 && /art\. 27/.test(exported.data.legalBasis ?? ''));
    check('Loi 25: the export holds the manager\'s own account', exported.data.account?.username === user && exported.data.account?.firstName === 'Gerente');
    check('Loi 25: a manager also gets her business, staff and devices', exported.data.scope === 'account+business' && exported.data.business?.name === `Restaurante Prueba ${user}` && Array.isArray(exported.data.staff) && Array.isArray(exported.data.devices));
    check('Loi 25: the export holds no secret and no identity value',
      !/passwordHash|authorizationCodeEnc|encryptedPrivateKey|"neq"|"noTPS"|"noTVQ"|"fileNumber"/.test(exported.text) && !exported.text.includes(neq) && !exported.text.includes('123456789RT0001') && !exported.text.includes(pass));
    await m.getByLabel('Nuevo nombre', { exact: true }).fill('Gerenta');
    await m.getByTestId('privacy-rectify').click();
    check('Loi 25: the name correction is confirmed in Spanish', await visible(m.getByText('Corrección guardada.')));
    try {
      const again = await exportOnce();
      check('Loi 25: the next export carries the corrected name', again.data.account?.firstName === 'Gerenta' && again.data.account?.lastName === 'Prueba');
      check('Loi 25: exports and the correction are in the person\'s own activity trail',
        (again.data.activity?.entries ?? []).filter((e) => /^Loi 25:/.test(e.description ?? '')).length >= 2);
    } catch (e) { check('Loi 25: the second export downloads', false, e instanceof Error ? e.message : String(e)); }
  }
  const coveredSettings = await nothingCovered(m);
  check('signed in, /settings: the help bubble covers no button or link', coveredSettings.length === 0, coveredSettings.join('; '));
  await shot(m, '5b-settings-loi25-es');
  const anonymous = await fetch(`${web}/api/privacy/export`);
  check('Loi 25: the export is refused without a session (401)', anonymous.status === 401, `HTTP ${anonymous.status}`);
  await m.getByTestId('language-switcher').filter({ visible: true }).getByRole('button', { name: 'en', exact: true }).click();
  check('signed in: switching to English translates the menu', await visible(nav.getByRole('link', { name: /Devices/ })) && await visible(m.getByRole('button', { name: /Sign out/ })));
  await m.reload();
  check('signed in: English is remembered after a reload', await visible(m.getByRole('button', { name: /Sign out/ })));
  await shot(m, '5-signed-in-en');
  await m.getByRole('button', { name: /Sign out/ }).click();
  await m.waitForURL(/\/login/);
  await m.getByRole('button', { name: 'Sign in' }).waitFor({ timeout: 10_000 });
  await m.waitForTimeout(1_500);
  check('after signing out, a registered manager never gets the sign-up pop-up', (await m.getByTestId('signup-popup').count()) === 0);
  await mgr.close();

  // 4. The served commit, dashboard and API.
  const ctx = await browser.newContext();
  const dash = await (await ctx.request.get(`${web}/api/release`)).json();
  const api = await (await ctx.request.get(`${web}/api/health`)).json();
  check('/api/release and /api/health name the same commit', dash.release === api.release, `${dash.release} / ${api.release}`);
  if (expectedSha) check('it is the expected commit', dash.release !== 'unknown' && expectedSha.startsWith(dash.release), `${dash.release} vs ${expectedSha}`);
  await ctx.close();
} catch (e) {
  check('unexpected error', false, e instanceof Error ? e.message : String(e));
} finally {
  await browser.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed · screenshots: ${out}`);
process.exit(failed ? 1 : 0);
