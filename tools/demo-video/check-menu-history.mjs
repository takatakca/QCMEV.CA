#!/usr/bin/env node
/**
 * Browser check of the menus that are kept (backend/src/menu/menu-history.ts), against a running stack in SIMULATOR mode: what
 * « Menu du jour n° 1 » includes, asked for when the name does not say it; the menu of a day with what changed in it, a file for a
 * period, the way there from an invoice; who may look; on a phone, and in English.
 *
 *   node tools/demo-video/check-menu-history.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import fs from 'node:fs';
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

await main(async (browser) => {
  const { boss, cashier, sell } = await restaurant('Menus gardés');
  const menu = async () => (await api('GET', '/menu', undefined, boss.accessToken)).items;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal' }).format(new Date());
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const row = (page, name) => page.getByTestId('menu-row').filter({ hasText: name }).first();
  const kept = async (page) => (await page.getByTestId('kept-item').allInnerTexts()).map((t) => plain(t).replace(/\n+/g, ' / ').replace(/\d\d (h|:) ?\d\d|\d{1,2}:\d\d ?[ap]\.m\./g, 'HH:MM'));

  // 1. The name does not say what is served: the form asks for it.
  const p = await signedIn(browser, boss);
  await p.goto(`${web}/menu`);
  await button(p, '+ Ajouter un article').click();
  const form = p.getByTestId('menu-form');
  const contents = form.getByLabel('Ce qu’il comprend');
  await form.getByLabel('Nom, comme sur la facture').fill('Poutine');
  check('« Poutine » says it all: nothing more is asked, but it can be told', await contents.count() === 0 && await visible(button(form, '+ Ce qu’il comprend')));
  await form.getByLabel('Nom, comme sur la facture').fill('Menu du jour n° 1');
  check('« Menu du jour n° 1 » does not: what it includes, and why', await visible(contents) && /Revenu Québec demande de les garder/.test(plain(await form.innerText())));
  await form.getByLabel('Prix, avant taxes').fill('18,95');
  await contents.fill('Soupe aux légumes\n\n  Poulet rôti\nCafé');
  await shot(p, '1-form');
  await button(form, 'Enregistrer').click();
  await p.getByText('Ajoutés : 1. Mis à jour : 0.').waitFor();
  check('it is on the menu, with what it includes', await becomes(async () => plain(await row(p, 'Menu du jour n° 1').getByTestId('contents').innerText()), 'Soupe aux légumes, Poulet rôti, Café'));
  check('the form waits for the next one, empty', await form.getByLabel('Nom, comme sur la facture').inputValue() === '' && await contents.count() === 0);
  await api('POST', '/menu', { items: [{ name: "Table d'hôte n° 2", unitPriceCents: 3200 }, { name: 'Poutine', unitPriceCents: 1299 }] }, boss.accessToken);
  await p.reload();
  const ask = button(p, "Dites ce qu’il comprend (Table d'hôte n° 2)");
  check('a list was pasted without it: the page asks, for that one only', await visible(ask) && await p.getByRole('button', { name: /^Dites ce qu’il comprend/ }).count() === 1);
  await ask.click();
  await contents.fill('Saumon\nVerre de vin');
  await button(form, 'Enregistrer').click();
  check('told: it asks no more', await becomes(() => p.getByRole('button', { name: /^Dites ce qu’il comprend/ }).count(), 0) && await visible(row(p, "Table d'hôte n° 2").getByText('Saumon, Verre de vin')));

  // 2. It changes; an invoice was issued before.
  const sale = await sell('Menu du jour n° 1', 1895);
  await button(p, 'Modifier (Menu du jour n° 1)').click();
  await contents.fill('Potage\nPâtes');
  await form.getByLabel('Prix, avant taxes').fill('19,95');
  await button(form, 'Enregistrer').click();
  await visible(row(p, 'Menu du jour n° 1').getByText('Potage, Pâtes'));
  await button(p, 'Modifier (Poutine)').click();
  await button(form, 'Retirer').click();
  await p.getByRole('alertdialog').getByRole('button', { name: 'Retirer' }).click();
  await becomes(async () => (await menu()).length, 2);
  await p.goto(`${web}/transactions/${sale.id}`);
  await p.getByTestId('menu-of-day').click();
  await p.waitForURL((u) => u.pathname === '/menu/history' && u.searchParams.get('on') === today);
  await p.getByTestId('kept-item').first().waitFor();
  const all = await kept(p);
  check('from an invoice, the menu of that day: both versions, and when each one was true', JSON.stringify(all.filter((t) => t.startsWith('Menu du jour'))) === JSON.stringify(['Menu du jour n° 1 de HH:MM à HH:MM / Soupe aux légumes / Poulet rôti / Café / 18,95 $', 'Menu du jour n° 1 à partir de HH:MM / Potage / Pâtes / 19,95 $']), all.join(' | '));
  check('an item that is gone is still there, until the time it was removed', all.some((t) => /^Poutine de HH:MM à HH:MM \/ 12,99 \$$/.test(t)), all.join(' | '));
  await shot(p, '2-day');
  await p.getByLabel('Chercher un article').fill('table');
  check('found by its name', await becomes(async () => (await kept(p)).map((t) => t.slice(0, 12)), ["Table d'hôte", "Table d'hôte"]));
  await p.getByLabel('Chercher un article').fill('');

  // 3. Another day; a file.
  await p.getByLabel('Le menu du').fill(yesterday);
  check('the day before: nothing was kept yet, and it says so', await visible(p.getByText('Votre menu était vide ce jour-là, ou n’était pas encore gardé ici.')) && new URL(p.url()).searchParams.get('on') === yesterday);
  check('no day to come can be asked', await p.getByLabel('Le menu du').getAttribute('max') === today);
  const [file] = await Promise.all([p.waitForEvent('download'), p.getByTestId('kept-export').getByRole('button', { name: 'Télécharger (CSV)' }).click()]);
  const text = fs.readFileSync(await file.path(), 'utf8');
  const csv = text.trim().split('\r\n'); // without its byte-order mark
  check('a file with every version, for a spreadsheet', file.suggestedFilename() === `menus-${today.slice(0, 4)}-01-01-au-${today}.csv` && text.startsWith('\uFEFF') && csv[0] === 'Du;Au;Article;Comprend;Boissons;Catégorie;Prix avant taxes;Taxe' && csv.length === 6 && csv.some((l) => l.includes(';Menu du jour n° 1;Soupe aux légumes, Poulet rôti, Café;;;18,95;TPS et TVQ')), `${csv.length} lines`);

  // 4. Who may look, in which language, on what.
  const c = await signedIn(browser, cashier, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await c.goto(`${web}/menu`);
  await row(c, 'Menu du jour n° 1').waitFor();
  check('a cashier sees what it includes, to answer a customer, and no way to the past menus', await visible(c.getByText('Potage, Pâtes')) && await c.getByRole('link', { name: 'Menus gardés' }).count() === 0);
  await c.goto(`${web}/transactions/${sale.id}`);
  await c.getByText('Numéro MEV-WEB').waitFor();
  check('nor from an invoice', await c.getByTestId('menu-of-day').count() === 0);
  await c.goto(`${web}/menu/history`);
  check('their address says whom they are for', await visible(c.getByText('Les menus gardés sont réservés aux gérants et aux administrateurs.')) && await c.getByTestId('kept-export').count() === 0);

  const m = await signedIn(browser, boss, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await m.goto(`${web}/menu/history`);
  await m.getByTestId('kept-item').first().waitFor();
  check('on a phone, it all fits', await m.evaluate(() => [...document.querySelectorAll('main *')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1; })));
  await shot(m, '3-phone');
  await p.goto(`${web}/menu/history`);
  await p.getByRole('button', { name: 'en', exact: false }).first().click();
  check('in English too', await visible(p.getByRole('heading', { name: 'Past menus' })) && await becomes(async () => (await kept(p)).filter((t) => t.startsWith('Menu du jour')).map((t) => /from HH:MM to HH:MM/.test(t)), [true, false]) && await p.title() === 'Past menus · Takatak MEV');
  await p.goto(`${web}/menu`);
  check('the way there, from the menu', await visible(p.getByRole('link', { name: 'Past menus' })));
});
