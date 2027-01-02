#!/usr/bin/env node
/**
 * Browser check of the trade name and the address on the invoices, against a running stack (SIMULATOR): what the dashboard
 * asks for, the settings, a device in another establishment or in a food truck, and invoices that do not change afterwards.
 * Then the sub-sector that goes with each sale: a bar permit, a food truck, an item that the measures do not cover.
 *
 *   node tools/demo-video/check-establishment.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, run, shot, signedIn, visible, web } from './lib.mjs';

await main(async (browser) => {
  const { boss, cashier, device, sell } = await restaurant('Adresse', { address: undefined, city: undefined, postalCode: undefined });
  const name = [`Restaurant Adresse ${run} (données`, 'fictives)']; // 42 columns
  const p = await signedIn(browser, boss);
  await p.addInitScript(() => { window.print = () => {}; });
  const lines = async (scope = p) => plain(await scope.getByTestId('invoice-header').first().innerText()).split('\n').map((l) => l.trim());
  /** The top of the invoice of a sale, as its page shows it. */
  const top = async (sale) => {
    await p.goto(`${web}/transactions/${sale.id}`);
    const text = plain(await p.getByTestId('receipt').innerText());
    return text.slice(0, text.indexOf('---')).split('\n').map((l) => l.trim()).filter(Boolean);
  };

  // 1. Nothing but a name: the dashboard says what is missing, and leads to it.
  const first = await sell('Poutine', 1299);
  await p.goto(web);
  const missing = p.getByText("L'adresse de votre établissement n'est pas complète. Revenu Québec l'exige sur chaque facture.");
  check('the dashboard asks for the address', await visible(missing));
  await p.locator('li', { has: missing }).getByRole('link', { name: 'Compléter' }).click();
  await p.waitForURL('**/settings');
  const card = p.getByTestId('business');
  const field = (label) => card.getByLabel(label, { exact: true });
  const save = card.getByRole('button', { name: 'Enregistrer' });
  check('the settings show the top of an invoice, and say that it is not complete', JSON.stringify(await lines(card)) === JSON.stringify(name) && await visible(card.getByText("L'adresse n'est pas complète.")), (await lines(card)).join(' / '));
  check('nothing to save yet', await save.isDisabled());

  // 2. The address, as people type it.
  await field('Ville').fill('Montréal');
  await save.click();
  check('a city alone is not an address: the form asks for the rest', await field('Adresse (numéro et rue)').evaluate((e) => e.validity.valueMissing) && await field('Code postal').evaluate((e) => e.validity.valueMissing));
  await field('Adresse (numéro et rue)').fill(' 1 rue  Exemple ');
  await field('Code postal').fill('90210');
  await save.click();
  check('a postal code from elsewhere is refused', await field('Code postal').evaluate((e) => e.validity.patternMismatch));
  await field('Code postal').fill('h2x1y4');
  await save.click();
  const address = [...name, '1 rue Exemple', 'Montréal (Québec) H2X 1Y4'];
  check('saved, tidied, and shown as it will be printed', await becomes(() => lines(card), address) && await visible(card.getByText('Enregistré. Les prochaines factures le montreront ; celles déjà émises ne changent pas.')));
  check('the form shows what was kept', await field('Code postal').inputValue() === 'H2X 1Y4' && await save.isDisabled());
  await shot(p, '1-settings');
  await p.goto(web);
  await p.getByTestId('device').waitFor();
  check('the dashboard has nothing more to ask', await becomes(() => missing.count(), 0));

  // 3. The next invoice has it, the one before has not changed.
  const second = await sell('Club sandwich', 1850);
  check('the next invoice has the name and the complete address', JSON.stringify(await top(second)) === JSON.stringify(address), (await top(second)).join(' / '));
  await shot(p, '2-invoice');
  check('the one before says what it said', JSON.stringify(await top(first)) === JSON.stringify(name));

  // 4. Under a bar permit: all that the device sells is in another sub-sector, except what the measures do not cover.
  await p.goto(`${web}/devices`);
  const place = p.getByTestId('establishment');
  const sector = async () => plain(await place.getByText(/^Sous-secteur transmis/).innerText()).split(' : ')[1];
  const sent = async (sale) => (await api('GET', `/transactions/${sale}`, undefined, boss.accessToken)).requestJson.items.map((i) => i.acti).join();
  check('a device shows the establishment of its invoices, and its sub-sector', await becomes(() => lines(place), address) && await becomes(sector, 'Restaurant') && await sent(second.id) === 'RES');
  await place.getByRole('button', { name: "Modifier l'établissement" }).click();
  await place.getByLabel("On y vend de l'alcool à boire sur place avec un permis de bar").check();
  await shot(p, '3-bar');
  await place.getByRole('button', { name: 'Enregistrer' }).click();
  check('with a bar permit, its sales are those of a bar', await becomes(sector, 'Bar') && await sent((await sell('Poutine', 1299)).id) === 'BAR');
  await p.goto(`${web}/menu`);
  await p.getByRole('button', { name: '+ Ajouter un article' }).click();
  const item = p.getByTestId('menu-form');
  await item.getByLabel('Nom, comme sur la facture').fill('Chandail');
  await item.getByLabel('Prix, avant taxes').fill('25');
  await item.getByLabel(/^Ni un repas, ni une boisson/).check();
  check('an item that is neither a meal nor a drink: the form says what it will be', await visible(item.getByText(/^Ses ventes seront transmises comme « Fourniture non visée par les mesures »/)));
  await item.getByRole('button', { name: 'Enregistrer' }).click();
  check('and so does the menu', await becomes(async () => plain(await p.getByTestId('menu-row').innerText()).includes('25,00 $ · non visé par les mesures'), true));
  await p.goto(`${web}/transactions/new`);
  await p.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
  await p.getByTestId('menu-item').filter({ hasText: 'Chandail' }).click();
  await p.getByRole('button', { name: '+ Ajouter', exact: true }).click();
  await p.locator('#item-1-description').fill('Poutine');
  await p.locator('#item-1-price').fill('12.99');
  await p.getByRole('button', { name: /^✅/ }).locator('visible=true').click();
  await p.waitForURL((u) => /\/transactions\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 20_000 });
  check('on a sale, each thing goes with its own', await sent(new URL(p.url()).pathname.split('/')[2]) === 'NON,BAR');

  // 5. A device in another establishment, then in a food truck.
  await p.goto(`${web}/devices`);
  await place.getByRole('button', { name: "Modifier l'établissement" }).click();
  await place.getByLabel('à une autre adresse').check();
  await place.getByLabel('Adresse (numéro et rue)').fill('2 rue Autre');
  await place.getByLabel('Ville').fill('Laval');
  await place.getByLabel('Code postal').fill('H7A 1A1');
  await place.getByLabel("Nom commercial, s'il est différent").fill('Chez Ada à Laval');
  await shot(p, '4-device');
  await place.getByRole('button', { name: 'Enregistrer' }).click();
  const laval = ['Chez Ada à Laval', '2 rue Autre', 'Laval (Québec) H7A 1A1'];
  check('it has its own name and address', await becomes(() => lines(place), laval));
  check('and so do its invoices', JSON.stringify(await top(await sell('Soupe', 600))) === JSON.stringify(laval));
  await p.goto(`${web}/devices`);
  await place.getByRole('button', { name: "Modifier l'établissement" }).click();
  const permit = place.getByLabel("On y vend de l'alcool à boire sur place avec un permis de bar");
  check('the form comes back with what is in force', await place.getByLabel('à une autre adresse').isChecked() && await place.getByLabel('Ville').inputValue() === 'Laval' && await permit.isChecked());
  await place.getByLabel(/^dans un camion de restauration/).check();
  check('a food truck is not asked for an address, nor for a bar permit', (await place.getByLabel('Ville').count()) + (await permit.count()) === 0);
  await place.getByRole('button', { name: 'Enregistrer' }).click();
  const taco = await sell('Hot-dog', 400);
  check('its invoices have a name, and no address; its sales are those of a food truck', await becomes(() => lines(place), ['Chez Ada à Laval']) && await sector() === 'Camion de restauration' && JSON.stringify(await top(taco)) === JSON.stringify(['Chez Ada à Laval']) && await sent(taco.id) === 'CDR');

  // 6. A cashier reads, and changes nothing. On a phone.
  const c = await signedIn(browser, cashier, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await c.goto(`${web}/settings`);
  check('a cashier sees the top of the invoices, without the form', await becomes(() => lines(c.getByTestId('business')), address) && (await c.getByTestId('business').locator('input, button').count()) === 0);
  await c.goto(`${web}/devices`);
  await c.getByTestId('establishment').waitFor();
  check('nor can they move a device', (await c.getByRole('button', { name: "Modifier l'établissement" }).count()) === 0);
  const m = await signedIn(browser, boss, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await m.goto(`${web}/devices`);
  await m.getByRole('button', { name: "Modifier l'établissement" }).click();
  await m.getByLabel('à une autre adresse').check();
  check('the form fits on a phone', await m.evaluate(() => document.documentElement.scrollWidth <= 360 && [...document.querySelectorAll('[data-testid=establishment] input')].every((e) => e.getBoundingClientRect().right <= 360)), device.id);
  await shot(m, '4-device-phone');
});
