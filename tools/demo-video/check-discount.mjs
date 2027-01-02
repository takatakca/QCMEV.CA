#!/usr/bin/env node
/**
 * Browser check of what changes the price of a sale, against a running stack (SIMULATOR): a discount on an item or on the whole
 * invoice, a service charge, a package, a free sale; what the site announces is what is issued; they come back with an addition, a
 * correction or an entry left aside, and follow a refund. Then « divers », a cancelled addition, the owner's list, a phone.
 *
 *   node tools/demo-video/check-discount.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const SALE = /\/transactions\/[0-9a-f-]{36}$/;
const dollars = (cents) => `${(cents / 100).toFixed(2).replace('.', ',')} $`;

await main(async (browser) => {
  const { boss, cashier, sell } = await restaurant('Rabais');
  const read = (id) => api('GET', `/transactions/${id}`, undefined, boss.accessToken);
  const printer = (page) => page.addInitScript(() => { window.papers = 0; window.print = () => { window.papers += 1; }; });
  const idOf = (page) => new URL(page.url()).pathname.split('/')[2];
  const issued = async (page) => { await page.waitForURL((u) => SALE.test(u.pathname), { timeout: 20_000 }); await page.getByTestId('receipt').waitFor(); return read(idOf(page)); };
  const receipt = async (page) => plain(await page.getByTestId('receipt').innerText());
  const changes = (page) => page.getByTestId('price-changes');
  const preview = async (page) => plain(await page.getByTestId('preview').innerText()).replace(/\s*\n\s*/g, ' ');
  const fresh = async (page) => { await page.goto(`${web}/transactions/new`); await page.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' }); };
  const fill = async (page, items) => {
    for (const [i, [name, price, quantity]] of items.entries()) {
      if (i) await page.getByRole('button', { name: '+ Ajouter' }).click();
      await page.locator(`#item-${i}-description`).fill(name);
      await page.locator(`#item-${i}-price`).fill(price);
      if (quantity) await page.locator(`#item-${i}-quantity`).fill(quantity);
    }
  };
  const issue = (page) => page.getByRole('button', { name: /^✅/ }).locator('visible=true').click();

  // 1. At the counter.
  const c = await signedIn(browser, cashier);
  await printer(c);
  await fresh(c);
  check('nothing to change before there is an item', await changes(c).getByRole('button', { name: '+ Rabais' }).isDisabled());
  await fill(c, [['Poutine', '12.99', '2'], ['Café', '2.75']]);
  await changes(c).getByRole('button', { name: '+ Rabais' }).click();
  await changes(c).getByLabel('Montant du rabais').fill('10');
  check('10 % off the whole invoice', (await preview(c)).startsWith('Rabais 10 % -2,87 $ Sous-total 25,86 $'), await preview(c));
  await changes(c).getByLabel('Rabais sur').selectOption({ label: 'Poutine' });
  check('moved to one item', (await preview(c)).startsWith('Rabais 10 % : Poutine -2,60 $ Sous-total 26,13 $'), await preview(c));
  await changes(c).getByRole('button', { name: '+ Rabais' }).click();
  const whole = changes(c).getByTestId('discount').first();
  await whole.getByLabel('En pourcentage ou en dollars').selectOption('$');
  await whole.getByLabel('Montant du rabais').fill('1.13');
  await changes(c).getByRole('button', { name: '+ Frais de service' }).click();
  await changes(c).getByLabel('Frais de service (%)').fill('15');
  const announced = await preview(c);
  check('another one in dollars, and a service charge on what is left', ['Rabais 10 % : Poutine -2,60 $', 'Rabais -1,13 $', 'Frais de service 15 % 3,75 $', 'Sous-total 28,75 $', 'Total 33,06 $'].every((t) => announced.includes(t)), announced);
  await shot(c, '1-counter');
  await c.reload();
  check('an entry left aside comes back with them', await becomes(() => preview(c), announced));
  await issue(c);
  const sale = await issued(c);
  const paper = await receipt(c);
  check('issued as announced, in the words of Revenu Québec', sale.totalCents === 3306 && sale.mevStatus === 'ACCEPTED' && /2 x Poutine +25,98 \$ FP\nRabais 10 % : Poutine +-2,60 \$ FP\n1 x Café +2,75 \$ FP\nRabais +-1,13 \$ FP\nFrais de service 15 % +3,75 \$ FP/.test(paper));
  check('and printed', await becomes(() => c.evaluate(() => window.papers), 1));
  await shot(c, '2-invoice');

  // 2. What cannot be.
  await fresh(c);
  await fill(c, [['Café', '2.75'], ['Pain', '5']]);
  await c.locator('#item-1-tax').selectOption({ label: 'Sans taxe' });
  await changes(c).getByRole('button', { name: '+ Rabais' }).click();
  await changes(c).getByLabel('En pourcentage ou en dollars').selectOption('$');
  await changes(c).getByLabel('Montant du rabais').fill('3');
  check('dollars off items that are not taxed alike: nothing is guessed', await visible(changes(c).getByText(/donnez ce rabais en pourcentage, ou sur un article/)));
  await changes(c).getByLabel('Rabais sur').selectOption({ label: 'Café' });
  await issue(c);
  check('more than the price: said, and nothing leaves', await visible(changes(c).getByText('Un rabais ne peut pas dépasser le prix.')) && c.url().endsWith('/transactions/new'));
  await changes(c).getByLabel('Montant du rabais').fill('2.75');
  check('put right: the message goes', await becomes(() => c.getByText('Un rabais ne peut pas dépasser le prix.').count(), 0));
  await c.getByRole('button', { name: "Retirer l'article 2" }).click();
  check('a free coffee: no payment', await visible(c.getByText('Total de 0 $ : transmis comme « Aucun paiement ».')));
  await c.locator('#item-0-description').fill('Articles divers');
  await issue(c);
  check('« divers » is refused before anything leaves', await visible(c.locator('#item-0-wording')) && plain(await c.locator('#item-0-wording').innerText()).includes("n'accepte pas le mot « divers »") && c.url().endsWith('/transactions/new'));
  await shot(c, '3-refused');
  await c.locator('#item-0-description').fill('Rabais étudiant');
  check('neither is a discount typed as an item, which would add its price', plain(await c.locator('#item-0-wording').innerText()).includes('Un article ajoute son prix'));
  await c.locator('#item-0-description').fill('Café');
  await issue(c);
  const free = await issued(c);
  check('an invoice all the same', free.totalCents === 0 && free.paymentMode === 'AUC' && /\nRabais : Café +-2,75 \$ FP/.test(await receipt(c)) && await becomes(() => c.evaluate(() => window.papers), 1));

  // 3. A package.
  await fresh(c);
  await fill(c, [['Souper', '35', '2'], ['Vin maison', '9']]);
  await changes(c).getByRole('button', { name: '+ Forfait' }).click();
  await changes(c).getByTestId('package').getByLabel('Souper').check();
  check('what is paid elsewhere is taken back', (await preview(c)).startsWith('FORFAIT -70,00 $ Sous-total 9,00 $'), await preview(c));
  await issue(c);
  await issued(c);
  check('the word in capitals, then what it includes', /1 x Vin maison +9,00 \$ FP\nFORFAIT +-70,00 \$ FP\n2 x Souper +70,00 \$ FP/.test(await receipt(c)));

  // 4. At a table: the discount stays on the bill.
  const bill = await sell('Table d’hôte', 2400, cashier, { documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '7', items: [{ description: 'Table d’hôte', quantity: '2', unitPriceCents: 2400, tax: 'FP', discount: { percent: '12.5' } }], discount: { cents: 200 }, servicePercent: '18' });
  await c.goto(`${web}/transactions/${bill.id}/revise?ajout=ligne`);
  await c.locator('#item-1-description').fill('Espresso');
  await c.locator('#item-1-price').fill('3.5');
  const added = await preview(c);
  check('adding to an addition: its discounts and its charge are there', ['Rabais 12,5 % : Table d’hôte -6,00 $', 'Rabais -2,00 $', 'Frais de service 18 % 7,83 $'].every((t) => added.includes(t)), added);
  await issue(c);
  const revised = await issued(c);
  check('the new version says what was announced', added.endsWith(`Total ${dollars(revised.totalCents)}`) && revised.replaces === 1, dollars(revised.totalCents));

  // 5. A refund gives back what was paid.
  const p = await signedIn(browser, boss);
  await printer(p);
  await p.goto(`${web}/transactions/${sale.id}`);
  await p.getByRole('button', { name: 'Note de crédit', exact: true }).click();
  const card = p.getByTestId('refund');
  await card.getByLabel('Café', { exact: true }).uncheck();
  await card.getByLabel('Quantité à rembourser : Poutine').fill('1');
  const follows = (await card.getByTestId('follows').allInnerTexts()).map((t) => plain(t).replace(/\s+/g, ' '));
  check('the discounts and the charge follow the item: nothing to tick', JSON.stringify(follows) === JSON.stringify(['Rabais 10 % : Poutine -1,30 $', 'Rabais -0,51 $', 'Frais de service 15 % 1,68 $']) && await card.getByRole('checkbox').count() === 3, follows.join(' | '));
  const back = plain(await card.getByRole('button', { name: /^Rembourser/ }).innerText());
  await shot(p, '4-refund');
  await card.getByRole('button', { name: /^Rembourser/ }).click();
  await p.waitForURL((u) => SALE.test(u.pathname) && !u.pathname.endsWith(sale.id));
  const note = await read(idOf(p));
  check('the credit note gives back what was announced', back === `Rembourser ${dollars(-(note.amountDueCents ?? note.totalCents))}`, back); // in cash, to the nearest five cents

  // 6. A mistake: the form comes back with them.
  const wrong = await sell('Brunch', 1900, boss, { items: [{ description: 'Brunch', quantity: '1', unitPriceCents: 1900, tax: 'FP', discount: { cents: 400 } }], servicePercent: '15' });
  await p.goto(`${web}/transactions/${wrong.id}/correct`);
  check('correcting a receipt starts from what it said', await becomes(async () => (await preview(p)).startsWith('Rabais : Brunch -4,00 $ Frais de service 15 % 2,25 $ Sous-total 17,25 $'), true), await preview(p));
  await changes(p).getByRole('button', { name: 'Retirer les frais de service' }).click();
  check('and says what to give back', await visible(p.getByTestId('owed').getByText('À rendre au client')));

  // 7. An addition that was a mistake.
  const mistake = await sell('Poutine', 1299, cashier, { documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '9' });
  await c.goto(`${web}/transactions/${mistake.id}`);
  const close = (page) => page.getByTestId('close-bill');
  check('a cashier does not cancel it, and is told who can', await visible(close(c).getByText("Un gérant peut l'annuler.", { exact: false })) && await close(c).getByRole('button', { name: "Annuler l'addition" }).count() === 0);
  await p.goto(`${web}/transactions/${mistake.id}`);
  await close(p).getByRole('button', { name: "Annuler l'addition" }).click();
  const confirm = p.getByTestId('close-confirm');
  check('a manager says why, or nothing happens', await confirm.getByRole('button', { name: 'Confirmer' }).isDisabled());
  await confirm.getByLabel("Raison de l'annulation").fill('divers');
  check('« divers » is no reason', await visible(confirm.getByText(/n'accepte pas le mot « divers »/)) && await confirm.getByRole('button', { name: 'Confirmer' }).isDisabled());
  await confirm.getByRole('button', { name: 'Erreur de saisie' }).click();
  await shot(p, '5-cancel');
  await confirm.getByRole('button', { name: 'Confirmer' }).click();
  await p.waitForURL((u) => SALE.test(u.pathname) && !u.pathname.endsWith(mistake.id));
  await p.getByTestId('receipt').waitFor();
  const gone = await receipt(p);
  check('cancelled: the document says so, with the reason, and nothing is printed', gone.includes('FACTURE ANNULÉE') && /\nAnnulation : Erreur de saisie +0,00 \$ NON/.test(gone) && await p.evaluate(() => window.papers) === 0);
  await p.goto(`${web}/transactions/${mistake.id}`);
  check('the addition leads to it', await visible(p.getByTestId('closed-by').getByText('(annulée)', { exact: false })));
  await p.goto(`${web}/activity`);
  check('the activity log names it', await visible(p.getByRole('row').filter({ hasText: 'Addition ou estimation annulée' }).filter({ hasText: 'Patronne Essai' })));

  // 8. What the owner sees.
  await p.goto(`${web}/transactions?type=DISCOUNTED`, { waitUntil: 'networkidle' });
  const totals = plain(await p.getByTestId('sales-totals').innerText());
  check('the sales with a discount, and how much was given', await p.getByTestId('sale').count() === 4 && /Rabais déjà déduits de ces ventes : 8,67 \$/.test(totals), totals.replace(/\n/g, ' '));
  await p.goto(`${web}/menu`);
  await p.getByRole('button', { name: /Ajouter un article/ }).click();
  await p.getByTestId('menu-form').getByLabel('Nom').fill('Articles divers');
  check('« divers » does not enter the menu either', await visible(p.getByTestId('menu-form').getByText(/n'accepte pas le mot « divers »/)));

  // 9. A phone.
  const m = await signedIn(browser, cashier, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await fresh(m);
  await fill(m, [['Assiette de fruits de mer pour deux personnes', '64'], ['Café', '2.75']]);
  await changes(m).getByRole('button', { name: '+ Rabais' }).tap();
  await changes(m).getByLabel('Montant du rabais').fill('10');
  await changes(m).getByRole('button', { name: '+ Frais de service' }).tap();
  await changes(m).getByLabel('Frais de service (%)').fill('15');
  const sameLine = async (...each) => { const at = await Promise.all(each.map((l) => l.boundingBox())); return at.every((b) => Math.abs(b.y + b.height / 2 - at[0].y - at[0].height / 2) < 12); };
  check('each one and the button that removes it, on one line', await sameLine(changes(m).getByLabel('Montant du rabais'), changes(m).getByRole('button', { name: 'Retirer ce rabais' })) && await sameLine(changes(m).getByLabel('Frais de service (%)'), changes(m).getByRole('button', { name: 'Retirer les frais de service' })));
  await changes(m).getByRole('button', { name: '+ Forfait' }).tap();
  check('on a phone, it all fits', await m.evaluate(() => { const box = document.querySelector('main > [data-page]'); return box.scrollWidth <= box.clientWidth + 1 && [...box.querySelectorAll('input, select')].every((e) => e.type === 'checkbox' || parseFloat(getComputedStyle(e).fontSize) >= 16); }));
  await shot(m, '6-phone');
});
