#!/usr/bin/env node
/**
 * Browser check of refunds, against a running stack (SIMULATOR): a part of a sale, each item once, the amount announced and the
 * one given back, two screens, a lost answer, the customer's name, a phone.
 *
 *   node tools/demo-video/check-refund.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const SALE = /\/transactions\/[0-9a-f-]{36}$/;

await main(async (browser) => {
  const { boss, cashier, device } = await restaurant('Remboursement');
  const sell = (items, extra = {}) => api('POST', '/transactions', { deviceId: device.id, items: items.map(([description, quantity, unitPriceCents]) => ({ description, quantity, unitPriceCents, tax: 'FP' })), paymentMode: 'DEB', serviceType: 'CMP', ...extra }, boss.accessToken);
  const read = (id) => api('GET', `/transactions/${id}`, undefined, boss.accessToken);
  const open = async (page, id) => { await page.goto(`${web}/transactions/${id}`); await page.getByTestId('receipt').waitFor(); };
  const issued = async (page, from) => { await page.waitForURL((u) => SALE.test(u.pathname) && !u.pathname.endsWith(from), { timeout: 20_000 }); await page.getByText(/^Rembourse la facture/).waitFor(); return new URL(page.url()).pathname.split('/').pop(); };
  const card = (page) => page.getByTestId('refund');
  const button = (page) => page.getByRole('button', { name: 'Note de crédit', exact: true });
  const send = (page) => card(page).getByRole('button', { name: /^Rembourser/ });
  const receipt = async (page) => plain(await page.getByTestId('receipt').innerText());
  const printer = () => { window.papers = 0; window.print = () => { window.papers += 1; }; };

  // 1. One beer out of three.
  const sale = await sell([['Bière blonde', '3', 725], ['Poutine', '1', 1299], ['Café filtre', '1', 275]]);
  const p = await signedIn(browser, boss);
  await p.addInitScript(printer);
  await open(p, sale.id);
  await button(p).click();
  const all = card(p).getByLabel('Tout ce qui reste');
  const beer = card(p).getByLabel('Bière blonde', { exact: true });
  const beers = card(p).getByLabel('Quantité à rembourser : Bière blonde');
  check('the whole sale is ticked at first, for what the customer paid', await all.isChecked() && plain(await send(p).innerText()) === `Rembourser ${(sale.totalCents / 100).toFixed(2).replace('.', ',')} $`, plain(await send(p).innerText()));
  check('refunded as it was paid, by default', await card(p).getByLabel('Remboursé par').inputValue() === 'DEB');
  await all.uncheck();
  check('nothing ticked: nothing to send', await send(p).isDisabled());
  await beer.check();
  await beers.fill('4');
  check('more than what was sold is refused', await visible(card(p).getByText('Une quantité est vide, ou dépasse ce qui reste.')) && await send(p).isDisabled());
  await beers.fill('1');
  check('one beer, at the price of one', await visible(card(p).getByText('7,25 $', { exact: true })));
  await card(p).getByLabel('Remboursé par').selectOption('ARG');
  await card(p).getByLabel('Nom du client').fill('Marie Exemple');
  await shot(p, '1-one-beer');
  const announced = plain(await send(p).innerText());
  await send(p).click();
  const note = await issued(p, sale.id);
  const text = await receipt(p);
  check('the credit note says what, how and to whom', ['NOTE DE CRÉDIT', 'Paiement : Argent comptant', 'Crédité à : Marie Exemple'].every((l) => text.includes(l)) && /1 x Bière blonde\s+-7,25 \$ FP/.test(text));
  const given = await read(note);
  check('it gives back what was announced: cash, to the nearest five cents, and the credit note says so', announced === 'Rembourser 8,35 $' && given.totalCents === -833 && given.amountDueCents === -835 && /Montant ajusté :\s+-0,02 \$\nMontant dû :\s+-8,35 \$/.test(text), announced);
  check('and is printed at once', await becomes(() => p.evaluate(() => window.papers), 1));
  await shot(p, '2-credit-note');

  // 2. The sale afterwards; the rest.
  await p.getByTestId('linked').getByRole('link').click();
  await p.getByText(/^Note de crédit .* : -/).waitFor();
  await button(p).click();
  check('the sale shows its credit note, and only what is left', p.url().endsWith(sale.id) && await card(p).getByText('sur 2').isVisible() && await beers.inputValue() === '2');
  await shot(p, '3-what-is-left');
  await card(p).getByLabel('Poutine', { exact: true }).uncheck();
  await send(p).click();
  await issued(p, sale.id);
  await open(p, sale.id);
  await button(p).click();
  check('what is given back is no longer offered', await beer.isDisabled() && (await card(p).getByText('Remboursé', { exact: true }).count()) === 2 && await card(p).getByLabel('Poutine', { exact: true }).isChecked());

  // 3. Another screen refunds the poutine meanwhile.
  const q = await signedIn(browser, boss);
  await q.addInitScript(printer);
  await open(q, sale.id);
  await button(q).click();
  await send(q).click();
  await issued(q, sale.id);
  await send(p).click();
  check('two screens: the second one learns it, and gives nothing back', await visible(p.getByText("Un de ces articles vient d'être remboursé depuis un autre écran. Voici ce qui reste.")) && await becomes(() => button(p).count(), 0));
  const after = await read(sale.id);
  check('three credit notes, for exactly what the customer paid', after.creditNotes.length === 3 && after.creditNotes.reduce((s, n) => s + n.totalCents, 0) === -sale.totalCents && after.status === 'CREDITED', JSON.stringify(after.creditNotes.map((n) => n.totalCents)));

  // 4. The answer is lost, and the choice changes before the next try.
  const second = await sell([['Steak frites', '1', 2899], ['Tarte au sucre', '1', 650]]);
  await open(p, second.id);
  await button(p).click();
  await card(p).getByLabel('Steak frites', { exact: true }).uncheck();
  await p.route('**/credit-note', async (route) => { await route.fetch(); await route.abort('connectionreset'); }, { times: 2 });
  await send(p).click();
  await card(p).getByText("La réponse n'est pas arrivée. Appuyez de nouveau : rien ne partira deux fois.").waitFor();
  await card(p).getByLabel('Steak frites', { exact: true }).check();
  await send(p).click();
  check('the first one was issued: the page says so, and keeps only the rest', await visible(p.getByText(/^La transaction \d+ était déjà émise : sa réponse s'était perdue/)) && await visible(p.getByText(/^Note de crédit .* : -7,4/)) && (await read(second.id)).creditNotes.length === 1);
  await send(p).click();
  await issued(p, second.id);
  check('the rest is refunded, once', (await read(second.id)).creditNotes.length === 2 && (await read(second.id)).left.totalCents === 0);

  // 5. Electronic, on a phone.
  const third = await sell([['Menu du jour, avec un nom assez long pour tenir sur deux lignes', '2', 2150], ['Thé', '1', 300]], { printFormat: 'ELE' });
  const m = await signedIn(browser, boss, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await open(m, third.id);
  await button(m).click();
  check('it fits on a phone', await m.evaluate(() => document.documentElement.scrollWidth <= 360));
  await shot(m, '4-phone');
  await send(m).click();
  const name = card(m).getByLabel('Nom du client');
  check('electronic: the name cannot be written by hand, so it is required', await name.evaluate((e) => e.validity.valueMissing) && m.url().endsWith(third.id));
  await name.fill('Jean Exemple');
  await send(m).click();
  await issued(m, third.id);
  check('the electronic credit note is to be sent, with the name and no blank to fill', await visible(m.getByTestId('sending')) && (await receipt(m)).includes('Crédité à : Jean Exemple') && !(await receipt(m)).includes('____'));

  // 6. Who may refund.
  const fourth = await sell([['Soupe', '1', 600]]);
  const c = await signedIn(browser, cashier);
  await open(c, fourth.id);
  check('a cashier has no refund button', await c.getByRole('button', { name: 'Imprimer', exact: true }).isVisible() && (await button(c).count()) === 0);
});
