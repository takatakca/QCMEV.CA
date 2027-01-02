#!/usr/bin/env node
/**
 * Browser check of the bills and of the sales that come to nothing (backend/src/transactions/bills.ts), against a running
 * stack (SIMULATOR): table service as Revenu Québec publishes it (the order is recorded, added to, printed, then paid), an
 * addition revised after the customer has it, a customer who leaves without paying, an estimate refused, an entry left aside
 * that comes back and is cancelled, what the list and the activity log say.
 *
 *   node tools/demo-video/check-bills.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };

await main(async (browser) => {
  const { boss, cashier, sell } = await restaurant('Additions');
  const bill = (documentKind, tableNumber) => sell("Table d'hôte", 4800, boss, { documentKind, serviceType: 'TBL', tableNumber });
  const sale = (id) => api('GET', `/transactions/${id}`, undefined, boss.accessToken);
  const idOf = (page) => page.url().split('/').pop();
  const moved = (page, from) => page.waitForURL((u) => /\/transactions\/[0-9a-f-]{36}$/.test(u.pathname) && u.href !== from, { timeout: 20_000 });
  const open = async (session, options) => {
    const page = await signedIn(browser, session, options);
    await page.addInitScript(() => { window.printed = 0; window.print = () => { window.printed += 1; window.dispatchEvent(new Event('afterprint')); }; });
    return page;
  };
  const paper = (page) => page.locator('.receipt').innerText().then(plain);
  const printed = (page) => page.evaluate(() => window.printed);
  const supports = (page, id) => page.locator(`#${id} option`).evaluateAll((options) => options.map((o) => o.value).join());
  const fits = (page) => page.evaluate(() => [...document.querySelectorAll('main *')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1; }));
  const waiting = (page) => page.getByTestId('open-bill');
  const button = (page, name) => page.getByRole('button', { name, exact: true });

  // 1. At a table, on a phone: the order is recorded and sent as soon as it is taken, and nothing is printed.
  const t = await open(cashier, PHONE);
  const newSale = () => t.goto(`${web}/transactions/new`, { waitUntil: 'networkidle' });
  const orderFor = async (table, name, price) => {
    await t.getByLabel('Service').selectOption('TBL');
    await t.getByLabel('N° de table').fill(table);
    await t.locator('#item-0-description').fill(name);
    await t.locator('#item-0-price').fill(price);
  };
  const record = async () => {
    const from = t.url();
    await t.getByRole('button', { name: /Enregistrer la commande/ }).tap();
    await moved(t, from);
    return sale(idOf(t));
  };
  await newSale();
  check('at the counter the customer is always given the invoice: « none » is not offered, and no table is asked', await supports(t, 'printFormat') === 'PAP,ELE,PEL' && await t.getByLabel('N° de table').count() === 0);
  await orderFor('7', 'Souper pour deux', '64');
  check('at a table the order is recorded first: no paper yet, no payment, no « left without paying »', await t.locator('#documentKind').inputValue() === 'ADDITION' && await t.locator('#printFormat').inputValue() === 'NON' && await t.getByLabel('Mode de paiement').isDisabled() && await button(t, 'Client parti sans payer').count() === 0);
  check('the form fits a phone', await fits(t));
  await shot(t, '1-order');
  const taken = await record();
  check('the order is sent at once, and nothing goes to the printer', taken.documentKind === 'ADDITION' && taken.printFormat === 'NON' && taken.serviceType === 'TBL' && taken.tableNumber === '7' && taken.mevStatus === 'ACCEPTED' && await printed(t) === 0);
  check('its page says that the customer does not have it yet, and offers no copy of it', await visible(t.getByText('Addition pas encore remise au client')) && await visible(t.getByRole('heading', { name: /^Addition \d+ · table 7 · / })) && await t.getByTestId('printing').getByRole('button').count() === 0 && await fits(t));
  await shot(t, '2-recorded');
  await t.goto(web);
  check('the dashboard lists the table, its amount, and that the addition is not given yet', await visible(waiting(t)) && /table 7[\s\S]*pas encore remise au client[\s\S]*73,58 \$/.test(plain(await waiting(t).innerText())), await waiting(t).innerText().catch(() => ''));
  await shot(t, '3-dashboard');

  // 2. The same table orders again: one addition, not two.
  await newSale();
  check('this phone serves tables: the next order opens the same way', await t.getByLabel('Service').inputValue() === 'TBL' && await t.locator('#printFormat').inputValue() === 'NON');
  await orderFor('7', 'Tarte au sucre', '9');
  check('the table already has an addition: it is said', await visible(t.getByTestId('already-open').getByText(/La table 7 a déjà l'addition/)));
  await shot(t, '4-already-open');
  await t.getByRole('link', { name: 'Ajouter à cette addition' }).tap();
  await t.waitForURL((u) => u.pathname === `/transactions/${taken.id}/revise`);
  check('what was typed is added to what the table had', await becomes(() => t.getByPlaceholder('Article').evaluateAll((all) => all.map((i) => i.value).join()), 'Souper pour deux,Tarte au sucre'));
  const second = await record();
  check('recorded again, in full, in place of the first one', second.replaces === 1 && second.printFormat === 'NON' && second.subtotalCents === 7300 && second.mevStatus === 'ACCEPTED');
  await newSale();
  check('and it no longer waits in the form', await t.locator('#item-0-description').inputValue() === '');
  await t.goto(web);
  await waiting(t).getByRole('link', { name: /^Ajouter/ }).tap();
  await t.waitForURL((u) => u.pathname === `/transactions/${second.id}/revise`);
  check('« Ajouter », from the dashboard: an empty line is ready to type', await visible(t.locator('#item-2-description')) && await t.locator('#item-2-description').evaluate((e) => e === document.activeElement));
  await button(t, '+ Ajouter').tap();
  await t.locator('#item-2-description').fill('Café');
  await t.locator('#item-2-price').fill('3');
  const third = await record();
  check('a line left empty is not sent', third.replaces === 2 && third.items.length === 3 && third.subtotalCents === 7600 && third.mevStatus === 'ACCEPTED');

  // 3. The meal is over: the addition is printed, once, then paid.
  await button(t, "Imprimer l'addition").tap();
  await moved(t, `${web}/transactions/${third.id}`);
  const meal = await sale(idOf(t));
  check('the addition is sent, the same as the order, and printed once', meal.printFormat === 'PAP' && meal.replaces === 3 && meal.totalCents === third.totalCents && meal.mevStatus === 'ACCEPTED' && await becomes(() => printed(t), 1) && await visible(t.getByText('Cette addition attend son reçu de fermeture')));
  const addition = await paper(t);
  check('it lists the whole meal, and mentions no payment', ['Souper pour deux', 'Tarte au sucre', 'Café'].every((i) => addition.includes(i)) && !/Paiement/i.test(addition));
  await shot(t, '5-addition');
  const receiptSupport = t.getByLabel('Support du reçu');
  check('the customer has it: the receipt may stay unprinted', await becomes(() => supports(t, 'close-support'), 'PAP,ELE,PEL,NON') && await visible(t.getByText(/^Facultatif/)));
  await receiptSupport.selectOption('NON');
  await t.getByLabel('Pourboire ($)').fill('10');
  check('with a tip it says more than the addition: it must be given', await supports(t, 'close-support') === 'PAP,ELE,PEL' && await receiptSupport.inputValue() === 'PAP');
  await t.getByLabel('Pourboire ($)').fill('');
  check('without the tip, the choice is back', await receiptSupport.inputValue() === 'NON');
  await t.getByLabel('Mode de paiement').selectOption('DEB');
  await button(t, 'Paiement reçu : fermer').tap();
  await moved(t, `${web}/transactions/${meal.id}`);
  const settled = await sale(idOf(t));
  check('paid: the receipt is sent and refers to the addition, and nothing more is printed', settled.documentKind === 'RECEIPT' && settled.printFormat === 'NON' && settled.paymentMode === 'DEB' && settled.relatedTransactionId === meal.id && settled.mevStatus === 'ACCEPTED' && await printed(t) === 1);

  // Another table prefers an e-mail: until it has left, the customer does not have the addition.
  await newSale();
  await orderFor('12', 'Brunch', '30');
  const brunch = await record();
  await button(t, "Envoyer l'addition").tap();
  await moved(t, `${web}/transactions/${brunch.id}`);
  const electronic = await sale(idOf(t));
  check('« Envoyer l\'addition »: sent as electronic, nothing printed, and the page asks where to send it', electronic.printFormat === 'ELE' && electronic.replaces === 1 && electronic.mevStatus === 'ACCEPTED' && await visible(t.getByTestId('sending')) && await printed(t) === 0);
  check('not sent yet: the receipt cannot stay unprinted', await becomes(() => supports(t, 'close-support'), 'PAP,ELE,PEL'));
  await api('POST', `/transactions/${electronic.id}/close`, { outcome: 'PAID', paymentMode: 'DEB' }, boss.accessToken);

  // 4. An addition that the customer already has is revised. An entry left aside on this register is not touched.
  const p = await open(cashier);
  const fill = async (name, price) => {
    await p.goto(`${web}/transactions/new`, { waitUntil: 'networkidle' });
    await p.locator('#item-0-description').fill(name);
    if (price) await p.locator('#item-0-price').fill(price);
  };
  await fill('Souper pour deux', '64');
  await p.getByLabel('Document', { exact: true }).selectOption('ADDITION');
  await p.getByRole('button', { name: /Émettre/ }).click();
  await moved(p);
  const first = idOf(p);
  check('an addition printed at once says that it waits for its closing receipt', await visible(p.getByText('Cette addition attend son reçu de fermeture')) && (await paper(p)).includes('FACTURE ORIGINALE') && await becomes(() => printed(p), 1));
  await fill('Café à emporter', '3');
  await p.goto(`${web}/transactions/${first}`);
  await p.getByRole('link', { name: 'Modifier' }).click();
  await p.waitForURL(`${web}/transactions/${first}/revise`);
  const field = (name) => p.locator(`#item-${name}`);
  check('« Modifier » opens the form filled with the addition', await becomes(() => field('0-description').inputValue(), 'Souper pour deux') && await field('0-price').inputValue() === '64' && await p.locator('#device, #documentKind, #training, #item-1-description').count() === 0);
  await p.getByRole('link', { name: 'Ne rien changer' }).click();
  await p.waitForURL(`${web}/transactions/${first}`);
  check('« Ne rien changer » leaves it as it was', await visible(p.getByTestId('close-bill')));
  await p.getByRole('link', { name: 'Modifier' }).click();
  await button(p, '+ Ajouter').click();
  await field('1-description').fill('Tarte au sucre');
  await field('1-price').fill('9');
  await shot(p, '6-revise');
  const before = await printed(p);
  await p.getByRole('button', { name: /Émettre/ }).click();
  await moved(p);
  const last = idOf(p);
  const revised = await paper(p);
  check('a new version, which says so, with both items, and goes to the printer', last !== first && ['FACTURE RÉVISÉE', 'Remplace 1 facture', 'Souper pour deux', 'Tarte au sucre'].every((text) => revised.includes(text)) && await becomes(() => printed(p), before + 1));
  await shot(p, '7-revised');
  await p.getByTestId('revises').getByRole('link').click();
  await p.waitForURL(`${web}/transactions/${first}`);
  check('the first one leads to it, and can no longer be closed', await visible(p.getByTestId('replaced-by').getByRole('link')) && await p.getByTestId('close-bill').count() === 0);
  await p.goto(`${web}/transactions/${first}/revise`);
  check('nor revised again', await p.waitForURL(`${web}/transactions/${first}`).then(() => true, () => false));
  await p.goto(`${web}/transactions/new`);
  check('the entry left aside is still there', await becomes(() => field('0-description').inputValue(), 'Café à emporter'));
  await button(p, 'Annuler la saisie').click();
  await button(p, 'Confirmer').click();
  await moved(p);
  await p.goto(web);
  check('the dashboard lists the new version only, with its amount', await visible(waiting(p)) && await waiting(p).count() === 1 && /83,93 \$/.test(plain(await waiting(p).innerText())));
  await waiting(p).getByRole('link', { name: /Fermer/ }).click();
  await p.waitForURL(`${web}/transactions/${last}`);
  await p.getByLabel('Mode de paiement').selectOption('DEB');
  await p.getByLabel('Pourboire ($)').fill('10');
  await button(p, 'Paiement reçu : fermer').click();
  await moved(p, `${web}/transactions/${last}`);
  const receipt = await sale(idOf(p));
  check('closed: a receipt with the payment and the tip, which refers to the addition', receipt.documentKind === 'RECEIPT' && receipt.paymentMode === 'DEB' && receipt.tipCents === 1000 && receipt.printFormat === 'PAP' && receipt.relatedTransactionId === last && receipt.mevStatus === 'ACCEPTED');
  check('the receipt leads to its addition', /^Ferme l'addition/.test(await p.getByTestId('closes').innerText()));
  await p.getByTestId('closes').getByRole('link').click();
  await p.waitForURL(`${web}/transactions/${last}`);
  check('and the addition to its receipt: nothing is left to close', await visible(p.getByTestId('closed-by').getByText('paiement reçu')) && await p.getByTestId('close-bill').count() === 0);
  await p.goto(web, { waitUntil: 'networkidle' });
  check('the dashboard no longer lists it', await p.getByTestId('open-bills').count() === 0);

  // 5. Left without paying, on a phone.
  const m = await open(cashier, PHONE);
  const unpaid = await bill('ADDITION', '9');
  await m.goto(`${web}/transactions/${unpaid.id}`);
  await button(m, 'Client parti sans payer').tap();
  check('asked first, in plain words: nothing is sent yet', await visible(m.getByTestId('close-confirm').getByText(/aucune facture n'est imprimée/)) && (await api('GET', `/transactions/${unpaid.id}/settlement`, undefined, boss.accessToken)).canClose);
  check('this page fits a phone', await fits(m));
  await shot(m, '8-phone');
  await button(m, 'Confirmer').tap();
  await moved(m, `${web}/transactions/${unpaid.id}`);
  const left = await sale(idOf(m));
  check('sent without payment; nothing for the customer, a copy for the merchant only', left.printMode === 'PSP' && left.mevStatus === 'ACCEPTED' && await visible(m.getByText("aucune facture ne s'imprime pour lui")) && await button(m, 'Copie du commerçant').count() === 1 && await button(m, 'Imprimer').count() + await button(m, 'Reproduction').count() === 0);
  check('and nothing went to the printer', await printed(m) === 0);
  await shot(m, '9-left');

  // 6. An estimate refused; an addition closed meanwhile from another screen.
  const estimate = await bill('ESTIMATE');
  await p.goto(`${web}/transactions/${estimate.id}`);
  await p.getByRole('button', { name: 'Estimation refusée' }).click();
  await p.getByRole('button', { name: 'Confirmer' }).click();
  await moved(p, `${web}/transactions/${estimate.id}`);
  check('a refused estimate is closed as cancelled', (await sale(idOf(p))).printMode === 'ANN' && await visible(p.getByText("il n'y a pas de facture")));
  const twice = await bill('ADDITION', '3');
  await p.goto(`${web}/transactions/${twice.id}`);
  await visible(p.getByTestId('close-bill'));
  await api('POST', `/transactions/${twice.id}/close`, { outcome: 'PAID', paymentMode: 'ARG' }, boss.accessToken);
  await p.getByRole('button', { name: 'Paiement reçu : fermer' }).click();
  check('closed meanwhile from another screen: it is said, with the link, and no second receipt', await visible(p.getByText("vient d'être fermé depuis un autre écran")) && await visible(p.getByTestId('closed-by').getByRole('link')));

  // 7. An entry left aside, then cancelled.
  await fill('Poutine', '12.99');
  await p.getByRole('link', { name: 'Tableau de bord' }).first().click();
  await p.waitForURL(`${web}/`);
  await p.getByRole('link', { name: 'Nouvelle vente' }).first().click();
  check('an entry left aside comes back with the page', await visible(p.getByText('Saisie reprise')) && await becomes(() => p.locator('#item-0-description').inputValue(), 'Poutine') && await p.locator('#item-0-price').inputValue() === '12.99');
  await p.getByRole('button', { name: 'Annuler la saisie' }).click();
  check('cancelling says that what was entered is sent', await visible(p.getByTestId('end-confirm').getByText(/Revenu Québec l'exige/)));
  await shot(p, '10-cancel');
  await p.getByRole('button', { name: 'Confirmer' }).click();
  await moved(p);
  const cancelled = await sale(idOf(p));
  check('the cancelled entry is sent as such', cancelled.printMode === 'ANN' && cancelled.mevStatus === 'ACCEPTED' && cancelled.subtotalCents === 1299);
  await p.goto(`${web}/transactions/new`, { waitUntil: 'networkidle' });
  check('and does not come back', await p.locator('#item-0-description').inputValue() === '' && await p.getByText('Saisie reprise').count() === 0);
  await p.goto(`${web}/transactions`, { waitUntil: 'networkidle' });
  await p.getByRole('link', { name: 'Nouvelle vente' }).first().click();
  await p.getByRole('button', { name: 'Annuler la saisie' }).click();
  check('nothing entered: nothing to send, the page is left', await p.waitForURL(/\/transactions(\?|$)/).then(() => true, () => false));
  await fill('Soupe du jour');
  await p.getByRole('button', { name: 'Annuler la saisie' }).click();
  await p.getByRole('button', { name: 'Confirmer' }).click();
  await moved(p);
  check('given up before its price: sent too', (await sale(idOf(p))).printMode === 'ANN');
  await fill('Club sandwich', '16');
  await p.getByRole('button', { name: 'Client parti sans payer' }).click();
  await p.getByRole('button', { name: 'Confirmer' }).click();
  await moved(p);
  const counter = await sale(idOf(p));
  check('left without paying at the counter, without any addition', counter.printMode === 'PSP' && counter.relatedTransactionId === null && counter.mevStatus === 'ACCEPTED');

  // 8. What the manager sees.
  await bill('ADDITION', '11');
  const b = await open(boss);
  const list = b.getByRole('main');
  await b.goto(`${web}/transactions?type=OPEN`);
  check('the list finds the additions to close, with their table', await visible(list.getByText('Addition (table 11)')) && await list.getByText('(table 9)').count() === 0);
  await b.goto(`${web}/transactions?type=LOST`);
  check('and the sales that came to nothing', await visible(list.getByText('Parti sans payer : Facture')) && await visible(list.getByText('Annulation : Facture')));
  await shot(b, '11-list');
  await list.getByRole('row').filter({ hasText: 'Parti sans payer' }).first().getByRole('link').click();
  await moved(b);
  check('no credit note is offered on a sale that was not paid', await visible(b.getByTestId('printing')) && await b.getByRole('button', { name: 'Note de crédit' }).count() === 0);
  await b.goto(`${web}/activity`);
  const entry = (what) => b.getByRole('row').filter({ hasText: what }).filter({ hasText: 'Hélène Roy' });
  check('the activity log says who declared it', await visible(entry('Client parti sans payer')) && await visible(entry('Vente annulée avant la fin')));
});
