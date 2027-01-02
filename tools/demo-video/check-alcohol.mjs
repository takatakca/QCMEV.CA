#!/usr/bin/env node
/**
 * Browser check of the alcoholic drinks (backend/src/transactions/item-details.ts), against a running stack (SIMULATOR): said
 * once on the menu, from a pasted list, from a new item or later; brought to the sale, or said by hand there; on the invoice
 * and its credit note, whose price includes the specific tax; in the menus that are kept; in three languages and on a phone.
 *
 *   node tools/demo-video/check-alcohol.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const SALE = /\/transactions\/[0-9a-f-]{36}$/;
const LIST = 'Plats\nPoutine 12,99\nCoq au vin 21,00\nBières\nBlonde en fût 8,00\nRousse 8,50\nBoissons\nVerre de vin maison 9,00\nBière d’épinette 3,00\nCafé 2,75';
const INCLUDED = 'S : taxe spécifique comprise dans le prix';

await main(async (browser) => {
  const { boss, cashier } = await restaurant('Alcool');
  const read = (id) => api('GET', `/transactions/${id}`, undefined, boss.accessToken);
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const row = (page, name) => page.getByTestId('menu-row').filter({ hasText: name });
  const alcohol = async () => (await api('GET', '/menu', undefined, boss.accessToken)).items.filter((i) => i.alcohol).map((i) => i.name);
  const fresh = async (page) => { await page.goto(`${web}/transactions/new`); await page.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' }); };
  const issue = async (page) => { await page.getByRole('button', { name: /^✅/ }).locator('visible=true').click(); await page.waitForURL((u) => SALE.test(u.pathname), { timeout: 20_000 }); await page.getByTestId('receipt').waitFor(); return new URL(page.url()).pathname.split('/')[2]; };
  /** The lines of the items and the one under them, as they are laid out. */
  const printed = async (page) => { const lines = (await page.getByTestId('receipt').innerText()).replace(/\u00a0/g, ' ').split('\n').map((l) => l.trimEnd()); const at = lines.flatMap((l, i) => (/^\s*-{42}$/.test(l) ? [i] : [])); return lines.slice(at[1] + 1, at[2]).map((l) => l.trimStart()); };
  const tax = (page, at) => page.locator(`#item-${at}-tax`);

  // 1. A pasted list: what looks like alcohol is named, and nothing is decided without the manager.
  const p = await signedIn(browser, boss);
  await p.addInitScript(() => { window.print = () => {}; });
  await p.goto(`${web}/menu`);
  await button(p, 'Coller une liste').click();
  await p.getByLabel('Votre liste').fill(LIST);
  const asked = p.getByTestId('menu-alcohol');
  check('a pasted list: the drinks that look alcoholic are named, by their name or their category', plain(await asked.innerText()).endsWith('La facture doit le dire : Blonde en fût · Rousse · Verre de vin maison'), plain(await asked.innerText()));
  check('and shown as they will be', /Blonde en fût 8,00 \$ \(Alcool : TPS et TVQ\)/.test(plain(await p.getByTestId('menu-preview').innerText())));
  await shot(p, '1-paste');
  await asked.getByRole('checkbox').uncheck();
  check('not alcohol after all: one tap takes it off', !/Alcool : /.test(plain(await p.getByTestId('menu-preview').innerText())));
  await asked.getByRole('checkbox').check();
  await button(p, 'Ajouter au menu (7)').click();
  check('on the menu, each one with its tax', await becomes(async () => plain(await row(p, 'Rousse').innerText()).includes('8,50 $ · Alcool : TPS et TVQ'), true) && !plain(await row(p, 'Coq au vin').innerText()).includes('Alcool'));
  check('the API has the same three', JSON.stringify(await alcohol()) === JSON.stringify(['Blonde en fût', 'Rousse', 'Verre de vin maison']), JSON.stringify(await alcohol()));

  // 2. A new item; then one that was there before, without it.
  await button(p, '+ Ajouter un article').click();
  const form = p.getByTestId('menu-form');
  await form.getByLabel('Nom, comme sur la facture').fill('Cidre de glace');
  await form.getByLabel('Prix, avant taxes').fill('11');
  await button(form, 'C’est une boisson alcoolique').click();
  check('a new drink: one tap, and the form says which price to write', await form.getByLabel('Taxe', { exact: true }).inputValue() === 'FPS' && await visible(form.getByText(/^Écrivez le prix avec la taxe spécifique sur les boissons alcooliques comprise/)));
  await shot(p, '2-new-item');
  await button(form, 'Enregistrer').click();
  await visible(row(p, 'Cidre de glace'));
  await api('POST', '/menu', { items: [{ name: 'Gin tonic', unitPriceCents: 1200 }] }, boss.accessToken);
  await p.reload();
  await p.getByRole('button', { name: 'C’est une boisson alcoolique (Gin tonic)' }).click();
  check('an older item: one tap too, and it is not asked again', await becomes(async () => plain(await row(p, 'Gin tonic').innerText()).includes('12,00 $ · Alcool : TPS et TVQ'), true) && await p.getByRole('button', { name: /^C’est une boisson alcoolique/ }).count() === 0);

  // 3. At the register.
  const c = await signedIn(browser, cashier);
  await c.addInitScript(() => { window.print = () => {}; });
  await fresh(c);
  const pick = (name) => c.getByTestId('menu-item').filter({ hasText: name }).click();
  for (const name of ['Poutine', 'Blonde en fût', 'Blonde en fût']) await pick(name);
  check('touched: the sale has its tax', await tax(c, 0).inputValue() === 'FP' && await tax(c, 1).inputValue() === 'FPS' && await c.locator('#item-1-quantity').inputValue() === '2');
  const sale = await issue(c);
  const lines = await printed(c);
  check('the invoice says it: the letter S, what it means, and the amounts one above the other', JSON.stringify(lines) === JSON.stringify(['1 x Poutine                    12,99 $ FP', '2 x Blonde en fût              16,00 $ FPS', INCLUDED]), JSON.stringify(lines));
  await shot(c, '3-invoice');
  check('what goes to Revenu Québec is as before: the TPS and the TVQ', (await read(sale)).requestJson.items.map((i) => i.tax).join() === 'FP,FP');

  // 4. Typed by hand: known from the menu, or said with one tap; left aside, it comes back.
  await fresh(c);
  await c.locator('#item-0-description').fill('verre de vin maison');
  check('typed under its name on the menu: it is known', await tax(c, 0).inputValue() === 'FPS');
  await c.locator('#item-0-description').fill('verre de vin maison sans alcool');
  check('under another name, it is not', await tax(c, 0).inputValue() === 'FP' && await c.getByRole('button', { name: /^C'est une boisson alcoolique/ }).count() === 0);
  await c.locator('#item-0-description').fill('Bière invitée');
  await c.getByRole('button', { name: "C'est une boisson alcoolique (Bière invitée)" }).click();
  await c.locator('#item-0-price').fill('7.50');
  check('not on the menu: one tap', await tax(c, 0).inputValue() === 'FPS' && await c.getByRole('button', { name: /^C'est une boisson alcoolique/ }).count() === 0);
  await c.reload();
  check('left aside, it comes back with it', await becomes(() => tax(c, 0).inputValue(), 'FPS'));
  const typed = await issue(c);
  check('on its invoice', (await printed(c)).join('|') === `1 x Bière invitée               7,50 $ FPS|${INCLUDED}`, (await printed(c)).join('|'));

  // 5. Given back, then corrected.
  const sold = await read(sale);
  const note = await api('POST', `/transactions/${sale}/credit-note`, { items: [{ id: sold.items[1].id, quantity: '1' }] }, boss.accessToken);
  await p.goto(`${web}/transactions/${note.id}`);
  await p.getByTestId('receipt').waitFor();
  check('one given back: the credit note says that the tax is in the refund', (await printed(p)).join('|') === '1 x Blonde en fût              -8,00 $ FPS|S : comprend la taxe spécifique remboursée', (await printed(p)).join('|'));
  await p.goto(`${web}/transactions/${typed}/correct`);
  check('the correction has it, to be changed', await becomes(() => tax(p, 0).inputValue(), 'FPS'));
  await tax(p, 0).selectOption({ label: 'TPS+TVQ' });
  await p.getByRole('button', { name: /^✅/ }).locator('visible=true').click();
  await p.waitForURL((u) => u.searchParams.has('next'), { timeout: 20_000 });
  const right = await read(new URL(p.url()).searchParams.get('next'));
  check('taken off there, it is off the right invoice', right.items[0].alcohol === false);

  // 6. The menus that are kept, and the other languages.
  await p.goto(`${web}/menu/history`);
  const kept = p.getByTestId('kept-item').filter({ hasText: 'Gin tonic' });
  check('kept with its tax, before and after', await becomes(async () => (await kept.allInnerTexts()).map((t) => plain(t).includes('Alcool : TPS et TVQ')), [false, true]));
  await p.goto(`${web}/menu`);
  for (const [lang, said] of [['en', 'Alcohol: GST and QST'], ['es', 'Alcohol: TPS y TVQ']]) {
    await p.getByRole('button', { name: lang, exact: true }).click();
    check(`on the menu in ${lang}`, await becomes(async () => plain(await row(p, 'Rousse').innerText()).includes(said), true));
  }

  // 7. On a phone.
  const t = await signedIn(browser, cashier, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await fresh(t);
  await t.locator('#item-0-description').fill('Bière invitée');
  const tap = t.getByRole('button', { name: "C'est une boisson alcoolique (Bière invitée)" });
  check('on a phone: in sight, under its line', await visible(tap) && (await tap.boundingBox()).y > (await t.locator('#item-0-price').boundingBox()).y);
  await tap.click();
  check('and the page does not get wider', await t.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth) && await tax(t, 0).inputValue() === 'FPS');
  await shot(t, '4-phone');
});
