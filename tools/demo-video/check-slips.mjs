#!/usr/bin/env node
/**
 * Browser check of two papers that are not invoices, against a running stack in SIMULATOR mode:
 *   - the slip of the kitchen (backend/src/transactions/kitchen.ts): what it does not have yet, what it must not make any more, by
 *     itself when one wants it, after the invoice at the counter, and never a price;
 *   - the complementary document of an invoice of $500 or more: the name of the company goes on the paper, and nowhere else.
 *
 *   node tools/demo-video/check-slips.mjs <demo.json with {"web"}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, run, shot, signedIn, visible, web } from './lib.mjs';

await main(async (browser) => {
  const { boss, cashier, device, sell } = await restaurant('Deux papiers');
  await api('POST', '/menu', { items: [{ name: 'Poutine', unitPriceCents: 1295, category: 'Plats' }, { name: 'Gâteau', unitPriceCents: 650, category: 'Desserts' }, { name: 'Café', unitPriceCents: 300, category: 'Boissons' }] }, boss.accessToken);
  const button = (p, name) => p.getByRole('button', { name, exact: true });
  /** What the paper would show, for each print: only what is displayed for it. `hold`: the print window stays open. */
  const printer = () => {
    window.papers = [];
    window.print = () => {
      window.papers.push([...document.querySelectorAll('.receipt-sheet[data-printing]')].map((s) => s.textContent).join('\n---\n'));
      if (!window.hold) window.dispatchEvent(new Event('afterprint'));
    };
  };
  const open = async (who, options) => {
    const p = await signedIn(browser, who, options);
    await p.addInitScript(printer);
    return p;
  };
  const papers = (p) => p.evaluate(() => window.papers);
  const kitchen = (p) => p.getByTestId('kitchen');
  const says = async (p) => plain(await kitchen(p).innerText());
  const c = await open(cashier);
  /** An order as one takes it: the table, then what they want. */
  const order = async (table, items) => {
    await c.goto(`${web}/transactions/new`);
    await c.getByLabel('Service').selectOption('TBL');
    await c.getByLabel('Table', { exact: false }).first().fill(table);
    for (const name of items) await c.getByRole('button', { name: new RegExp(`^${name}`) }).first().click();
  };
  const save = async () => { await button(c, 'Enregistrer la commande').click(); await c.waitForURL(/\/transactions\/[0-9a-f-]{36}$/, { timeout: 20_000 }); };

  // 1. An order at a table.
  await order('5', ['Poutine', 'Poutine', 'Café']);
  await c.getByRole('button', { name: /Précisions/ }).first().click();
  await c.getByLabel(/Précisions/).first().fill('Sans oignon');
  await save();
  check('the page of the order says what the kitchen does not have yet', await visible(kitchen(c).getByText('À préparer : 2 Poutine (Sans oignon) · 1 Café')) && (await papers(c)).length === 0);
  await shot(c, '1-order');
  await button(c, 'Bon de cuisine').click();
  await becomes(async () => (await papers(c)).length, 1);
  const [first] = await papers(c);
  const words = plain(first).replace(/\s+/g, ' ');
  check('the slip: the table, who, the dishes and their details, without a price nor a code', /^Table 5/.test(words) && words.includes('Hélène') && /2 Poutine ?Sans oignon/.test(words) && /1 Café/.test(words) && !/\$|12[.,]95|TPS|CODE QR|FACTURE/.test(words), words);
  check('then the kitchen has it all', await visible(kitchen(c).getByText(/La cuisine a tout, depuis \d+ h \d+\./)) && await button(c, 'Bon de cuisine').count() === 0);
  await button(c, 'Réimprimer le dernier bon').click();
  check('nothing came out of the printer: the same slip again', await becomes(async () => { const all = await papers(c); return [all.length, all[1] === all[0]]; }, [2, true]));

  // 2. They add a dessert, and give up the coffee.
  const at5 = c.url();
  const late = await open(boss); // another screen, still on the order as it was
  await late.goto(at5);
  await visible(kitchen(late));
  await c.getByRole('link', { name: 'Ajouter ou modifier' }).click();
  await c.getByRole('button', { name: /^Gâteau/ }).first().click();
  await c.getByRole('button', { name: /^Retirer.*Café|Retirer l'article 2/ }).first().click();
  await c.getByRole('button', { name: /^Enregistrer/ }).first().click();
  await c.waitForURL((u) => u.href !== at5 && /\/transactions\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 20_000 });
  check('only what is new, and what is not to be made any more', await visible(kitchen(c).getByText('À ajouter : 1 Gâteau')) && await visible(kitchen(c).getByText('À ne plus préparer : 1 Café')) && !(await says(c)).includes('Poutine'));
  await button(c, 'Bon de cuisine').click();
  await becomes(async () => (await papers(c)).length, 1);
  const more = plain((await papers(c))[0]).replace(/\s+/g, ' ');
  check('and so does its slip', /^Table 5 : ajout/.test(more) && /1 Gâteau/.test(more) && /NE PLUS PRÉPARER ?1 Café/.test(more) && !more.includes('Poutine'), more);

  // 3. On paper: the slip alone, in the width of a roll.
  await c.evaluate(() => { window.hold = true; });
  await button(c, 'Réimprimer le dernier bon').click();
  await becomes(async () => (await papers(c)).length, 2);
  await c.emulateMedia({ media: 'print' });
  await c.setViewportSize({ width: 302, height: 700 });
  const onPaper = plain(await c.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
  const wide = await c.evaluate(() => [...document.querySelectorAll('[data-testid=kitchen-slip] *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length);
  const size = await c.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.slip-dish')).fontSize));
  check('on paper: the slip and nothing else, no wider than the roll, in large letters', onPaper.startsWith('Table 5 : ajout') && !/Takatak MEV|Pour imprimer|MEV-WEB/.test(onPaper) && !wide && size >= 15, `${size}px · ${onPaper.slice(0, 120)}`);
  await shot(c, '2-slip');
  await c.evaluate(() => { window.hold = false; window.dispatchEvent(new Event('afterprint')); });
  await c.emulateMedia({ media: 'screen' });
  await c.setViewportSize({ width: 1280, height: 900 });

  // 4. By itself, on this device; for an order, then at the counter after the invoice.
  await kitchen(c).getByLabel("Sur cet appareil, l'imprimer à chaque commande").check();
  await order('6', ['Gâteau']);
  await save();
  check('on a device where one wants it, the slip comes out by itself', await becomes(async () => (await papers(c)).map((t) => /^Table 6/.test(t)), [true]) && await visible(kitchen(c).getByText(/La cuisine a tout/)));
  await c.goto(`${web}/transactions/new`);
  await c.getByLabel('Service').selectOption('CMP');
  await c.getByRole('button', { name: /^Poutine/ }).first().click();
  await c.getByLabel('Mode de paiement').selectOption('DEBIT_CARD');
  await c.getByRole('button', { name: /^Émettre/ }).first().click();
  await c.waitForURL(/\/transactions\/[0-9a-f-]{36}/, { timeout: 20_000 });
  await becomes(async () => (await papers(c)).length, 2);
  const [invoice, slip] = (await papers(c)).map((t) => plain(t).replace(/\s+/g, ' '));
  const number = /Transaction\D*(\d+)|N°\D*(\d+)/i.exec(await c.getByRole('heading', { level: 2 }).innerText());
  check('at the counter: the invoice, then the slip, each on its own paper, with the number to call', /TOTAL/.test(invoice) && !/Bon de cuisine/.test(invoice) && /^N° \d+/.test(slip) && slip.includes('Au comptoir') && !/TOTAL|\$/.test(slip), `${number?.[0] ?? ''} · ${slip}`);
  await shot(c, '3-counter');

  // 5. Another screen that did not see it change.
  await button(late, 'Réimprimer le dernier bon').waitFor({ timeout: 5_000 }).catch(() => undefined);
  const fresh = await api('POST', '/transactions', { deviceId: device.id, items: [{ description: 'Thé', quantity: '1', unitPriceCents: 300, tax: 'FP' }], paymentMode: 'AUC', documentKind: 'ADDITION', printFormat: 'NON', serviceType: 'TBL', tableNumber: '7' }, cashier.accessToken);
  await late.goto(`${web}/transactions/${fresh.id}`);
  await button(late, 'Bon de cuisine').waitFor();
  await api('POST', `/transactions/${fresh.id}/kitchen`, {}, cashier.accessToken);
  await button(late, 'Bon de cuisine').click();
  check('given from another screen meanwhile: this one says so, and prints nothing', await visible(late.getByRole('alert').filter({ hasText: 'La cuisine a déjà ce bon' })) && (await papers(late)).length === 0 && await visible(kitchen(late).getByText(/La cuisine a tout/)));

  // 6. A large invoice, for a company.
  const small = await sell('Repas', 40000);
  const large = await sell('Souper de groupe', 48000); // 551.88 with the taxes
  await late.goto(`${web}/transactions/${small.id}`);
  await visible(kitchen(late));
  check('under $500, no document for a company', await late.getByTestId('company').count() === 0);
  const sent = [];
  late.on('request', (r) => sent.push(`${r.url()} ${r.postData() ?? ''}`));
  await late.goto(`${web}/transactions/${large.id}`);
  await button(late, 'Document complémentaire').click();
  const name = `Construction Exemple ${run} inc.`;
  check('from $500, taxes included: its name, and how it was paid, already written', await visible(late.getByLabel("Nom de l'entreprise")) && /^Payée le \d+ janvier 20\d\d : argent comptant$|^Payée le .+ : argent comptant$/.test(plain(await late.getByLabel('Modalités de paiement').inputValue())));
  await button(late, 'Imprimer le document').click();
  check('without a name, nothing is printed', (await papers(late)).length === 0);
  await late.getByLabel("Nom de l'entreprise").fill(name);
  await shot(late, '4-company');
  await button(late, 'Imprimer le document').click();
  await becomes(async () => (await papers(late)).length, 1);
  const document = plain((await papers(late))[0]).replace(/\s+/g, ' ');
  check('the document: the name, the terms, which invoice it goes with, and no amount', document.includes(name) && document.includes('argent comptant') && new RegExp(`à la facture n° ${large.noTrans} du `).test(document) && document.includes("Ce document n'est pas une facture") && !/\$|551|TPS|TVQ/.test(document), document);
  await late.waitForTimeout(500);
  check('the name went on the paper, and nowhere else', !sent.some((s) => s.includes('Construction') || s.includes(run + ' inc')) && !(await late.evaluate(() => JSON.stringify(localStorage))).includes('Construction'));

  // 7. Not on what is not cooked.
  const note = await api('POST', `/transactions/${small.id}/credit-note`, { full: true }, boss.accessToken);
  await late.goto(`${web}/transactions/${note.id}`);
  await late.getByTestId('printing').waitFor();
  check('a credit note has neither', await kitchen(late).count() === 0 && await late.getByTestId('company').count() === 0);
  const phone = await open(cashier, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.goto(`${web}/transactions/${large.id}`);
  await phone.getByRole('button', { name: 'Document complémentaire' }).tap();
  check('on a phone, nothing wider than the screen', await visible(kitchen(phone)) && await phone.evaluate(() => [...document.querySelectorAll('main *')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1; })));
  await shot(phone, '5-phone');
});
