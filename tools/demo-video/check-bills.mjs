#!/usr/bin/env node
/**
 * Browser check of the bills and of the sales that come to nothing (backend/src/transactions/bills.ts), against a running
 * stack (SIMULATOR): an addition waits on the dashboard, is revised, then closed with its payment; a customer leaves without
 * paying, an estimate is refused, an entry left aside comes back and is cancelled, what the list and the activity log say.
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
  const p = await open(cashier);
  const fill = async (name, price) => {
    await p.goto(`${web}/transactions/new`, { waitUntil: 'networkidle' });
    await p.locator('#item-0-description').fill(name);
    if (price) await p.locator('#item-0-price').fill(price);
  };

  // 1. An addition, from the form to its closing receipt.
  await fill('Souper pour deux', '64');
  await p.getByLabel('Document', { exact: true }).selectOption('ADDITION');
  await p.getByLabel('N° de table').fill('7');
  check('an addition does not offer « left without paying »: that is said when it is closed', await p.getByRole('button', { name: 'Client parti sans payer' }).count() === 0);
  await p.getByRole('button', { name: /Émettre/ }).click();
  await moved(p);
  const first = idOf(p);
  const document = p.locator('.receipt');
  check('it says that it waits for its closing receipt, and mentions no payment', await visible(p.getByText('Cette addition attend son reçu de fermeture')) && (await document.innerText()).includes('FACTURE ORIGINALE') && !/Paiement/i.test(await document.innerText()));
  await shot(p, '1-addition');
  await p.goto(web);
  const waiting = p.getByTestId('open-bill');
  check('the dashboard lists it, with its table and its amount', await visible(waiting) && /table 7[\s\S]*73,58 \$/.test(plain(await waiting.innerText())), await waiting.innerText().catch(() => ''));
  await shot(p, '2-dashboard');

  // 2. The customer orders a dessert: the addition is revised. An entry left aside on this register is not touched.
  await fill('Café à emporter', '3');
  await p.goto(`${web}/transactions/${first}`);
  await p.getByRole('link', { name: 'Modifier' }).click();
  await p.waitForURL(`${web}/transactions/${first}/revise`);
  const field = (name) => p.locator(`#item-${name}`);
  check('« Modifier » opens the form filled with the addition', await becomes(() => field('0-description').inputValue(), 'Souper pour deux') && await field('0-price').inputValue() === '64' && await p.getByLabel('N° de table').inputValue() === '7' && await p.locator('#device, #documentKind, #training').count() === 0);
  await p.getByRole('link', { name: 'Ne rien changer' }).click();
  await p.waitForURL(`${web}/transactions/${first}`);
  check('« Ne rien changer » leaves it as it was', await visible(p.getByTestId('close-bill')));
  await p.getByRole('link', { name: 'Modifier' }).click();
  await p.getByRole('button', { name: '+ Ajouter' }).click();
  await field('1-description').fill('Tarte au sucre');
  await field('1-price').fill('9');
  await shot(p, '3-revise');
  const printed = await p.evaluate(() => window.printed);
  await p.getByRole('button', { name: /Émettre/ }).click();
  await moved(p);
  const addition = idOf(p);
  const revised = plain(await document.innerText());
  check('a new version, which says so, with both items, and goes to the printer', addition !== first && ['FACTURE RÉVISÉE', 'Remplace 1 facture', 'Souper pour deux', 'Tarte au sucre'].every((t) => revised.includes(t)) && await becomes(() => p.evaluate(() => window.printed), printed + 1));
  await shot(p, '4-revised');
  await p.getByTestId('revises').getByRole('link').click();
  await p.waitForURL(`${web}/transactions/${first}`);
  check('the first one leads to it, and can no longer be closed', await visible(p.getByTestId('replaced-by').getByRole('link')) && await p.getByTestId('close-bill').count() === 0);
  await p.goto(`${web}/transactions/${first}/revise`);
  check('nor revised again', await p.waitForURL(`${web}/transactions/${first}`).then(() => true, () => false));
  await p.goto(`${web}/transactions/new`);
  check('the entry left aside is still there', await becomes(() => field('0-description').inputValue(), 'Café à emporter'));
  await p.getByRole('button', { name: 'Annuler la saisie' }).click();
  await p.getByRole('button', { name: 'Confirmer' }).click();
  await moved(p);
  await p.goto(web);
  check('the dashboard lists the new version only, with its amount', await visible(waiting) && await waiting.count() === 1 && /83,93 \$/.test(plain(await waiting.innerText())));

  // 3. Paid.
  await waiting.getByRole('link', { name: /Fermer/ }).click();
  await p.waitForURL(`${web}/transactions/${addition}`);
  await p.getByLabel('Mode de paiement').selectOption('DEB');
  await p.getByLabel('Pourboire ($)').fill('10');
  await p.getByLabel('Support du reçu').selectOption('NON');
  await p.getByRole('button', { name: 'Paiement reçu : fermer' }).click();
  await moved(p, `${web}/transactions/${addition}`);
  const receipt = await sale(idOf(p));
  check('closed: a receipt with the payment and the tip, which refers to the addition', receipt.documentKind === 'RECEIPT' && receipt.paymentMode === 'DEB' && receipt.tipCents === 1000 && receipt.relatedTransactionId === addition && receipt.mevStatus === 'ACCEPTED');
  check('the receipt leads to its addition', /^Ferme l'addition/.test(await p.getByTestId('closes').innerText()));
  await p.getByTestId('closes').getByRole('link').click();
  await p.waitForURL(`${web}/transactions/${addition}`);
  check('and the addition to its receipt: nothing is left to close', await visible(p.getByTestId('closed-by').getByText('paiement reçu')) && await p.getByTestId('close-bill').count() === 0);
  await p.goto(web, { waitUntil: 'networkidle' });
  check('the dashboard no longer lists it', await p.getByTestId('open-bills').count() === 0);

  // 4. Left without paying, on a phone.
  const m = await open(cashier, PHONE);
  const unpaid = await bill('ADDITION', '9');
  await m.goto(`${web}/transactions/${unpaid.id}`);
  await m.getByRole('button', { name: 'Client parti sans payer' }).tap();
  check('asked first, in plain words: nothing is sent yet', await visible(m.getByTestId('close-confirm').getByText(/aucune facture n'est imprimée/)) && (await api('GET', `/transactions/${unpaid.id}/settlement`, undefined, boss.accessToken)).canClose);
  const fits = () => m.evaluate(() => [...document.querySelectorAll('main *')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1; }));
  check('the form fits a phone', await fits());
  await shot(m, '5-phone');
  await m.getByRole('button', { name: 'Confirmer' }).tap();
  await moved(m, `${web}/transactions/${unpaid.id}`);
  const left = await sale(idOf(m));
  const button = (name) => m.getByRole('button', { name, exact: true });
  check('sent without payment; nothing for the customer, a copy for the merchant only', left.printMode === 'PSP' && left.mevStatus === 'ACCEPTED' && await visible(m.getByText("aucune facture ne s'imprime pour lui")) && await button('Copie du commerçant').count() === 1 && await button('Imprimer').count() + await button('Reproduction').count() === 0);
  check('and nothing went to the printer', await m.evaluate(() => window.printed) === 0);
  await shot(m, '6-left');

  // 5. An estimate refused; an addition closed meanwhile from another screen.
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

  // 6. An entry left aside, then cancelled.
  await fill('Poutine', '12.99');
  await p.getByRole('link', { name: 'Tableau de bord' }).first().click();
  await p.waitForURL(`${web}/`);
  await p.getByRole('link', { name: 'Nouvelle vente' }).first().click();
  check('an entry left aside comes back with the page', await visible(p.getByText('Saisie reprise')) && await becomes(() => p.locator('#item-0-description').inputValue(), 'Poutine') && await p.locator('#item-0-price').inputValue() === '12.99');
  await p.getByRole('button', { name: 'Annuler la saisie' }).click();
  check('cancelling says that what was entered is sent', await visible(p.getByTestId('end-confirm').getByText(/Revenu Québec l'exige/)));
  await shot(p, '7-cancel');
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

  // 7. What the manager sees.
  await bill('ADDITION', '11');
  const b = await open(boss);
  const list = b.getByRole('main');
  await b.goto(`${web}/transactions?type=OPEN`);
  check('the list finds the additions to close, with their table', await visible(list.getByText('Addition (table 11)')) && await list.getByText('(table 9)').count() === 0);
  await b.goto(`${web}/transactions?type=LOST`);
  check('and the sales that came to nothing', await visible(list.getByText('Parti sans payer : Facture')) && await visible(list.getByText('Annulation : Facture')));
  await shot(b, '8-list');
  await list.getByRole('row').filter({ hasText: 'Parti sans payer' }).first().getByRole('link').click();
  await moved(b);
  check('no credit note is offered on a sale that was not paid', await visible(b.getByTestId('printing')) && await b.getByRole('button', { name: 'Note de crédit' }).count() === 0);
  await b.goto(`${web}/activity`);
  const entry = (what) => b.getByRole('row').filter({ hasText: what }).filter({ hasText: 'Hélène Roy' });
  check('the activity log says who declared it', await visible(entry('Client parti sans payer')) && await visible(entry('Vente annulée avant la fin')));
});
