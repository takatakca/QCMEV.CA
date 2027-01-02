#!/usr/bin/env node
/**
 * Browser check of a whole shift, against a running stack (SIMULATOR): cash and its change, at the counter and at a table; then the
 * drawer counted by a cashier who does not know what to expect, and by a manager who does; the printed page, a typing mistake, two
 * screens, a phone, the other languages.
 *
 *   node tools/demo-video/check-closing.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const SALE = /\/transactions\/[0-9a-f-]{36}$/;
const CLOSING = /\/closings\/[0-9a-f-]{36}$/;
const number = (text) => Number(plain(text).replace(/[^\d,-]/g, '').replace(',', '.'));

await main(async (browser) => {
  const { boss, cashier, device } = await restaurant('Caisse');
  const sell = (unitPriceCents, extra = {}, by = cashier) => api('POST', '/transactions', { deviceId: device.id, items: [{ description: 'Poutine', quantity: '1', unitPriceCents, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP', ...extra }, by.accessToken);
  const printer = () => { window.papers = []; window.print = () => { window.papers.push(document.querySelector('[data-printing]')?.innerText ?? ''); }; };
  const landed = async (page, where) => { await page.waitForURL((u) => where.test(u.pathname), { timeout: 20_000 }); };
  const text = async (page) => plain(await page.getByTestId('receipt').innerText());

  // 1. Cash at the counter: 12,42 $ is paid 12,40 $.
  const c = await signedIn(browser, cashier);
  await c.addInitScript(printer);
  await c.goto(`${web}/transactions/new`);
  await c.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
  await c.locator('#item-0-description').fill('Poutine');
  await c.locator('#item-0-price').fill('10.80');
  const cash = c.getByTestId('cash');
  const owed = plain(await cash.innerText());
  check('cash is asked to the nearest five cents, and the page says by how much', owed.includes('12,40 $') && owed.includes('Arrondi aux 5 cents : -0,02 $'), owed.replace(/\n/g, ' '));
  await cash.getByLabel('Argent reçu (facultatif)').fill('12');
  const short = plain(await cash.innerText());
  await cash.getByLabel('Argent reçu (facultatif)').fill('20');
  check('what is missing, then what to give back', short.includes('Il manque') && short.includes('0,40 $') && plain(await cash.innerText()).includes('À rendre') && plain(await cash.innerText()).includes('7,60 $'));
  await shot(c, '1-cash');
  await c.getByRole('button', { name: 'Émettre et imprimer' }).locator('visible=true').click();
  await landed(c, SALE);
  check('the change stays on the screen while the invoice, with its exact amount, is printed', plain(await c.getByTestId('change').innerText()) === 'Monnaie à rendre : 7,60 $' && (await text(c)).includes('12,42 $') && !(await text(c)).includes('7,60'));
  const due = /TOTAL :\s+12,42 \$\nMontant ajusté :\s+-0,02 \$\nMontant dû :\s+12,40 \$\nPAIEMENT REÇU/;
  check('then the amount due, as Revenu Québec asks', due.test((await text(c)).split('\n').map((l) => l.trim()).join('\n')));
  await c.goto(`${web}/transactions/new`);
  await c.getByLabel('Mode de paiement').selectOption('DEBIT_CARD');
  await c.locator('#item-0-price').fill('10');
  check('nothing of this for a card', (await cash.count()) === 0);

  // 2. At a table, with a tip.
  const addition = await sell(3000, { documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '8' });
  await c.goto(`${web}/transactions/${addition.id}`);
  await c.getByLabel('Pourboire ($)').fill('5');
  await cash.getByLabel('Argent reçu (facultatif)').fill('50');
  check('the same when an addition is paid, its tip included', plain(await cash.innerText()).includes('39,50 $') && plain(await cash.innerText()).includes('10,50 $'), plain(await cash.innerText()).replace(/\n/g, ' '));
  await c.getByRole('button', { name: 'Paiement reçu : fermer' }).click();
  await c.getByTestId('change').waitFor();
  check('and the change is on the next screen', plain(await c.getByTestId('change').innerText()) === 'Monnaie à rendre : 10,50 $');
  check('the amount due and the tip are what was handed over', /Montant dû :\s+34,50 \$\nPourboire :\s+5,00 \$/.test((await text(c)).split('\n').map((l) => l.trim()).join('\n')));

  // 3. The end of the shift: 12,40 $ + 39,50 $ in cash. A cashier counts first.
  await sell(5000, { paymentMode: 'CRE', tipCents: 800 });
  await sell(2000, { paymentMode: 'MIX' });
  const open = await sell(900, { documentKind: 'ADDITION', paymentMode: 'AUC' });
  await c.goto(`${web}/closings`);
  const shift = c.getByTestId('shift');
  await shift.waitFor();
  const said = plain(await shift.innerText());
  check('the shift: what was sold, what is still open, what cannot be known', ['Depuis le début de la journée. Ventes : 4. Notes de crédit : 0.', 'Additions encore ouvertes : 1.', 'Paiements mixtes : 23,00 $'].every((t) => said.includes(t)), said.replace(/\n/g, ' | '));
  const drawer = (page) => page.getByTestId('drawer');
  await drawer(c).getByLabel('Fonds de caisse au début').fill('100');
  await drawer(c).getByText('Compter les billets et les pièces').click();
  for (const [face, many] of [[10000, 1], [2000, 2], [1000, 1], [100, 1], [25, 3], [10, 1], [5, 1]]) await drawer(c).locator(`#face-${face}`).fill(String(many));
  check('the bills and the coins add up by themselves', (await drawer(c).getByLabel('Argent compté dans le tiroir').inputValue()) === '151,90');
  check('a cashier is not told what there should be', !/Attendu|Écart/.test(await drawer(c).innerText()) && !/151,90|Attendu/.test(await shift.innerText()));
  await drawer(c).getByLabel('Argent compté dans le tiroir').fill('150,40');
  await drawer(c).getByLabel('Fonds laissé pour la prochaine fois').fill('200');
  await drawer(c).getByRole('button', { name: 'Fermer la caisse' }).click();
  check('more cannot be left than there is', await visible(drawer(c).getByText("Le fonds laissé ne peut pas dépasser l'argent compté.")));
  await drawer(c).getByLabel('Fonds laissé pour la prochaine fois').fill('100');
  await drawer(c).getByLabel('Note (facultatif)').fill('Service du soir');
  await shot(c, '2-count');
  await drawer(c).getByRole('button', { name: 'Fermer la caisse' }).click();
  await landed(c, CLOSING);
  const result = (page) => page.getByTestId('closing-result');
  await result(c).waitFor();
  check('then the difference, and what to deposit', plain(await result(c).innerText()).includes('1,50 $ de moins que prévu.') && plain(await result(c).innerText()).includes('À déposer : 50,40 $. Reste dans la caisse : 100,00 $.'), plain(await result(c).innerText()).replace(/\n/g, ' | '));
  const sheet = await text(c);
  check('the page to print says what it is, and adds up', ['DOCUMENT INTERNE', "Ce n'est pas une facture", 'VENTES : 4', 'Argent comptant (2)', 'Carte de crédit (1)', 'Paiement mixte (1)', 'Note : Service du soir'].every((t) => sheet.includes(t)) && /Attendu +151,90 \$/.test(sheet) && /ÉCART +-1,50 \$/.test(sheet) && !sheet.includes('PAR PERSONNE'));
  await c.getByRole('button', { name: 'Imprimer', exact: true }).click();
  check('it is printed, alone', await becomes(() => c.evaluate(() => window.papers.map((p) => p.includes('DOCUMENT INTERNE') && !p.includes('Corriger'))), [true]));
  await shot(c, '3-closing');

  // 4. A typing mistake.
  await c.getByRole('button', { name: 'Corriger le compte' }).click();
  await drawer(c).getByLabel('Argent compté dans le tiroir').fill('151.90');
  check('counted again: the difference is known now', plain(await c.getByTestId('drawer-result').innerText()).replace(/\s+/g, ' ').includes('Écart 0,00 $'));
  await drawer(c).getByRole('button', { name: 'Enregistrer' }).click();
  check('corrected, and the page keeps the first count', await visible(c.getByText('Le compte est juste.')) && await becomes(async () => /Recomptée le/.test(await text(c)) && /premier compte +150,40 \$/.test(await text(c)), true));

  // 5. The manager: the next shift, the history, who sold what.
  await sell(1000, {}, boss);
  const p = await signedIn(browser, boss);
  await p.addInitScript(printer);
  const q = await signedIn(browser, boss);
  for (const page of [p, q]) { await page.goto(`${web}/closings`); await page.getByTestId('shift').waitFor(); }
  check('the next shift starts with what was left, and counts only what came after', (await drawer(p).getByLabel('Fonds de caisse au début').inputValue()) === '100,00' && plain(await p.getByTestId('shift').innerText()).includes('Ventes : 1.'));
  await drawer(p).getByLabel('Argent compté dans le tiroir').fill('111,50');
  const live = plain(await p.getByTestId('drawer-result').innerText()).replace(/\s+/g, ' ');
  check('a manager sees what there should be while counting', live.includes('Attendu 111,50 $') && live.includes('Écart 0,00 $') && live.includes('À déposer 11,50 $'), live);
  await drawer(p).getByRole('button', { name: 'Fermer la caisse' }).click();
  await landed(p, CLOSING);
  await p.getByTestId('receipt').waitFor();
  check('and who sold what', /PAR PERSONNE\s+Patronne Essai \(1\) +11,50 \$/.test(await text(p)));
  await drawer(q).getByLabel('Argent compté dans le tiroir').fill('111,50');
  await drawer(q).getByRole('button', { name: 'Fermer la caisse' }).click();
  check('two screens: one closing, and the second one is told', await visible(q.getByText("Cette caisse vient d'être fermée depuis un autre écran.", { exact: false })) && await becomes(async () => (await api('GET', '/closings', undefined, boss.accessToken)).total, 2));
  await p.getByRole('link', { name: 'Retour à la caisse' }).click();
  await p.getByTestId('closing-row').first().waitFor();
  check('the history, the latest first', JSON.stringify((await p.getByTestId('closing-row').allInnerTexts()).map((r) => [/fermeture (\d+)/.exec(r)?.[1], number(r.split('Écart :')[1])])) === JSON.stringify([['2', 0], ['1', 0]]));
  await p.getByTestId('closing-row').nth(1).click();
  await p.getByTestId('receipt').waitFor();
  check('an older closing can no longer be corrected', (await p.getByRole('button', { name: 'Corriger le compte' }).count()) === 0 && (await text(p)).includes('Hélène Roy (4)'));
  await shot(p, '4-older');

  // 6. A phone, and the other languages.
  const m = await signedIn(browser, cashier, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await m.goto(`${web}/closings`);
  await drawer(m).waitFor();
  await drawer(m).getByText('Compter les billets et les pièces').tap();
  const fits = () => m.evaluate(() => { const box = document.querySelector('main > [data-page]'); return box.scrollWidth <= box.clientWidth + 1 && [...box.querySelectorAll('input')].every((e) => parseFloat(getComputedStyle(e).fontSize) >= 16); });
  const form = await fits();
  await shot(m, '5-phone');
  await m.getByTestId('closing-row').tap();
  await m.getByTestId('receipt').waitFor();
  check('on a phone: the count and the page fit; a cashier sees their own closings', form && await fits());
  await p.evaluate(() => localStorage.setItem('qcmev_lang', 'en'));
  await p.goto(`${web}/closings`);
  const english = await visible(p.getByRole('heading', { name: 'Close the register' })) && await visible(p.getByText('Previous closings'));
  await p.evaluate(() => localStorage.setItem('qcmev_lang', 'es'));
  await p.reload();
  check('the page speaks English and Spanish', english && await visible(p.getByRole('heading', { name: 'Cerrar la caja' })));
  await api('POST', `/transactions/${open.id}/close`, { outcome: 'UNPAID' }, cashier.accessToken);
});
