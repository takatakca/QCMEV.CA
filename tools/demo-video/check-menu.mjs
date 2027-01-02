#!/usr/bin/env node
/**
 * Browser check of the menu of the restaurant, against a running stack (SIMULATOR): a pasted list, one item added, changed, moved,
 * sold out, removed; then sales made by choosing items, at the counter, at a table and on a phone.
 *
 *   node tools/demo-video/check-menu.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const SALE = /\/transactions\/[0-9a-f-]{36}$/;
const LIST = `Entrées
Soupe du jour ...... 6,95 $
Salade du chef\t9,50
Plats
Poutine 12,99
Poutine italienne 14,99
Burger maison $15.50
Pizza du chef 18,00
Boissons
Café filtre 2,75
Café glacé 4,50
Thé 2,50
Jus d'orange 3,25
Eau pétillante 3,00
Desserts
Crème brûlée 7,95
Tarte au sucre 5,75
poutine 13,99
Demandez nos suggestions du jour`;

await main(async (browser) => {
  const { boss, cashier, device } = await restaurant('Menu');
  const menu = async () => (await api('GET', '/menu', undefined, boss.accessToken)).items;
  const named = async (name) => (await menu()).find((i) => i.name === name);
  const read = (id) => api('GET', `/transactions/${id}`, undefined, boss.accessToken);
  const silent = () => { window.print = () => {}; };

  // 1. An empty menu, then a whole list.
  const p = await signedIn(browser, boss);
  await p.addInitScript(silent);
  await p.goto(`${web}/transactions/new`);
  await p.getByTestId('no-menu').getByRole('link', { name: 'créez votre menu' }).click();
  await p.getByTestId('menu-empty').waitFor();
  check('without a menu, a manager is led from the sale to the page that makes one', (await p.title()) === 'Menu · Takatak MEV' && await visible(p.getByText('Votre menu est vide.')));
  await p.getByRole('button', { name: 'Coller une liste' }).click();
  await p.getByLabel('Votre liste').fill(LIST);
  const preview = plain(await p.getByTestId('menu-preview').innerText());
  check('what was read is shown before it is added, and so is what was not', ['Articles lus : 13', 'Entrées : Soupe du jour 6,95 $ · Salade du chef 9,50 $', 'laissées de côté : Demandez nos suggestions du jour', 'seul le premier est gardé : poutine'].every((t) => preview.includes(t)), preview.replace(/\n/g, ' | '));
  await shot(p, '1-paste');
  await p.getByRole('button', { name: 'Ajouter au menu (13)' }).click();
  await p.getByText('Ajoutés : 13. Mis à jour : 0.').waitFor();
  const headings = (page) => page.getByTestId('menu-category').getByRole('heading').allInnerTexts();
  const row = (page, name) => page.getByTestId('menu-row').filter({ hasText: name }).first();
  check('the menu is there, by category, in the order of the list', JSON.stringify(await headings(p)) === JSON.stringify(['Entrées', 'Plats', 'Boissons', 'Desserts']) && (await p.getByTestId('menu-row').count()) === 13);

  // 2. One item at a time.
  await p.getByRole('button', { name: '+ Ajouter un article' }).click();
  const form = p.getByTestId('menu-form');
  await form.getByLabel('Nom, comme sur la facture').fill('Pain');
  await form.getByLabel('Prix, avant taxes').fill('quatre');
  await form.getByRole('button', { name: 'Enregistrer' }).click();
  check('a price that is none is refused on the spot', await visible(form.getByText('Écrivez un prix, par exemple 12,99.')) && (await menu()).length === 13);
  await form.getByLabel('Prix, avant taxes').fill('4');
  await form.getByLabel('Taxe', { exact: true }).selectOption('NON');
  await form.getByRole('button', { name: 'Enregistrer' }).click();
  await p.getByText('Ajoutés : 1. Mis à jour : 0.').waitFor();
  check('added; the form waits for the next one', plain(await row(p, 'Pain').innerText()).includes('4,00 $ · Sans taxe') && await becomes(() => p.evaluate(() => [document.activeElement?.id, document.activeElement?.value]), ['name-new', '']));
  await form.getByRole('button', { name: 'Annuler' }).click();
  await p.getByRole('button', { name: 'Modifier (Thé)' }).click();
  await form.getByLabel('Nom, comme sur la facture').fill('café FILTRE');
  await form.getByRole('button', { name: 'Enregistrer' }).click();
  check('two items cannot have the same name', await visible(p.getByText('Un autre article du menu a déjà ce nom.')));
  await form.getByRole('button', { name: 'Annuler' }).click();
  await p.getByRole('button', { name: 'Modifier (Poutine)' }).click();
  await form.getByLabel('Prix, avant taxes').fill('13,49');
  await form.getByRole('button', { name: 'Enregistrer' }).click();
  check('its price changes', await becomes(async () => plain(await row(p, 'Poutine').innerText()).includes('13,49 $'), true) && (await form.count()) === 0);
  await p.getByRole('button', { name: 'Monter Desserts' }).click();
  check('a category moves up', await becomes(() => headings(p), ['Entrées', 'Plats', 'Desserts', 'Boissons', 'Sans catégorie']));
  await p.getByRole('button', { name: 'Modifier (Burger maison)' }).click();
  await form.getByRole('button', { name: 'Monter Burger maison' }).click();
  check('an item moves up in its category', await becomes(async () => (await menu()).filter((i) => i.category === 'Plats').map((i) => i.name), ['Poutine', 'Burger maison', 'Poutine italienne', 'Pizza du chef']));
  await form.getByRole('button', { name: 'Annuler' }).click();
  await api('POST', '/menu', { items: [{ name: 'Muffin', unitPriceCents: 350, category: 'Desserts' }] }, boss.accessToken);
  await p.getByRole('button', { name: 'Monter Plats' }).click();
  check('changed from another screen meanwhile: said, and shown', await visible(p.getByText("Le menu vient d'être modifié depuis un autre écran. Le voici.")) && await visible(row(p, 'Muffin')));
  await p.getByRole('button', { name: 'Modifier (Muffin)' }).click();
  await form.getByRole('button', { name: 'Retirer' }).click();
  await p.getByRole('alertdialog').getByRole('button', { name: 'Retirer' }).click();
  check('removed, once it is confirmed', await becomes(async () => [(await menu()).some((i) => i.name === 'Muffin'), await row(p, 'Muffin').count()], [false, 0]));
  await shot(p, '2-menu');

  // 3. Someone at the register: sold out, then a sale without typing.
  const c = await signedIn(browser, cashier);
  await c.addInitScript(silent);
  await c.goto(`${web}/menu`);
  await c.getByRole('button', { name: 'Marquer épuisé (Crème brûlée)' }).click();
  check('a cashier says what is sold out, and changes nothing else', await visible(row(c, 'Crème brûlée').getByText('Épuisé', { exact: true })) && (await c.getByRole('button', { name: /Modifier|Ajouter|Coller|Monter/ }).count()) === 0);
  await c.goto(`${web}/transactions/new`);
  await c.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
  const picker = (page) => page.getByTestId('menu-picker');
  const pick = (page, name) => picker(page).getByTestId('menu-item').filter({ hasText: name }).first();
  const lines = (page) => page.getByTestId('item').evaluateAll((all) => all.map((e) => [...e.querySelectorAll('input')].map((i) => i.value)));
  const category = (page, name) => picker(page).getByRole('button', { name, exact: true });
  await picker(c).waitFor();
  check('the sale shows the menu, one category at a time', JSON.stringify(await picker(c).getByTestId('menu-item').evaluateAll((all) => all.map((e) => e.querySelector('span').textContent))) === JSON.stringify(['Soupe du jour', 'Salade du chef']));
  await category(c, 'Desserts').click();
  check('what is sold out cannot be chosen', await pick(c, 'Crème brûlée').isDisabled() && plain(await pick(c, 'Crème brûlée').innerText()).includes('Épuisé'));
  await category(c, 'Plats').click();
  await pick(c, 'Poutine').click();
  await pick(c, 'Poutine').click();
  await pick(c, 'Burger').click();
  const search = picker(c).getByLabel('Chercher un article du menu');
  await search.fill('cafe gl');
  await search.press('Enter');
  check('touched twice: two of them; found by a few letters, without accents; nothing typed by hand', JSON.stringify(await lines(c)) === JSON.stringify([['Poutine', '2', '13.49'], ['Burger maison', '1', '15.5'], ['Café glacé', '1', '4.5']]) && (await search.inputValue()) === '' && SALE.test(new URL(c.url()).pathname) === false, JSON.stringify(await lines(c)));
  check('how many are on the sale is on the item', plain(await pick(c, 'Poutine').innerText()).endsWith('2'));
  await shot(c, '3-sale');
  await c.getByRole('button', { name: 'Émettre et imprimer' }).locator('visible=true').click();
  await c.waitForURL((u) => SALE.test(u.pathname), { timeout: 20_000 });
  const text = plain(await c.getByTestId('receipt').innerText());
  check('the invoice has the items and their prices', /2 x Poutine\s+26,98 \$ FP/.test(text) && /1 x Burger maison\s+15,50 \$ FP/.test(text) && /1 x Café glacé\s+4,50 \$ FP/.test(text));
  await api('PUT', `/menu/${(await named('Poutine')).id}`, { unitPriceCents: 1999 }, boss.accessToken);
  await c.reload();
  check('a new price changes nothing on it', /2 x Poutine\s+26,98 \$ FP/.test(plain(await c.getByTestId('receipt').innerText())));

  // 4. At a table: one more for an order that is open.
  const order = await api('POST', '/transactions', { deviceId: device.id, items: [{ description: 'Thé', quantity: '1', unitPriceCents: 250, tax: 'FP' }], paymentMode: 'AUC', documentKind: 'ADDITION', printFormat: 'NON', serviceType: 'TBL', tableNumber: '5' }, cashier.accessToken);
  await c.goto(`${web}/transactions/${order.id}/revise?ajout=ligne`);
  await category(c, 'Boissons').click();
  await pick(c, 'Thé').click();
  await pick(c, 'Jus d').click();
  await c.getByRole('button', { name: 'Enregistrer la commande' }).locator('visible=true').click();
  await c.waitForURL((u) => SALE.test(u.pathname), { timeout: 20_000 });
  const version = await read(new URL(c.url()).pathname.split('/').pop());
  check('an open order takes them too', version.replaces === 1 && JSON.stringify(version.items.map((i) => [i.description, i.quantity, i.unitPriceCents])) === JSON.stringify([['Thé', '2', 250], ["Jus d'orange", '1', 325]]), JSON.stringify(version.items.map((i) => [i.description, i.quantity])));

  // 5. On a phone, with one hand.
  const m = await signedIn(browser, cashier, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await m.addInitScript(silent);
  const fits = () => m.evaluate(() => { const box = document.querySelector('main > [data-page]'); return box.scrollWidth <= box.clientWidth + 1 && [...box.querySelectorAll('button')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || (r.right <= 361 && r.height >= 32); }); });
  await m.goto(`${web}/menu`);
  await row(m, 'Poutine').waitFor();
  const page = await fits();
  await shot(m, '4-phone-menu');
  await m.goto(`${web}/transactions/new`);
  await m.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
  await category(m, 'Boissons').tap();
  await pick(m, 'Café filtre').tap();
  await pick(m, 'Café filtre').tap();
  check('on a phone: both pages fit, and the total follows at the bottom', page && await fits() && plain(await m.getByTestId('issue-bar').locator('span').first().innerText()) === '6,33 $', plain(await m.getByTestId('issue-bar').innerText()));
  await shot(m, '5-phone-sale');

  // 6. The other languages.
  await p.evaluate(() => localStorage.setItem('qcmev_lang', 'en'));
  await p.reload();
  const english = plain(await row(p, 'Crème brûlée').innerText());
  await p.evaluate(() => localStorage.setItem('qcmev_lang', 'es'));
  await p.reload();
  check('the page speaks English and Spanish', english.includes('Sold out') && english.includes('$7.95') && await visible(row(p, 'Crème brûlée').getByText('Agotado', { exact: true })) && await visible(p.getByRole('button', { name: 'Pegar una lista' })));
});
