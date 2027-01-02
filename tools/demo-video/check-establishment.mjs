#!/usr/bin/env node
/**
 * Browser check of the trade name and the address on the invoices, against a running stack (SIMULATOR): what the dashboard
 * asks for, the settings, a device in another establishment or in a food truck, and invoices that do not change afterwards.
 *
 *   node tools/demo-video/check-establishment.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { becomes, check, main, plain, restaurant, run, shot, signedIn, visible, web } from './lib.mjs';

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

  // 4. A device in another establishment, then in a food truck.
  await p.goto(`${web}/devices`);
  const place = p.getByTestId('establishment');
  check('a device shows the establishment of its invoices', await becomes(() => lines(place), address));
  await place.getByRole('button', { name: "Modifier l'établissement" }).click();
  await place.getByLabel('à une autre adresse').check();
  await place.getByLabel('Adresse (numéro et rue)').fill('2 rue Autre');
  await place.getByLabel('Ville').fill('Laval');
  await place.getByLabel('Code postal').fill('H7A 1A1');
  await place.getByLabel("Nom commercial, s'il est différent").fill('Chez Ada à Laval');
  await shot(p, '3-device');
  await place.getByRole('button', { name: 'Enregistrer' }).click();
  const laval = ['Chez Ada à Laval', '2 rue Autre', 'Laval (Québec) H7A 1A1'];
  check('it has its own name and address', await becomes(() => lines(place), laval));
  check('and so do its invoices', JSON.stringify(await top(await sell('Soupe', 600))) === JSON.stringify(laval));
  await p.goto(`${web}/devices`);
  await place.getByRole('button', { name: "Modifier l'établissement" }).click();
  check('the form comes back with what is in force', await place.getByLabel('à une autre adresse').isChecked() && await place.getByLabel('Ville').inputValue() === 'Laval');
  await place.getByLabel(/^dans un camion de restauration/).check();
  check('a food truck is not asked for an address', (await place.getByLabel('Ville').count()) === 0);
  await place.getByRole('button', { name: 'Enregistrer' }).click();
  check('its invoices have a name, and no address', await becomes(() => lines(place), ['Chez Ada à Laval']) && JSON.stringify(await top(await sell('Hot-dog', 400))) === JSON.stringify(['Chez Ada à Laval']));

  // 5. A cashier reads, and changes nothing. On a phone.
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
