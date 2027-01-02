#!/usr/bin/env node
/**
 * Browser check of a corrected invoice, against a running stack (SIMULATOR): a mistake on a paid receipt, its credit note and the
 * right receipt, what the customer is owed, both documents printed, a lost answer, two screens, electronic, a phone.
 *
 *   node tools/demo-video/check-correct.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const SALE = /\/transactions\/[0-9a-f-]{36}(\?next=|$)/;

await main(async (browser) => {
  const { boss, cashier, device } = await restaurant('Correction');
  const sell = (extra = {}) => api('POST', '/transactions', { deviceId: device.id, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 12990, tax: 'FP' }, { description: 'Café filtre', quantity: '2', unitPriceCents: 275, tax: 'FP' }], paymentMode: 'CRE', serviceType: 'TBL', tableNumber: '7', tipCents: 500, ...extra }, boss.accessToken);
  const read = (id) => api('GET', `/transactions/${id}`, undefined, boss.accessToken);
  const open = async (page, id) => { await page.goto(`${web}/transactions/${id}`); await page.getByTestId('receipt').waitFor(); };
  const fix = (page) => page.getByRole('link', { name: 'Corriger', exact: true });
  const issue = (page) => page.getByRole('button', { name: /Émettre/ }).locator('visible=true');
  const receipt = async (page) => plain(await page.getByTestId('receipt').innerText());
  const shown = async (page) => { await page.waitForURL((u) => SALE.test(u.pathname + u.search), { timeout: 20_000 }); await page.getByTestId('receipt').waitFor(); };
  const printer = () => { window.papers = []; window.print = () => { window.papers.push(document.querySelector('[data-printing]')?.innerText ?? ''); }; };
  const papers = (page) => page.evaluate(() => window.papers);

  // 1. 129,90 $ for a poutine at 12,99 $.
  const sale = await sell();
  const p = await signedIn(browser, boss);
  await p.addInitScript(printer);
  await open(p, sale.id);
  await fix(p).click();
  await p.getByRole('heading', { name: `Corriger la facture ${sale.noTrans}` }).waitFor();
  const price = p.locator('#item-0-price');
  check('the form shows the receipt as it is', await price.inputValue() === '129.9' && await p.locator('#item-1-quantity').inputValue() === '2' && await p.getByLabel('Mode de paiement').inputValue() === 'CREDIT_CARD' && await p.getByLabel('Pourboire ($)').inputValue() === '5' && await p.getByLabel('N° de table').inputValue() === '7');
  check('nothing changed: nobody owes anything', (await p.getByTestId('owed').count()) === 0);
  await price.fill('12.99');
  const owed = plain(await p.getByTestId('owed').innerText()).replace(/\s+/g, ' ');
  await p.getByLabel('Nom du client, pour la note de crédit').fill('Marie Exemple');
  await shot(p, '1-form');
  await issue(p).click();
  await shown(p);
  const text = await receipt(p);
  check('first the credit note, for all of the wrong receipt', ['NOTE DE CRÉDIT', 'Crédité à : Marie Exemple', 'Paiement : Carte de crédit'].every((l) => text.includes(l)) && /1 x Poutine\s+-129,90 \$ FP/.test(text));
  check('it is printed', await becomes(async () => (await papers(p)).map((x) => /NOTE DE CRÉDIT/.test(x)), [true]));
  await shot(p, '2-credit-note');
  await p.getByRole('button', { name: 'Continuer : la facture corrigée' }).click();
  await p.getByText(/^Corrige la facture/).waitFor();
  const right = await receipt(p);
  check('then the right receipt, which says what it is', right.includes('Facture corrigée') && right.includes(`transaction ${sale.noTrans}`) && /1 x Poutine\s+12,99 \$ FP/.test(right) && right.includes('Pourboire'));
  const difference = (sale.totalCents - (await read((await read(sale.id)).correctedBy.id)).totalCents) / 100;
  check('the form had said what to give back to the customer', owed === `À rendre au client ${difference.toFixed(2).replace('.', ',')} $`, owed);
  check('it is printed too, and nothing else is left to do', await becomes(async () => (await papers(p)).map((x) => /Facture corrigée/.test(x)), [false, true]) && (await p.getByTestId('next').count()) === 0);
  await shot(p, '3-corrected');

  // 2. The wrong receipt afterwards.
  await p.getByTestId('linked').getByRole('link').click();
  await p.getByText(/^Corrigée par la facture/).waitFor();
  check('the wrong one leads to both, and is neither corrected nor refunded again', await visible(p.getByText(/^Note de crédit .* : -/)) && (await fix(p).count()) === 0 && (await p.getByRole('button', { name: 'Note de crédit', exact: true }).count()) === 0);
  await p.goto(`${web}/transactions/${sale.id}/correct`);
  check('its correction page leads back to it', await becomes(() => Promise.resolve(new URL(p.url()).pathname), `/transactions/${sale.id}`));

  // 3. Only the payment was wrong; the answer is lost.
  const second = await sell({ tipCents: null });
  await open(p, second.id);
  await fix(p).click();
  await p.getByLabel('Mode de paiement').selectOption('DEBIT_CARD');
  await p.route('**/correct', async (route) => { await route.fetch(); await route.abort('connectionreset'); }, { times: 2 });
  await issue(p).click();
  await p.getByText("La réponse n'est pas arrivée. Appuyez de nouveau : rien ne partira deux fois.").waitFor();
  await issue(p).click();
  await shown(p);
  const fixed = await read((await read(second.id)).correctedBy.id);
  check('a lost answer: pressed again, one credit note and one receipt', (await read(second.id)).creditNotes.length === 1 && fixed.paymentMode === 'DEB' && fixed.totalCents === second.totalCents);

  // 4. Two screens.
  const third = await sell();
  const q = await signedIn(browser, boss);
  await q.addInitScript(printer);
  for (const page of [p, q]) { await page.goto(`${web}/transactions/${third.id}/correct`); await page.locator('#item-0-price').fill('12.99'); }
  await issue(q).click();
  await shown(q);
  await issue(p).click();
  check('two screens: the second one is told', await visible(p.getByText('Cette facture est déjà corrigée, depuis un autre écran.', { exact: false })) && (await read(third.id)).creditNotes.length === 1);

  // 5. Electronic, on a phone.
  const fourth = await sell({ printFormat: 'ELE' });
  const m = await signedIn(browser, boss, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await m.addInitScript(printer);
  await open(m, fourth.id);
  await fix(m).click();
  await m.locator('#item-0-price').fill('150');
  check('what the customer still owes; it fits on a phone', plain(await m.getByTestId('owed').innerText()).startsWith('À recevoir du client') && await m.evaluate(() => document.documentElement.scrollWidth <= 360));
  await shot(m, '4-phone');
  await issue(m).click();
  check('electronic: the name for the credit note is required', await m.getByLabel('Nom du client, pour la note de crédit').evaluate((e) => e.validity.valueMissing));
  await m.getByLabel('Nom du client, pour la note de crédit').fill('Jean Exemple');
  await issue(m).click();
  await shown(m);
  const toSend = await visible(m.getByTestId('sending'));
  await m.getByRole('button', { name: 'Continuer : la facture corrigée' }).click();
  await m.getByText(/^Corrige la facture/).waitFor();
  check('both are to be sent, and nothing is printed', toSend && await visible(m.getByTestId('sending')) && (await papers(m)).length === 0);

  // 6. Who may correct.
  const c = await signedIn(browser, cashier);
  await open(c, (await sell()).id);
  check('a cashier has no such button', await c.getByRole('button', { name: 'Imprimer', exact: true }).isVisible() && (await fix(c).count()) === 0);
});
