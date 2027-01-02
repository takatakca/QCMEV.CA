#!/usr/bin/env node
/**
 * Browser check of what an invoice says under an item (backend/src/transactions/item-details.ts), against a running stack
 * (SIMULATOR): a door fee that includes a drink, from the menu or typed; « Sans oignon »; a contract for catering, with all that
 * Revenu Québec asks for, until its receipt and its correction. What is missing is asked for, and nothing leaves without it.
 *
 *   node tools/demo-video/check-contract.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const SALE = /\/transactions\/[0-9a-f-]{36}$/;

await main(async (browser) => {
  const { boss, cashier } = await restaurant('Contrats');
  const read = (id) => api('GET', `/transactions/${id}`, undefined, boss.accessToken);
  const issued = async (page) => { await page.waitForURL((u) => SALE.test(u.pathname), { timeout: 20_000 }); await page.getByTestId('receipt').waitFor(); return read(new URL(page.url()).pathname.split('/')[2]); };
  const receipt = async (page) => plain(await page.getByTestId('receipt').innerText()).replace(/ +/g, ' ').split('\n').map((l) => l.trim());
  /** These lines, one right after the other. */
  const says = (lines, wanted) => lines.some((_, at) => wanted.every((w, i) => lines[at + i] === w));
  const changes = (page) => page.getByTestId('price-changes');
  const details = (page) => changes(page).getByTestId('details');
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const fresh = async (page) => { await page.goto(`${web}/transactions/new`); await page.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' }); };
  const issue = (page) => page.getByRole('button', { name: /^✅/ }).locator('visible=true').click();
  const here = (page) => page.url().endsWith('/transactions/new');
  const stays = async (page) => { await issue(page); await page.waitForTimeout(400); return here(page); };
  const day = (from = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal' }).format(new Date(Date.now() + from * 86_400_000));

  // 1. The menu: a door fee gives the right to a drink.
  const p = await signedIn(browser, boss);
  await p.addInitScript(() => { window.print = () => {}; });
  await p.goto(`${web}/menu`);
  await button(p, '+ Ajouter un article').click();
  const form = p.getByTestId('menu-form');
  await form.getByLabel('Nom, comme sur la facture').fill("Droit d'entrée");
  await form.getByLabel('Prix, avant taxes').fill('20');
  await button(form, '+ Ce qu’il comprend').click();
  await form.getByLabel('Boissons comprises').fill('1');
  await button(form, 'Enregistrer').click();
  check('a drink is included, and not described: the form asks for it', await form.getByLabel('Ce qu’il comprend').evaluate((e) => e.validity.valueMissing) && await visible(form.getByText('Décrivez chaque boisson, une par ligne.')));
  await form.getByLabel('Ce qu’il comprend').fill('Bière en fût\nVerre de vin maison');
  await shot(p, '1-menu');
  await button(form, 'Enregistrer').click();
  check('on the menu, with its drink', await becomes(async () => plain(await p.getByTestId('contents').first().innerText()), 'Boissons comprises : 1. Bière en fût, Verre de vin maison'));
  await api('POST', '/menu', { items: [{ name: 'Burger', unitPriceCents: 1500 }] }, boss.accessToken);

  // 2. At the register: it comes with the item.
  const c = await signedIn(browser, cashier);
  await c.addInitScript(() => { window.print = () => {}; });
  await fresh(c);
  const door = c.getByTestId('menu-item').filter({ hasText: "Droit d'entrée" });
  await door.click();
  await door.click();
  check('touched twice: two of them, and their drinks are said once', await c.locator('#item-0-quantity').inputValue() === '2' && await details(c).count() === 1 && await details(c).getByLabel('Boissons par article').inputValue() === '1');
  await issue(c);
  await issued(c);
  check('the invoice counts the drinks, and describes them', says(await receipt(c), ["2 x Droit d'entrée 40,00 $ FP", '+ Comprend 2 boissons', '+ Bière en fût', '+ Verre de vin maison']), (await receipt(c)).join(' / '));

  // 3. Typed by hand, and a detail of one's own.
  await fresh(c);
  await c.locator('#item-0-description').fill('DROIT D’ENTREE');
  check('typed under the same name: the drink comes too', await visible(details(c)) && (await details(c).getByLabel('Décrivez chaque boisson, une par ligne').inputValue()).startsWith('Bière'));
  await c.locator('#item-0-price').fill('20');
  await c.getByTestId('menu-item').filter({ hasText: 'Burger' }).click();
  await button(changes(c), '+ Précisions').click();
  const note = details(c).nth(1);
  check('« + Précisions » is for the last item, and can go to another one', await note.getByLabel('Précisions sur').inputValue() === '1');
  check('nothing written: nothing leaves', await stays(c));
  await note.getByLabel('Sous l’article, une par ligne').fill('x'.repeat(91));
  check('a line that is too long: said, and nothing leaves', await visible(note.getByText('Chaque ligne a au plus 90 caractères.')) && await stays(c));
  await note.getByLabel('Sous l’article, une par ligne').fill('Sans oignon\nBien cuit');
  await shot(c, '2-details');
  await c.reload();
  check('an entry left aside comes back with them', await becomes(() => details(c).count(), 2));
  await issue(c);
  await issued(c);
  check('under its item, on the invoice', says(await receipt(c), ['1 x Burger 15,00 $ FP', '+ Sans oignon', '+ Bien cuit']));

  // 4. A contract.
  await fresh(c);
  await c.locator('#item-0-description').fill('Contrat de traiteur');
  check('« Contrat » typed as an item: the page says where it goes', await visible(c.getByText(/utilisez « \+ Contrat »/)));
  await c.locator('#item-0-description').fill('');
  await button(changes(c), '+ Contrat').click();
  const contract = c.getByTestId('contract');
  check('the page goes to its first field', await becomes(() => contract.getByLabel("Ce que c'est").evaluate((e) => e === document.activeElement), true));
  check('it takes the place of the empty line, and its name is written for it', await contract.count() === 1 && await c.getByTestId('item').count() === 1 && await c.locator('#item-0-description').inputValue() === 'Contrat' && !(await c.locator('#item-0-description').isEditable()));
  await c.locator('#item-0-price').fill('1400');
  await contract.getByLabel("Ce que c'est").fill('Service de traiteur');
  await contract.getByLabel('Nombre de personnes').fill('40');
  check('its reference is missing: nothing leaves', await stays(c));
  await contract.getByLabel('N° de la convention').fill('2027-014');
  await contract.getByLabel('Date de la fourniture').fill(day(-3));
  await contract.getByLabel('Dernier versement dû le').fill(day(30));
  check('the page says what to issue, and when', await visible(contract.getByText(/^À la signature, si tout n.est pas payé : une addition, ou une estimation/)));
  check('named as the invoice will name it', await c.locator('#item-0-description').inputValue() === 'Contrat 2027-014 : Service de traiteur');
  await c.getByLabel('Document', { exact: true }).selectOption({ label: 'Addition (avant paiement)' });
  await shot(c, '3-contract');
  await c.reload();
  check('left aside, it comes back whole', await becomes(() => contract.getByLabel('N° de la convention').inputValue(), '2027-014'));
  await c.getByLabel('Support de la facture').selectOption({ label: 'Papier' });
  await issue(c);
  const bill = await issued(c);
  const TERMS = [`+ Date de la fourniture : ${day(-3)}`, '+ Nombre de personnes : 40', `+ Payable le ${day(30)}`];
  check('the addition says it all, in the words of Revenu Québec', bill.documentKind === 'ADDITION' && says(await receipt(c), ['1 x Contrat 2027-014 : 1400,00 $ FP', 'Service de traiteur', ...TERMS]), (await receipt(c)).join(' / '));
  await shot(c, '4-addition');

  // 5. Paid, then corrected by the manager: every term is still there, to be changed.
  const paid = await api('POST', `/transactions/${bill.id}/close`, { outcome: 'PAID', paymentMode: 'CHQ', printFormat: 'PAP' }, cashier.accessToken);
  await p.goto(`${web}/transactions/${paid.id}/correct`);
  const again = p.getByTestId('contract');
  check('the correction has the whole contract', await becomes(async () => [await again.getByLabel("Ce que c'est").inputValue(), await again.getByLabel('Nombre de personnes').inputValue(), await again.getByLabel('Dernier versement dû le').inputValue()], ['Service de traiteur', '40', day(30)]));
  await again.getByLabel('Nombre de personnes').fill('44');
  await p.getByRole('button', { name: /^✅/ }).locator('visible=true').click();
  await p.waitForURL((u) => u.searchParams.has('next'), { timeout: 20_000 });
  const right = await read(new URL(p.url()).searchParams.get('next'));
  check('and the right invoice says the new number', right.items[0].contract.people === 44 && right.requestJson.items[2].descr === '+ Nombre de personnes : 44');

  // 6. Nothing in writing: the customer's name takes the place of the number. All was due that day: no last instalment.
  await fresh(c);
  await button(changes(c), '+ Contrat').click();
  await c.locator('#item-0-price').fill('600');
  await contract.getByLabel("Ce que c'est").fill('Événement de groupe');
  await contract.getByLabel('N° de la convention').fill('2027-015');
  await contract.getByLabel("Entente verbale, rien d'écrit").check();
  check('a verbal agreement: the page asks for the name, says why, and does not keep the number', await contract.getByLabel('Nom du client').inputValue() === '' && await visible(contract.getByText(/^Rien d.écrit : Revenu Québec demande le nom du client/)));
  await contract.getByLabel('Nombre de personnes').fill('12');
  check('without the name, nothing leaves', await stays(c));
  await contract.getByLabel('Nom du client').fill('Marie Tremblay');
  await contract.getByLabel('Dernier versement dû le').fill('');
  await shot(c, '5-verbal');
  await issue(c);
  await issued(c);
  const agreed = await receipt(c);
  check('the invoice names the customer, and no day to pay', says(agreed, ['1 x Contrat avec Marie 600,00 $ FP', 'Tremblay : Événement de', 'groupe', `+ Date de la fourniture : ${day()}`, '+ Nombre de personnes : 12']) && !agreed.some((l) => l.includes('Payable')), agreed.join(' / '));

  // 7. Given up before it was finished: what was entered is sent, without terms that nobody agreed on.
  await fresh(c);
  await button(changes(c), '+ Contrat').click();
  await c.getByTestId('contract').getByLabel("Ce que c'est").fill('Événement de groupe');
  await button(c, 'Annuler la saisie').click();
  await button(c, 'Confirmer').click();
  const given = await issued(c);
  check('an unfinished contract that is given up', given.printMode === 'ANN' && given.items.length === 1 && given.items[0].description === 'Événement de groupe' && !given.items[0].contract);

  // 8. On a phone.
  const m = await signedIn(browser, cashier, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await fresh(m);
  await m.getByTestId('menu-item').filter({ hasText: "Droit d'entrée" }).click();
  await button(changes(m), '+ Contrat').click();
  check('on a phone, it all fits', await m.evaluate(() => [...document.querySelectorAll('main *')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1; })));
  await shot(m, '5-phone');
});
