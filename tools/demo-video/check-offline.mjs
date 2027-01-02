#!/usr/bin/env node
/**
 * Browser check of a page that is opened, or opened again, without a connection, against a running stack (SIMULATOR): what it says,
 * the started sale that waits, and the page that comes back by itself; then that nothing else of the site is kept in the browser.
 *
 *   node tools/demo-video/check-offline.mjs <demo.json with {"web": "..."}> [<screenshots dir>]     (needs the axe-core package)
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

await main(async (browser) => {
  const { boss, sell } = await restaurant('Sans connexion');
  await sell('Café', 300);
  const p = await signedIn(browser, boss, { serviceWorkers: 'allow', viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  const net = p.context();
  const title = p.getByRole('heading', { level: 1 });
  const ready = () => p.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })); });

  // 1. A sale is started; the connection is cut; someone reloads the page.
  await p.goto(`${web}/transactions/new`, { waitUntil: 'networkidle' });
  await ready();
  await p.locator('#item-0-description').fill('Tourtière du lac');
  await p.locator('#item-0-price').fill('18.50');
  await net.setOffline(true);
  await p.reload().catch(() => undefined);
  check('without a connection, the page says what happens instead of an error of the browser', await visible(p.getByText('Le service ne répond pas')) && new URL(p.url()).pathname === '/transactions/new');
  check('and that the sale is not lost, and what to try', await visible(p.getByText('Une vente commencée n’est pas perdue')) && await visible(p.getByText('partage de connexion d’un téléphone')));
  check('on a phone, it fits', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await p.evaluate(axe);
  const faults = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`));
  check('everyone can read it', !faults.length, faults.join(' | '));
  await shot(p, '1-cut');
  await p.getByRole('button', { name: 'Réessayer' }).click();
  await p.waitForTimeout(1500);
  check('« Réessayer » while it is still cut: the page stays', plain(await title.innerText()) === 'Le service ne répond pas');
  await net.setOffline(false);
  check('the connection is back: the page too, by itself, with the sale', await becomes(() => p.locator('#item-0-description').inputValue({ timeout: 500 }), 'Tourtière du lac') && await p.locator('#item-0-price').inputValue() === '18.50');

  // 2. Another page of the menu, in the language that was chosen.
  await p.evaluate(() => localStorage.setItem('qcmev_lang', 'en'));
  await p.goto(`${web}/transactions`, { waitUntil: 'networkidle' });
  await net.setOffline(true);
  await p.goto(`${web}/closings`).catch(() => undefined);
  check('in the language of the person', await visible(p.getByText('The service does not answer')) && await p.evaluate(() => document.documentElement.lang) === 'en-CA');
  await net.setOffline(false);
  check('it leads to the page that was asked for', await visible(p.getByRole('heading', { name: 'Close the register' })) && new URL(p.url()).pathname === '/closings');

  // 3. What the browser keeps of the site.
  const kept = await p.evaluate(async () => { const all = []; for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) all.push(new URL(r.url).pathname); return all; });
  check('one page is kept, the same for everyone: no sale, no answer of the server', JSON.stringify(kept) === '["/hors-ligne.html"]', JSON.stringify(kept));
  const missing = await p.goto(`${web}/nulle-part`);
  check('a page that does not exist is still said by the site', missing.status() === 404 && await visible(p.getByRole('heading', { level: 1, name: 'This page does not exist' })));
  const served = await fetch(`${web}/sw.js`);
  check('a new version of the site is never held back', /javascript/.test(served.headers.get('content-type') ?? '') && /max-age=0|no-cache|no-store/.test(served.headers.get('cache-control') ?? ''), `${served.headers.get('content-type')}, ${served.headers.get('cache-control')}`);
});
