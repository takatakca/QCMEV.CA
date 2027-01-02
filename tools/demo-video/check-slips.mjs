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
      window.papers.push([...document.querySelectorAll('.receipt-sheet[data-printing]')].map((s) => [...s.querySelectorAll('pre, p:not(.receipt-notice)')].map((e) => e.textContent).join(' ')).join('\n---\n'));
      if (!window.hold) window.dispatchEvent(new Event('afterprint'));
    };
  };
  const open = async (who, options) => {
    const p = await signedIn(browser, who, options);
    await p.addInitScript(printer);
    return p;
  };
  const papers = (p) => p.evaluate(() => window.papers);
  /** What comes out after `work`: as many papers as said, and the last one. */
  const prints = async (p, count, work) => {
    const before = (await papers(p)).length;
    await work();
    return (await becomes(async () => (await papers(p)).length - before, count)) ? plain((await papers(p)).at(-1)).replace(/\s+/g, ' ') : '';
  };
  /** The same paper as the printer gets it, on a roll of 80 mm: what is displayed, and how large. */
  const onRoll = async (p, sheet, n, work) => {
    await p.evaluate(() => { window.hold = true; });
    await prints(p, 1, work);
    await p.emulateMedia({ media: 'print' });
    await p.setViewportSize({ width: 302, height: 700 });
    const seen = await p.evaluate((id) => {
      const letters = [...document.querySelectorAll(`[data-testid=${id}] p`)];
      return { text: document.body.innerText, wide: letters.filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length, px: Math.min(...letters.map((e) => parseFloat(getComputedStyle(e).fontSize))) };
    }, sheet);
    await shot(p, n);
    await p.evaluate(() => { window.hold = false; window.dispatchEvent(new Event('afterprint')); });
    await p.emulateMedia({ media: 'screen' });
    await p.setViewportSize({ width: 1280, height: 900 });
    return { ...seen, text: plain(seen.text).replace(/\s+/g, ' ') };
  };
  const kitchen = (p) => p.getByTestId('kitchen');
  const says = async (p) => plain(await kitchen(p).innerText());
  const c = await open(cashier);
  /** An order as one takes it: the table, then what they want. */
  const order = async (table, items) => {
    await c.goto(`${web}/transactions/new`);
    await c.getByLabel('Service').selectOption('TBL');
    await c.getByLabel('N° de table').fill(table);
    for (const name of items) await c.getByRole('button', { name: new RegExp(`^${name}`) }).first().click();
  };
  /** The button that issues, at the bottom of the form or next to it. */
  const send = async (words) => {
    const from = c.url();
    await c.getByRole('button', { name: words }).locator('visible=true').first().click();
    await c.waitForURL((u) => u.href !== from && /\/transactions\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 20_000 });
  };
  const save = () => send(/Enregistrer la commande/);

  // 1. An order at a table.
  await order('5', ['Poutine', 'Poutine', 'Café']);
  await button(c, '+ Précisions').click();
  await c.getByLabel('Précisions sur').selectOption({ label: 'Poutine' });
  await c.getByLabel('Sous l’article, une par ligne').fill('Sans oignon');
  await save();
  check('the page of the order says what the kitchen does not have yet', await visible(kitchen(c).getByText('À préparer : 2 Poutine (Sans oignon) · 1 Café')) && (await papers(c)).length === 0);
  await shot(c, '1-order');
  const words = await prints(c, 1, () => button(c, 'Bon de cuisine').click());
  check('the slip: the table, who, the dishes and their details, without a price nor a code', /^Table 5/.test(words) && words.includes('Hélène') && /2 Poutine ?Sans oignon/.test(words) && /1 Café/.test(words) && !/\$|12[.,]95|TPS|CODE QR|FACTURE/.test(words), words);
  check('then the kitchen has it all', await visible(kitchen(c).getByText(/La cuisine a tout, depuis \d+ h \d+\./)) && await button(c, 'Bon de cuisine').count() === 0);
  check('nothing came out of the printer: the same slip again', await prints(c, 1, () => button(c, 'Réimprimer le dernier bon').click()) === words);

  // 2. They add a dessert, and give up the coffee.
  const at5 = c.url();
  const late = await open(boss); // another screen, still on the order as it was
  await late.goto(at5);
  await visible(kitchen(late));
  await c.getByRole('link', { name: 'Ajouter ou modifier' }).click();
  await c.getByRole('button', { name: /^Gâteau/ }).first().click();
  await button(c, "Retirer l'article 2").click();
  await save();
  check('only what is new, and what is not to be made any more', await visible(kitchen(c).getByText('À ajouter : 1 Gâteau')) && await visible(kitchen(c).getByText('À ne plus préparer : 1 Café')) && !(await says(c)).includes('Poutine'));
  const more = await prints(c, 1, () => button(c, 'Bon de cuisine').click());
  check('and so does its slip', /^Table 5 : ajout/.test(more) && /1 Gâteau/.test(more) && /NE PLUS PRÉPARER ?1 Café/.test(more) && !more.includes('Poutine'), more);

  // 3. On paper: the slip alone, in the width of a roll.
  const roll = await onRoll(c, 'kitchen-slip', '2-slip', () => button(c, 'Réimprimer le dernier bon').click());
  check('on paper: the slip and nothing else, no wider than the roll, in large letters', roll.text === more && !roll.wide && roll.px >= 13, `${roll.px}px · ${roll.text}`);

  // 4. By itself, on this device; for an order, then at the counter after the invoice.
  await kitchen(c).getByLabel("Sur cet appareil, l'imprimer à chaque commande").check();
  await order('6', ['Gâteau']);
  check('on a device where one wants it, the slip comes out by itself', /^Table 6/.test(await prints(c, 1, save)) && await visible(kitchen(c).getByText(/La cuisine a tout/)));
  await c.goto(`${web}/transactions/new`);
  await c.getByLabel('Service').selectOption('CMP');
  await c.getByRole('button', { name: /^Poutine/ }).first().click();
  await c.getByLabel('Mode de paiement').selectOption('DEBIT_CARD');
  const slip = await prints(c, 2, () => send(/Émettre et imprimer/));
  const invoice = plain((await papers(c)).at(-2)).replace(/\s+/g, ' ');
  const [, number] = /^Facture (\d+)/.exec(plain(await c.getByRole('heading', { level: 2 }).innerText())) ?? [];
  check('at the counter: the invoice, then the slip, each on its own paper, with the number to call', /TOTAL/.test(invoice) && !/Bon de cuisine/.test(invoice) && slip.startsWith(`N° ${number} `) && slip.includes('Au comptoir') && !/TOTAL|\$/.test(slip), slip);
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
  const { text: document, wide, px } = await onRoll(late, 'company-document', '6-document', () => button(late, 'Imprimer le document').click());
  check('the document: the name, the terms, which invoice it goes with, and no amount', document.includes(name) && document.includes('argent comptant') && new RegExp(`à la facture n° ${large.noTrans} du `).test(document) && document.includes("Ce document n'est pas une facture") && !/\$|551|TPS|TVQ|Takatak MEV/.test(document) && !wide && px >= 13, `${px}px · ${document}`);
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
