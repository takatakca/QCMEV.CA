#!/usr/bin/env node
/**
 * Browser check of an addition split between the customers of a table (backend/src/transactions/split.ts), against a running
 * stack in SIMULATOR mode, on a phone and on a computer: who takes what, the same amounts before and after, all the additions in
 * one print, each customer paid in turn; the answer lost on the way, another screen, MEV-WEB that refuses one of them; the
 * discounts, the service charge and the package that follow.
 *
 *   node tools/demo-video/check-split.mjs <demo.json with {"web", "api"}> [<screenshots dir>]
 */
import fs from 'node:fs';
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
const demo = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

await main(async (browser) => {
  const { boss, cashier, device } = await restaurant('Table séparée');
  const item = (description, unitPriceCents, quantity = '1') => ({ description, quantity, unitPriceCents, tax: 'FP' });
  const MEAL = [item('Poutine', 1295), item('Nachos à partager', 1600), item('Bière', 750, '3')];
  const order = (tableNumber, extra = {}) => api('POST', '/transactions', { deviceId: device.id, items: MEAL, paymentMode: 'AUC', documentKind: 'ADDITION', printFormat: 'NON', serviceType: 'TBL', tableNumber, numberOfCovers: 3, ...extra }, cashier.accessToken);
  const read = (id) => api('GET', `/transactions/${id}`, undefined, boss.accessToken);
  const bills = async (id) => (await api('GET', `/transactions/${id}/settlement`, undefined, boss.accessToken)).split;
  const open = async (session, options) => {
    const page = await signedIn(browser, session, options);
    await page.addInitScript(() => {
      window.papers = [];
      window.print = () => { window.papers.push([...document.querySelectorAll('.receipt-sheet[data-printing]')].map((s) => s.innerText)); if (!window.holdPaper) window.dispatchEvent(new Event('afterprint')); };
    });
    return page;
  };
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const customer = (page, n) => page.getByTestId('customer').nth(n - 1);
  const amounts = async (page) => plain((await page.getByTestId('customer').allInnerTexts()).map((t) => t.split('\n').pop()).join(' / '));
  const unit = (page, name, n = 0) => page.getByTestId('unit').filter({ hasText: name }).nth(n);
  const fits = (page) => page.evaluate(() => [...document.querySelectorAll('main *')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1; }));
  const dollars = (cents) => `${(cents / 100).toFixed(2).replace('.', ',')} $`;
  const at = (page, path) => page.waitForURL((u) => path.test(u.pathname), { timeout: 20_000 });
  const rows = async (page) => (await page.getByTestId('split-bill').allInnerTexts()).map((t) => plain(t).replace(/\s+/g, ' '));

  // 1. On the phone of the person who serves: from the order to « who takes what ».
  const t = await open(cashier, PHONE);
  const meal = await order('5');
  await t.goto(`${web}/transactions/${meal.id}`);
  await t.getByRole('link', { name: 'Séparer', exact: true }).tap();
  await at(t, /\/split$/);
  check('as many customers as there are people at the table, and everything is still to give', await visible(t.getByRole('heading', { name: 'Séparer l\'addition 1 · table 5' })) && await t.getByTestId('customers').innerText() === '3' && await amounts(t) === '0,00 $ / 0,00 $ / 0,00 $' && /Reste à donner : 5 articles, 51,45 \$/.test(plain(await t.getByTestId('left').innerText())));
  check('three beers are three things to give', await t.getByTestId('unit').count() === 5 && await t.getByTestId('unit').filter({ hasText: 'Bière' }).count() === 3);
  check('nothing leaves before everything is given', await button(t, 'Imprimer les 3 additions').isDisabled());
  await unit(t, 'Poutine').tap();
  await unit(t, 'Nachos').tap();
  check('the first customer takes: it shows, with what they would pay', await unit(t, 'Poutine').getAttribute('aria-pressed') === 'true' && await becomes(() => amounts(t), '33,29 $ / 0,00 $ / 0,00 $'));
  await customer(t, 2).tap();
  check('the second one has nothing yet; what the first one took says who has it', await unit(t, 'Poutine').getAttribute('aria-pressed') === 'false' && /Pris par le client 1/.test(await unit(t, 'Poutine').innerText()));
  await unit(t, 'Nachos').tap();
  await unit(t, 'Bière', 0).tap();
  await customer(t, 3).tap();
  await unit(t, 'Nachos').tap();
  check('touched for three customers: shared in three', /en 3 parts/.test(plain(await unit(t, 'Nachos').innerText())) && /Pris par les clients 1, 2 et 3/.test(await unit(t, 'Nachos').innerText()));
  await shot(t, '1-phone');
  check('the page fits a phone', await fits(t));
  await button(t, 'Le reste au client 3').tap();
  check('one gesture gives the rest to one of them', await becomes(() => t.getByTestId('left').count(), 0));
  const before = await amounts(t);
  const total = plain(await t.getByTestId('total').innerText());
  check('the additions and the total, before anything is issued', before === '21,02 $ / 14,75 $ / 23,38 $' && total === 'Les 3 additions font 59,15 $.', `${before} · ${total}`);

  // 2. One customer fewer, then back.
  await button(t, 'Un client de moins').tap();
  check('one customer fewer: what they had alone is to give again', await t.getByTestId('customers').innerText() === '2' && /Reste à donner : 2 articles/.test(plain(await t.getByTestId('left').innerText())) && /en 2 parts/.test(plain(await unit(t, 'Nachos').innerText())) && await customer(t, 2).getAttribute('aria-pressed') === 'true');
  await button(t, 'Un client de plus').tap();
  await button(t, 'Partager le reste entre tous').tap();
  check('the third one shares what is left', /en 3 parts/.test(plain(await unit(t, 'Bière', 1).innerText())));
  await button(t, 'Recommencer').tap();
  await button(t, 'Tout partager en parts égales').tap();
  check('or everything in equal parts; a cent more in all is explained', await becomes(() => amounts(t), '19,72 $ / 19,72 $ / 19,72 $') && plain(await t.getByTestId('total').innerText()) === "Les 3 additions font 59,16 $. L'addition était de 59,15 $ : les taxes s'arrondissent sur chacune.");
  await button(t, 'Recommencer').tap();
  for (const [n, ...takes] of [[1, 'Poutine', 'Nachos'], [2, 'Nachos', 'Bière'], [3, 'Nachos']]) {
    await customer(t, n).tap();
    for (const name of takes) await unit(t, name).tap();
  }
  await button(t, 'Le reste au client 3').tap();
  check('the same again', await amounts(t) === before);

  // 3. All printed at once, a piece of paper each.
  await t.evaluate(() => { window.holdPaper = true; });
  await button(t, 'Imprimer les 3 additions').tap();
  await at(t, /\/bills$/);
  check('the three additions go to the printer together', await becomes(() => t.evaluate(() => window.papers.map((p) => p.length)), [3]));
  const papers = (await t.evaluate(() => window.papers[0])).map(plain);
  check('the first one replaces the addition, the others are theirs, with their part of the nachos', /FACTURE RÉVISÉE/.test(papers[0]) && papers.slice(1).every((p) => /FACTURE ORIGINALE/.test(p)) && papers.every((p) => /Nachos à partager \(1\/3\)/.test(p)) && papers[1].includes('14,75 $') && papers[2].includes('23,38 $'), papers[0].slice(0, 80));
  const pages = (await t.pdf({ width: '80mm', height: '200mm' })).toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? [];
  check('each one on its own paper, and nothing else', pages.length === 3, `${pages.length} pages`);
  await t.evaluate(() => { window.holdPaper = false; window.dispatchEvent(new Event('afterprint')); });
  const issued = await bills(meal.id);
  check('what was issued is what was shown', issued.map((b) => dollars(b.totalCents)).join(' / ') === before && issued.every((b) => b.given && b.mevStatus === 'ACCEPTED'));
  check('the table: each customer, their amount, and what is left to pay', JSON.stringify(await rows(t)) === JSON.stringify(issued.map((b, i) => `Client ${i + 1} : ${dollars(b.totalCents)} Addition ${b.noTrans} · Remise au client Encaisser`)) && plain(await t.getByTestId('still-to-pay').innerText()) === 'Reste à payer : 59,15 $, 3 clients.', (await rows(t)).join(' | '));
  check('printed: no second original, but a way out of a printer problem', await t.getByRole('button', { name: /^Imprimer/ }).count() === 0 && await visible(button(t, "Rien n'est sorti ? Réessayer")));
  await button(t, "Rien n'est sorti ? Réessayer").tap();
  check('the three again', await becomes(() => t.evaluate(() => window.papers.map((p) => p.length)), [3, 3]));
  await shot(t, '2-table');
  check('the table fits a phone', await fits(t));
  await t.reload();
  check('opened again, nothing prints by itself', await visible(t.getByTestId('split-bill')) && await t.evaluate(() => window.papers.length) === 0);

  // 4. Each customer in turn.
  await t.getByRole('link', { name: 'Encaisser (client 1)' }).tap();
  await at(t, new RegExp(`/transactions/${issued[0].id}$`));
  check('their addition says which customer it is', await visible(t.getByTestId('split-table').getByText('Client 1 de 3.')));
  await t.getByLabel('Mode de paiement').selectOption('DEB');
  await button(t, 'Paiement reçu : fermer').tap();
  const next = t.getByRole('link', { name: `Encaisser le client 2 : ${dollars(issued[1].totalCents)}` });
  check('paid: the next customer, and their amount', await visible(next));
  await shot(t, '3-next-customer');
  await next.tap();
  await at(t, new RegExp(`/transactions/${issued[1].id}$`));
  await t.getByLabel('Mode de paiement').selectOption('CRE');
  await button(t, 'Paiement reçu : fermer').tap();
  await t.getByRole('link', { name: `Encaisser le client 3 : ${dollars(issued[2].totalCents)}` }).tap();
  await at(t, new RegExp(`/transactions/${issued[2].id}$`));
  await button(t, 'Client parti sans payer').tap();
  await button(t, 'Confirmer').tap();
  await t.getByRole('heading', { name: /^Parti sans payer/ }).waitFor();
  check('after the last one, nobody is left to pay', await visible(t.getByTestId('split-table').getByText('Client 3 de 3.')) && await t.getByTestId('split-table').getByRole('link').count() === 1);
  await t.getByRole('link', { name: 'Voir les 3 additions' }).tap();
  check('the table says how each one ended', await becomes(async () => (await rows(t)).map((r) => r.match(/· (.*?) Reçu \d+$/)?.[1]), ['Payée', 'Payée', 'Parti sans payer']) && plain(await t.getByTestId('still-to-pay').innerText()) === 'Tout est réglé.');
  await t.goto(`${web}/transactions/${meal.id}/split`);
  check('a split addition is not split twice: its page leads to the table', await visible(t.getByTestId('split-table').getByText('Addition séparée en 3.')) && new URL(t.url()).pathname === `/transactions/${meal.id}`);

  // 5. On a computer. The answer is lost: pressed again, the same additions. Another screen was faster.
  const c = await open(boss);
  const lost = await order('6', { numberOfCovers: 2 });
  await c.goto(`${web}/transactions/${lost.id}/split`);
  await button(c, 'Tout partager en parts égales').click();
  let cut = 2; // the site tries once more by itself
  await c.route(/\/split$/, async (route) => { if (route.request().method() !== 'POST' || !cut) return route.continue(); cut--; await route.fetch(); return route.abort(); });
  await button(c, 'Enregistrer sans les remettre').click();
  check('the answer is lost: the page says to press again', await visible(c.getByText("La réponse n'est pas arrivée. Appuyez de nouveau : rien ne partira deux fois.")));
  await button(c, 'Enregistrer sans les remettre').click();
  await at(c, /\/bills$/);
  check('pressed again: the same additions, once, and no paper', (await bills(lost.id)).length === 2 && (await api('GET', '/transactions/open?table=6', undefined, boss.accessToken)).count === 2 && await c.evaluate(() => window.papers.length) === 0);
  check('not given yet: it is said', await becomes(async () => (await rows(c)).every((r) => /Pas encore remise/.test(r)), true));
  await shot(c, '4-computer');

  const race = await order('7', { numberOfCovers: 2 });
  await c.goto(`${web}/transactions/${race.id}/split`);
  await button(c, 'Tout partager en parts égales').click();
  await api('POST', `/transactions/${race.id}/split`, { customers: 2, items: race.items.map((i) => ({ id: i.id, to: Array.from({ length: Number(i.quantity) }, () => [1, 2]) })), printFormat: 'NON' }, cashier.accessToken);
  await button(c, 'Imprimer les 2 additions').click();
  check('another screen was faster: nothing more is issued, and it is said', await visible(c.getByText("Ce document vient d'être remplacé depuis un autre écran.")) && (await api('GET', '/transactions/open?table=7', undefined, boss.accessToken)).count === 2);

  // 6. MEV-WEB refuses the part of the first customer: the whole addition counts again, until it is done again.
  const refused = await order('8', { numberOfCovers: 2 });
  await c.goto(`${web}/transactions/${refused.id}/split`);
  await unit(c, 'Poutine').click();
  await customer(c, 2).click();
  await button(c, 'Le reste au client 2').click();
  await shot(c, '5-computer-split');
  await fetch(`${demo.api}/mev-simulator/_control`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refuseNext: 1 }) });
  await button(c, 'Imprimer les 2 additions').click();
  await at(c, /\/bills$/);
  check('the page says it, and only the accepted one is printed', await becomes(async () => (await rows(c)).map((r) => /Sa part est refusée par le MEV-WEB/.test(r)), [true, false]) && await becomes(() => c.evaluate(() => window.papers.map((p) => p.length)), [1]), (await rows(c)).join(' | '));
  check('and that it comes first', plain(await c.getByTestId('still-to-pay').innerText()) === "Refaites d'abord ce que le MEV-WEB a refusé.");
  await shot(c, '6-refused');
  await c.getByRole('link', { name: 'Refaire (client 1)' }).click();
  await c.getByTestId('refused').getByRole('button', { name: /^Refaire/ }).click();
  check('done again: the table is as it was asked', await becomes(async () => (await bills(refused.id)).map((b) => [b.totalCents === refused.totalCents, b.refused]), [[false, null], [false, null]]));

  // 7. A discount, a service charge and a package go with what each one takes.
  const less = await order('9', { numberOfCovers: 2, items: [{ ...MEAL[0], discount: { percent: '10' } }, MEAL[1], { ...item('Souper', 3500), inPackage: true }], discount: { cents: 300 }, servicePercent: '15' });
  await c.goto(`${web}/transactions/${less.id}/split`);
  check('only the items are given out, and the page says what follows them', await visible(c.getByText('Les rabais, les frais de service et le forfait suivent ce que chacun prend.')) && await c.getByTestId('unit').count() === 3 && /Dans le forfait/.test(await unit(c, 'Souper').innerText()) && /Reste à donner : 3 articles, 63,95 \$ avant rabais, frais et taxes/.test(plain(await c.getByTestId('left').innerText())));
  await unit(c, 'Poutine').click();
  await customer(c, 2).click();
  await button(c, 'Le reste au client 2').click();
  const shared = await amounts(c);
  await button(c, 'Imprimer les 2 additions').click();
  await at(c, /\/bills$/);
  await becomes(() => c.evaluate(() => window.papers.length), 1);
  const two = await bills(less.id);
  const notes = (await c.evaluate(() => window.papers.at(-1))).map((x) => plain(x).replace(/ +/g, ' '));
  await shot(c, '7-with-a-discount');
  check('what was issued is what was shown, each with its part of the discount', two.map((b) => dollars(b.totalCents)).join(' / ') === shared && /Poutine 12,95 \$ FP\nRabais 10 % : Poutine -1,30 \$ FP\nRabais -1,26 \$ FP\nFrais de service 15 % 1,56 \$ FP/.test(notes[0]) && /Rabais -1,74 \$ FP\nFrais de service 15 % 2,14 \$ FP\nFORFAIT -35,00 \$ FP\n1 x Souper 35,00 \$ FP/.test(notes[1]), shared);

  const log = await api('GET', '/operators/audit?take=100', undefined, boss.accessToken);
  check('the activity log says who split an addition, and no alarm about a lower one', log.entries.filter((e) => e.action === 'billSplit').length === 5 && !log.entries.some((e) => e.action === 'billReduced'));
  await c.goto(`${web}/account#activity`);
  check('an accountant finds the same total', (await read(issued[0].id)).subtotalCents + (await read(issued[1].id)).subtotalCents + (await read(issued[2].id)).subtotalCents === meal.subtotalCents);
});
