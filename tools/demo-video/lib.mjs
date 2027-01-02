/**
 * Shared by the browser checks that prepare a fictitious restaurant of their own (check-sales, check-print, check-phone):
 * arguments, results, waits, calls to the API through the dashboard's own address, signed-in pages.
 *
 *   node tools/demo-video/check-….mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const { chromium } = require('playwright');
const demo = JSON.parse(fs.readFileSync(process.argv[2] ?? path.join(process.env.QCMEV_DEMO_DIR ?? '', 'demo.json'), 'utf8'));
export const web = demo.web.replace(/\/$/, '');
const name = path.basename(process.argv[1], '.mjs').replace(/^check-/, '');
export const out = process.argv[3] ?? fs.mkdtempSync(path.join(os.tmpdir(), `qcmev-${name}-`));
fs.mkdirSync(out, { recursive: true });
/** Makes the names of this run unique. */
export const run = crypto.randomBytes(3).toString('hex');
/** Each check is a restaurant behind its own address (RFC 2544: never a real one), as the proxy would say it: the limits per address count them apart. */
const ADDRESS = { 'X-Forwarded-For': `198.18.${crypto.randomInt(256)}.${crypto.randomInt(1, 255)}` };

const results = [];
export const check = (title, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${title}${detail ? ` — ${detail}` : ''}`); };
export const shot = (page, n) => page.screenshot({ path: path.join(out, `${name}-${n}.png`), fullPage: true });
export const visible = async (locator) => { try { await locator.first().waitFor({ state: 'visible', timeout: 10_000 }); return true; } catch { return false; } };
/** French typography uses no-break spaces: compared as ordinary ones. */
export const plain = (s) => s.replace(/[\u00a0\u202f]/g, ' ').trim();

let onScreen; // the last page opened, for the picture of a failed wait
/** Waits until `read()` gives `wanted` (the page answers after the typing stops and the API has replied). */
export async function becomes(read, wanted) {
  let last;
  for (const end = Date.now() + 12_000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
    last = await read().catch(() => undefined);
    if (JSON.stringify(last) === JSON.stringify(wanted)) return true;
  }
  console.log(`      got ${JSON.stringify(last)}, wanted ${JSON.stringify(wanted)}`);
  if (onScreen) await shot(onScreen, 'failed');
  return false;
}

/** Waits when a per-minute limit is reached. */
export async function api(method, p, body, token) {
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`${web}/api${p}`, { method, headers: { 'Content-Type': 'application/json', ...ADDRESS, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.status !== 429) {
      const text = await r.text();
      if (r.status >= 300) throw new Error(`${method} ${p} → ${r.status}: ${text.slice(0, 200)}`);
      return text ? JSON.parse(text) : null;
    }
    await new Promise((resolve) => setTimeout(resolve, i < 3 ? 1_200 : 12_000));
  }
  throw new Error(`${method} ${p}: still limited`);
}

/** An authenticator application (RFC 6238), for the key that the site shows. Each code once, as the site wants: waits for the next one when it has to. */
export function authenticator(key) {
  const bits = [...key.replace(/\s/g, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const secret = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const at = (step) => {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac = crypto.createHmac('sha1', secret).update(counter).digest();
    return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
  };
  const now = () => Math.floor(Date.now() / 30_000);
  let last = 0;
  return {
    async code() {
      last = Math.max(last + 1, Math.floor((Date.now() - 20_000) / 30_000)); // the one before, while it is good for ten seconds more
      while (last > now() + 1) await new Promise((r) => setTimeout(r, 500));
      return at(last);
    },
    /** One that is good at no moment around now. */
    wrong() {
      const good = [-3, -2, -1, 0, 1, 2, 3].map((d) => at(now() + d));
      return ['000000', '111111', '222222', '333333', '444444', '555555', '666666', '777777'].find((c) => !good.includes(c));
    },
  };
}

/** A new restaurant with a certified register, its manager and a cashier (two sessions). Everything in it is fictitious. `business`: what differs in its registration. */
export async function restaurant(title, business = {}) {
  const password = `Essai-${crypto.randomBytes(8).toString('hex')}`;
  const [patron, caisse] = [`patron-${run}`, `caisse-${run}`];
  await api('POST', '/operators/register', { name: `Restaurant ${title} ${run} (données fictives)`, neq: String(crypto.randomInt(1_000_000_000, 9_999_999_999)), noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001', adminUsername: patron, adminPassword: password, adminFirstName: 'Patronne', adminLastName: 'Essai', address: '1 rue Exemple', city: 'Montréal', postalCode: 'H2X 1Y4', ...business });
  const boss = await api('POST', '/auth/login', { username: patron, password });
  const device = await api('POST', '/devices', { serialNumber: `ESSAI-${run.toUpperCase()}`, name: 'Caisse essai', fileNumber: 'ER0001', authorizationCode: 'ABCD-1234' }, boss.accessToken);
  await api('POST', `/devices/${device.id}/certificate`, {}, boss.accessToken);
  await api('POST', '/operators/users', { username: caisse, password, firstName: 'Hélène', lastName: 'Roy' }, boss.accessToken);
  const first = await api('POST', '/auth/login', { username: caisse, password });
  const cashier = await api('PUT', '/auth/password', { currentPassword: password, newPassword: `${password}-2` }, first.accessToken);
  const sell = (description, unitPriceCents, by = boss, extra = {}) => api('POST', '/transactions', { deviceId: device.id, items: [{ description, quantity: '1', unitPriceCents, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP', ...extra }, by.accessToken);
  return { boss: { ...boss, password }, cashier: { ...cashier, password: `${password}-2` }, device, sell };
}

/** A page of someone who is already signed in. Refused requests are written in the log. */
export async function signedIn(browser, session, options = {}) {
  const context = await browser.newContext({ locale: 'fr-CA', acceptDownloads: true, viewport: { width: 1280, height: 900 }, ...options });
  context.on('response', (r) => { if (r.status() >= 400) console.log(`      ${r.status()} ${r.request().method()} ${r.url()}`); });
  await context.addInitScript(([t, u]) => { localStorage.setItem('takatak_token', t); localStorage.setItem('takatak_user', u); }, [session.accessToken, JSON.stringify(session.user)]);
  return (onScreen = await context.newPage());
}

const browsers = [];
/** A browser; `options`: what it is started with (a camera that films an invoice, check-scan). Closed at the end of the check. Its
 * pages do without the worker of the site (public/sw.js), which has its own check: check-offline. */
export async function launch(options = {}) {
  const browser = await chromium.launch(options);
  browsers.push(browser);
  const open = browser.newContext.bind(browser);
  browser.newContext = (o = {}) => open({ serviceWorkers: 'block', ...o, extraHTTPHeaders: { ...ADDRESS, ...o.extraHTTPHeaders } });
  return browser;
}

/** Runs the check in a browser, then prints the result; the exit code says whether everything passed. */
export async function main(body, options) {
  try {
    await body(await launch(options));
  } catch (e) {
    check('unexpected error', false, e instanceof Error ? e.message : String(e));
    if (onScreen) await shot(onScreen, 'error').catch(() => undefined);
  } finally {
    await Promise.all(browsers.map((b) => b.close()));
  }
  const failed = results.filter((ok) => !ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed · screenshots: ${out}`);
  process.exit(failed ? 1 : 0);
}
