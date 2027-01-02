#!/usr/bin/env node
/**
 * Browser check of additions put together and of items that go from one to another (backend/src/transactions/group.ts), against a
 * running stack in SIMULATOR mode, on a phone and on a computer: the same amounts before and after, nothing lost, a table split
 * by mistake put back together; additions that customers already have, the answer lost on the way, another screen, MEV-WEB that
 * refuses one of the two; what becomes of a discount and of a service charge.
 *
 *   node tools/demo-video/check-group.mjs <demo.json with {"web", "api"}> [<screenshots dir>]
 */
import fs from 'node:fs';
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
const demo = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

await main(async (browser) => {
  const { boss, cashier, device } = await restaurant('Tables jointes');
  const item = (description, unitPriceCents, quantity = '1') => ({ description, quantity, unitPriceCents, tax: 'FP' });
  const order = (tableNumber, items, extra = {}) => api('POST', '/transactions', { deviceId: device.id, items, paymentMode: 'AUC', documentKind: 'ADDITION', printFormat: 'NON', serviceType: 'TBL', tableNumber, numberOfCovers: 2, ...extra }, cashier.accessToken);
  const read = (id) => api('GET', `/transactions/${id}`, undefined, boss.accessToken);
  const open = async () => (await api('GET', '/transactions/open', undefined, boss.accessToken)).bills;
  const at = async (table) => read((await open()).find((b) => b.tableNumber === table).id);
  const lines = (t) => t.items.map((i) => `${i.quantity} ${i.description}`).join(', ');
  const control = (body) => fetch(`${demo.api}/mev-simulator/_control`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const start = async (session, options) => {
    const page = await signedIn(browser, session, options);
    await page.addInitScript(() => {
      window.papers = [];
      window.print = () => { window.papers.push([...document.querySelectorAll('.receipt-sheet[data-printing]')].map((s) => s.innerText)); window.dispatchEvent(new Event('afterprint')); };
    });
    return page;
  };
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const other = (page, text) => page.getByTestId('other').filter({ hasText: text });
  const unit = (page, name, n = 0) => page.getByTestId('unit').filter({ hasText: name }).nth(n);
  const others = async (page) => (await page.getByTestId('other').allInnerTexts()).map((t) => plain(t).replace(/\s+/g, ' '));
  const rows = async (page) => (await page.getByTestId('split-bill').allInnerTexts()).map((t) => plain(t).replace(/\s+/g, ' '));
  const said = async (page, id) => plain(await page.getByTestId(id).innerText());
  const fits = (page) => page.evaluate(() => [...document.querySelectorAll('main *')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1; }));
  const dollars = (cents) => `${(cents / 100).toFixed(2).replace('.', ',')} $`;
  const arrives = (page, path) => page.waitForURL((u) => path.test(u.pathname), { timeout: 20_000 });
  const ONE = /^\/transactions\/[0-9a-f-]{36}$/;

  // 1. On the phone of the person who serves: two beers are on the wrong table.
  const t = await start(cashier, PHONE);
  const five = await order('5', [item('Poutine', 1295), item('Nachos', 1600), item('Bière', 750, '3')]);
  await t.goto(`${web}/transactions/${five.id}/move`);
  check('nothing else is open: it is said, and there is nothing to press', await visible(t.getByRole('heading', { name: "Aucune autre addition n'est ouverte." })) && await t.getByRole('button', { name: /^(Grouper|Déplacer)/ }).count() === 0);
  const twelve = await order('12', [item('Tarte', 800)]);
  const six = await order('6', [item('Bière', 750), item('Café', 300)]);
  await t.goto(`${web}/transactions/${five.id}`);
  await t.getByRole('link', { name: 'Déplacer ou grouper', exact: true }).tap();
  await arrives(t, /\/move$/);
  check('the other open additions, by table, and what is on each', await becomes(() => others(t), [`Table 6 Addition ${six.noTrans} · ${dollars(six.totalCents)}`, `Table 12 Addition ${twelve.noTrans} · ${dollars(twelve.totalCents)}`]), (await others(t)).join(' | '));
  await other(t, 'Table 6').tap();
  check('one is chosen: it stays alone on the screen, and both ways are offered', (await others(t)).length === 1 && await visible(button(t, 'Grouper les 2 additions')) && await button(t, 'Déplacer 1 article').isDisabled());
  check('the total of both together is shown before', (await said(t, 'together')).endsWith(`Total : ${dollars(Math.round((five.subtotalCents + six.subtotalCents) * 1.14975))}.`), await said(t, 'together'));
  await unit(t, 'Bière', 0).tap();
  await unit(t, 'Bière', 2).tap();
  const primary = (page) => page.locator('main .btn-primary, #page .btn-primary').allInnerTexts();
  check('what is being done is the main button, so that nobody groups two tables for a beer', JSON.stringify(await primary(t)) === JSON.stringify(['Déplacer 2 articles']), (await primary(t)).join());
  check('three beers are three things; two of them go', await t.getByTestId('unit').count() === 5 && await t.getByTestId('unit').and(t.locator('[aria-pressed=true]')).count() === 2 && await visible(button(t, 'Déplacer 2 articles')));
  const after = await said(t, 'after');
  await shot(t, '1-phone');
  check('the page fits a phone', await fits(t));
  await button(t, 'Déplacer 2 articles').tap();
  check('it is done: what went where, and nothing to print for an order', await becomes(() => said(t, 'moved'), '2 articles sont passés : table 5 → table 6.') && await t.getByRole('button', { name: /^Imprimer/ }).count() === 0 && await t.evaluate(() => window.papers.length) === 0);
  check('a screen reader and the keyboard go on from the result', await t.evaluate(() => document.activeElement?.textContent) === 'Articles déplacés');
  const [left, right] = [await at('5'), await at('6')];
  check('what was issued is what was shown', after === `Après : addition ${five.noTrans}, ${dollars(left.totalCents)} ; addition ${six.noTrans}, ${dollars(right.totalCents)}.` && JSON.stringify(await rows(t)) === JSON.stringify([`Table 5 : ${dollars(left.totalCents)} Addition ${left.noTrans} · Pas encore remise Ouvrir`, `Table 6 : ${dollars(right.totalCents)} Addition ${right.noTrans} · Pas encore remise Ouvrir`]), `${after} · ${(await rows(t)).join(' | ')}`);
  check('nothing is lost, and the same beers are one line', lines(left) === '1 Poutine, 1 Nachos, 1 Bière' && lines(right) === '3 Bière, 1 Café' && left.subtotalCents + right.subtotalCents === five.subtotalCents + six.subtotalCents, `${lines(left)} / ${lines(right)}`);
  await shot(t, '2-moved');
  check('the result fits a phone', await fits(t));

  // 2. The three tables join.
  await t.getByRole('link', { name: 'Ouvrir (table 5)' }).tap();
  await arrives(t, new RegExp(`/transactions/${left.id}$`));
  await t.getByRole('link', { name: 'Déplacer ou grouper', exact: true }).tap();
  await other(t, 'Table 6').tap();
  await button(t, 'Ajouter une autre addition').tap();
  await other(t, 'Table 12').tap();
  const total = (await said(t, 'together')).match(/Total : (.*)\.$/)[1];
  check('three together: it is all or nothing', await visible(button(t, 'Grouper les 3 additions')) && await t.getByTestId('unit').count() === 0 && /prend tout ce qui est sur l'addition \d+ \(table 6\) et l'addition \d+ \(table 12\), et reste à la table 5/.test(await said(t, 'together')));
  await button(t, 'Grouper les 3 additions').tap();
  await arrives(t, ONE);
  const all = await at('5');
  check('one addition is left, at table 5, with the total that was shown', (await open()).length === 1 && dollars(all.totalCents) === total && lines(all) === '1 Poutine, 1 Nachos, 4 Bière, 1 Café, 1 Tarte' && all.numberOfCovers === 6, `${total} · ${lines(all)}`);
  check('its page says what it bills too, and nothing was printed', await visible(t.getByTestId('groups')) && await t.getByTestId('groups').getByRole('link').count() === 2 && await t.evaluate(() => window.papers.length) === 0);
  await shot(t, '3-together');
  await t.goto(`${web}/transactions/${right.id}`);
  check('the one that was taken in leads to it, and can no longer be paid', await visible(t.getByTestId('grouped-into').getByRole('link', { name: new RegExp(`^${all.noTrans} du`) })) && await button(t, 'Paiement reçu : fermer').count() === 0);
  await t.goto(`${web}/transactions/${right.id}/move`);
  check('nor moved again', await becomes(async () => new URL(t.url()).pathname, `/transactions/${right.id}`));

  // 3. Split by mistake, then put back together.
  await t.goto(`${web}/transactions/${all.id}/split`);
  await button(t, 'Tout partager en parts égales').tap();
  await button(t, 'Imprimer les 6 additions').tap();
  await arrives(t, /\/bills$/);
  await becomes(() => t.evaluate(() => window.papers.length), 1);
  await t.getByRole('link', { name: "Recoller l'addition" }).tap();
  await arrives(t, /\/move$/);
  check('the other customers are chosen already, and they have their paper', await visible(button(t, 'Grouper les 6 additions')) && (await others(t)).length === 5 && await visible(t.getByTestId('given')));
  await button(t, 'Grouper les 6 additions').tap();
  await arrives(t, ONE);
  const whole = await at('5');
  check('the shared dishes are dishes again, at the same total', lines(whole) === lines(all) && whole.totalCents === all.totalCents && (await open()).length === 1, lines(whole));
  check('the customers had a paper: the one that replaces them all is printed', await becomes(() => t.evaluate(() => window.papers.length), 2) && /FACTURE RÉVISÉE[\s\S]*Remplace \d+ factures/.test(plain(await t.evaluate(() => window.papers[1][0]))));
  check('it is one addition again: no more « client 1 de 6 »', await visible(t.getByTestId('close-bill')) && await t.getByTestId('split-table').count() === 0);

  // 4. On a computer: two customers already have their addition.
  const c = await start(boss);
  const given = (table, items) => order(table, items, { printFormat: 'PAP' });
  const [eight, nine] = [await given('8', [item('Soupe', 700), item('Pain', 250)]), await given('9', [item('Salade', 900)])];
  for (const b of [eight, nine]) await api('POST', `/transactions/${b.id}/printed`, {}, boss.accessToken);
  await c.goto(`${web}/transactions/${eight.id}/move`);
  await other(c, 'Table 9').click();
  check('a customer has one of them: it is to take back', await said(c, 'given') === 'Un client a déjà une de ces additions : reprenez-la, elle sera remplacée.');
  await unit(c, 'Pain').click();
  await shot(c, '4-computer');
  await button(c, 'Déplacer 1 article').click();
  check('both are printed together, a piece of paper each, and each one replaces the one before', await becomes(() => c.evaluate(() => window.papers.map((p) => p.map((s) => /FACTURE RÉVISÉE/.test(s)))), [[true, true]]) && await becomes(async () => (await rows(c)).map((r) => /Remise au client/.test(r)), [true, true]));
  await button(c, "Rien n'est sorti ? Réessayer").click();
  check('nothing had come out: the same two again', await becomes(() => c.evaluate(() => window.papers.map((p) => p.length)), [2, 2]));
  await c.getByRole('link', { name: 'Ouvrir (table 9)' }).click();
  await arrives(c, ONE);
  await c.getByRole('link', { name: 'Déplacer ou grouper', exact: true }).click();
  await other(c, 'Table 8').click();
  for (const name of ['Salade', 'Pain']) await unit(c, name).click();
  check('everything goes: one addition is left, at the other table', /^Tout part : il reste une seule addition, table 8, de /.test(await said(c, 'after')) && await visible(button(c, 'Tout déplacer')));
  await c.getByRole('link', { name: "Dans l'autre sens" }).click();
  check('or the other way round: the same two, seen from table 8', await visible(c.getByRole('heading', { name: /table 8$/ })) && await becomes(async () => (await others(c)).length === 1 && /^Table 9 /.test((await others(c))[0]), true) && await unit(c, 'Soupe').getAttribute('aria-pressed') === 'false');
  await c.getByRole('link', { name: "Dans l'autre sens" }).click();
  for (const name of ['Salade', 'Pain']) await unit(c, name).click();
  await button(c, 'Tout déplacer').click();
  await arrives(c, ONE);
  const paper = () => c.evaluate(() => window.papers.at(-1)?.[0] ?? '').then(plain);
  check('one paper, which refers to the first addition of each', await becomes(async () => (await paper()).match(/Réf\. ?: transaction \d+/g)?.length, 2) && (await open()).filter((b) => ['8', '9'].includes(b.tableNumber)).length === 1, await paper());

  // 5. The answer is lost: pressed again, the same additions. Another screen was faster.
  const [one, two] = [await order('1', [item('Thé', 300), item('Biscuit', 200)]), await order('2', [item('Jus', 400)])];
  await c.goto(`${web}/transactions/${one.id}/move`);
  await other(c, 'Table 2').click();
  await unit(c, 'Biscuit').click();
  let cut = 2; // the site tries once more by itself
  await c.route(/\/move$/, async (route) => { if (route.request().method() !== 'POST' || !cut) return route.continue(); cut--; await route.fetch(); return route.abort(); });
  await button(c, 'Déplacer 1 article').click();
  check('the answer is lost: the page says to press again', await visible(c.getByText("La réponse n'est pas arrivée. Appuyez de nouveau : rien ne partira deux fois.")));
  await button(c, 'Déplacer 1 article').click();
  check('pressed again: the same two additions, once', await becomes(() => said(c, 'moved'), '1 article est passé : table 1 → table 2.') && (await open()).filter((b) => ['1', '2'].includes(b.tableNumber)).length === 2 && lines(await at('2')) === '1 Jus, 1 Biscuit');
  await c.goto(`${web}/transactions/${(await at('1')).id}/move`);
  await other(c, 'Table 2').click();
  await api('POST', `/transactions/${(await at('2')).id}/close`, { outcome: 'PAID', paymentMode: 'DEB' }, cashier.accessToken);
  await button(c, 'Grouper les 2 additions').click();
  check('another screen was faster: nothing leaves, and the list is up to date', await visible(c.getByText('Une de ces additions vient de changer depuis un autre écran')) && await becomes(async () => (await others(c)).some((o) => /^Table 2 /.test(o)), false) && await c.getByRole('button', { name: /^Grouper/ }).count() === 0 && lines(await at('1')) === '1 Thé');

  // 6. MEV-WEB refuses one of the two: it is said, and done again.
  const [three, four] = [await order('3', [item('Steak', 2900), item('Vin', 1100)]), await order('4', [item('Pâtes', 1900)])];
  await c.goto(`${web}/transactions/${three.id}/move`);
  await other(c, 'Table 4').click();
  await unit(c, 'Vin').click();
  await control({ refuseNext: 1 });
  await button(c, 'Déplacer 1 article').click();
  check('MEV-WEB refuses one of the two: it comes first', await becomes(() => said(c, 'moved'), 'Le MEV-WEB en a refusé une partie : refaites-la.') && await becomes(async () => (await rows(c)).map((r) => /Son changement est refusé par le MEV-WEB/.test(r)), [true, false]), (await rows(c)).join(' | '));
  await shot(c, '5-refused');
  await c.goto(`${web}/transactions/${three.id}`);
  check('the addition as it was says it too, before anyone is paid for the wine twice', await visible(c.getByTestId('last-refused')) && await visible(c.getByTestId('close-bill')));
  await c.getByTestId('last-refused').getByRole('link').click();
  await c.getByTestId('refused').waitFor();
  const before = new URL(c.url()).pathname;
  await c.getByTestId('refused').getByRole('button', { name: /^Refaire/ }).click();
  await c.waitForURL((u) => ONE.test(u.pathname) && u.pathname !== before, { timeout: 20_000 });
  const [steak, wine] = [await at('3'), await at('4')];
  check('done again: each item is on one addition', lines(steak) === '1 Steak' && lines(wine) === '1 Pâtes, 1 Vin' && steak.subtotalCents + wine.subtotalCents === three.subtotalCents + four.subtotalCents, `${lines(steak)} / ${lines(wine)}`);

  // 7. A discount stays on what it was given on; the service charge is that of the addition that takes the others in.
  const party = await order('20', [item('Poutine', 1295), item('Bière', 750, '2')], { discount: { percent: '10' }, servicePercent: '15' });
  const bottle = await order('21', [{ ...item('Vin', 3000), discount: { cents: 500 } }]);
  await c.goto(`${web}/transactions/${party.id}/move`);
  await other(c, 'Table 21').click();
  check('whose service charge it will be is said before', await said(c, 'service') === `Les frais de service de l'addition ${party.noTrans} (table 20), 15 %, s'appliquent à tout.` && await c.getByTestId('unit').count() === 3);
  await unit(c, 'Bière').click();
  const shown = await said(c, 'after');
  await button(c, 'Déplacer 1 article').click();
  await becomes(() => said(c, 'moved'), '1 article est passé : table 20 → table 21.');
  const [host, guest] = [await at('20'), await at('21')];
  check('an item leaves without the discount of the whole addition: what was issued is what was shown', shown === `Après : addition ${party.noTrans}, ${dollars(host.totalCents)} ; addition ${bottle.noTrans}, ${dollars(guest.totalCents)}.` && lines(host) === '1 Poutine, 1 Bière, 1 Rabais 10 %, 1 Frais de service 15 %' && lines(guest) === '1 Vin, 1 Rabais : Vin, 1 Bière', `${shown} · ${lines(host)} / ${lines(guest)}`);
  await c.goto(`${web}/transactions/${guest.id}/move`);
  await other(c, 'Table 20').click();
  check('the other way round, it does not follow: that is said too', /^Les frais de service de l'addition \d+ \(table 20\) ne suivent pas/.test(await said(c, 'service')));
  await shot(c, '6-discounts');
  for (const name of ['Vin', 'Bière']) await unit(c, name).click();
  const sum = (await said(c, 'after')).match(/, de (.*)\.$/)[1];
  await button(c, 'Tout déplacer').click();
  await arrives(c, ONE);
  const joined = await at('20');
  check('all on one: each discount on its items, at the total that was shown', dollars(joined.totalCents) === sum && lines(joined) === '1 Poutine, 1 Rabais : Poutine, 1 Bière, 1 Rabais : Bière, 1 Vin, 1 Rabais : Vin, 1 Bière, 1 Frais de service 15 %', `${sum} · ${lines(joined)}`);

  const training = await order('T', [item('Essai', 100)], { training: true });
  await c.goto(`${web}/transactions/${training.id}`);
  check('a training addition is not put with real ones', await visible(c.getByTestId('close-bill')) && await c.getByRole('link', { name: 'Déplacer ou grouper' }).count() === 0);
  const log = await api('GET', '/operators/audit?take=100', undefined, boss.accessToken);
  const times = (action) => log.entries.filter((e) => e.action === action).length;
  check('the activity log says who did it, and no alarm about a lower addition', times('itemsMoved') === 5 && times('billsGrouped') === 4 && times('billReduced') === 0, `${times('itemsMoved')} ${times('billsGrouped')} ${times('billReduced')}`);
});
