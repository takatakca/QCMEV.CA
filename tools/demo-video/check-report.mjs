#!/usr/bin/env node
/**
 * Browser check of what the restaurant sold, against a running stack (SIMULATOR). The figures of the page are worked out again here,
 * from the answers given when each sale was made; then the periods, one register, the file, the printed page, a slow answer and a
 * cut connection, a phone, and who may look.
 *
 *   node tools/demo-video/check-report.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import fs from 'node:fs';
import { api, becomes, check, main, plain, restaurant, run, shot, signedIn, visible, web } from './lib.mjs';

const PAGE = `${web}/reports/sales`;
/** The first amount of a text, « 1 234,50 $ », in cents. */
const cents = (text) => Math.round(Number(/-?[\d ]+(,\d+)?/.exec(plain(text))?.[0].replace(/ /g, '').replace(',', '.')) * 100);
const sum = (list, of) => list.reduce((s, x) => s + of(x), 0);

await main(async (browser) => {
  // A day: thirteen different dishes at the cash register, beer at the bar, a dish given back, a discount.
  const { boss, cashier, device } = await restaurant('Une journée');
  const call = (method, p, body, by = boss) => api(method, p, body, by.accessToken);
  const bar = await call('POST', '/devices', { serialNumber: `BAR-${run.toUpperCase()}`, name: 'Bar', fileNumber: 'ER0001', authorizationCode: 'ABCD-1234' });
  await call('POST', `/devices/${bar.id}/certificate`, {});
  const sell = (items, extra = {}, by = cashier) => call('POST', '/transactions', { deviceId: device.id, items: items.map((i) => ({ quantity: '1', tax: 'FP', ...i })), paymentMode: 'ARG', serviceType: 'CMP', ...extra }, by);
  const sales = [
    await sell(Array.from({ length: 12 }, (_, i) => ({ description: `Plat ${i + 1}`, unitPriceCents: 1000 + i * 100 })), { paymentMode: 'DEB', tipCents: 2500 }),
    await sell([{ description: 'Poutine', quantity: '3', unitPriceCents: 1299 }], { tipCents: 200 }),
    await sell([{ description: 'poutine', unitPriceCents: 1299 }], { discount: { percent: '10' } }, boss),
    await sell([{ description: 'Bière', quantity: '4', unitPriceCents: 750 }], { deviceId: bar.id, paymentMode: 'CRE' }, boss),
  ];
  const back = await call('POST', `/transactions/${sales[1].id}/credit-note`, { items: [{ id: sales[1].items[0].id, quantity: '1' }] });
  await sell([{ description: 'Pas encore payé', unitPriceCents: 99900 }], { documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '4' });
  const sold = sum(sales, (s) => s.subtotalCents);
  const net = sold + back.subtotalCents; // a credit note is negative
  const tips = sum(sales, (s) => s.tipCents ?? 0);

  // 1. From the menu, today.
  const p = await signedIn(browser, boss);
  await p.goto(web, { waitUntil: 'networkidle' });
  await p.getByRole('link', { name: 'Rapports' }).click();
  await p.waitForURL((u) => u.pathname === '/reports/sales');
  const report = p.getByTestId('sales-report');
  await report.waitFor();
  const tile = (label) => report.locator('.card').filter({ has: p.getByText(label, { exact: true }) }).first();
  const big = async (label) => plain(await tile(label).locator('p').nth(1).innerText());
  check('« Rapports » opens what was sold today', await p.getByLabel('Période').inputValue() === 'today' && await p.getByRole('link', { name: 'Ventes du restaurant' }).getAttribute('aria-current') === 'page');
  check('the sales before taxes, what was given back taken off', cents(await big('Ventes avant taxes')) === net, `${await big('Ventes avant taxes')}, ${net}`);
  check('the receipts, the tips, what was given back', await big('Factures') === '4' && cents(await big('Pourboires')) === tips && cents(await big('Remboursé')) === -back.subtotalCents, [await big('Factures'), await big('Pourboires'), await big('Remboursé')].join(' · '));
  check('the average of a receipt', cents(await tile('Factures').locator('p').nth(2).innerText()) === Math.round(sold / 4), plain(await tile('Factures').innerText()).replace(/\n/g, ' '));
  check('nothing to compare with: it says so', plain(await tile('Ventes avant taxes').innerText()).includes('Aucune vente'), plain(await tile('Ventes avant taxes').innerText()).replace(/\n/g, ' '));

  // 2. The items: a table that adds up, folded or not.
  const items = p.getByTestId('sold-items');
  const rows = async (part = 'tbody') => (await items.locator(`${part} tr`).evaluateAll((list) => list.filter((r) => r.offsetParent).map((r) => [...r.children].map((c) => c.innerText))));
  const folded = await rows();
  check('ten items, and the others in one line', folded.length === 11 && plain(folded[10][0]) === '4 autres articles', JSON.stringify(folded[10]));
  const foot = await rows('tfoot');
  const adds = (list) => sum(list, (r) => cents(r[2])) + cents(foot[0][2]) === cents(foot[1][2]) && cents(foot[1][2]) === net;
  check('the items and the discounts add up to the sales', plain(foot[0][0]) === 'Rabais' && cents(foot[0][2]) < 0 && adds(folded), JSON.stringify(foot.map((r) => r.map(plain))));
  await shot(p, '1-today');
  await p.getByRole('button', { name: 'Voir les 14 articles' }).click();
  const every = await rows();
  check('all of them, when asked', every.length === 14 && adds(every));
  const line = (list, name) => { const r = list.find((x) => plain(x[0]) === name); return r && [plain(r[1]), cents(r[2])]; };
  check('« poutine » and « Poutine » are one item, without the one given back', JSON.stringify(line(every, 'Poutine')) === JSON.stringify(['3', 3 * 1299]), JSON.stringify(line(every, 'Poutine')));
  check('an addition that is not paid is not there', !line(every, 'Pas encore payé'));
  check('the best one first, by amount', plain(every[0][0]) === 'Poutine');
  await p.getByRole('button', { name: 'Par quantité' }).click();
  check('then by quantity', plain((await rows())[0][0]) === 'Bière' && await p.getByRole('button', { name: 'Par quantité' }).getAttribute('aria-pressed') === 'true', plain((await rows())[0][0]));

  // 3. The other tables.
  const table = (title) => report.locator('section').filter({ has: p.getByRole('heading', { name: title, exact: true }) }).locator('table');
  const read = async (title) => Object.fromEntries((await table(title).locator('tr').evaluateAll((list) => list.slice(1).map((r) => [...r.children].map((c) => c.innerText)))).map((r) => [plain(r[0]), r.slice(1).map(plain)]));
  const [account, payments, people, services, registers] = [await read('Le compte'), await read('Par mode de paiement'), await read('Par personne'), await p.getByRole('heading', { name: 'Par service' }).count(), await read('Par caisse')];
  const total = sum([...sales, back], (s) => s.totalCents);
  check('the account: receipts, credit note, taxes, total', cents(account['4 factures'][0]) === sold && cents(account['1 note de crédit'][0]) === back.subtotalCents && cents(account.TPS[0]) === sum([...sales, back], (s) => s.tpsCents) && cents(account.TVQ[0]) === sum([...sales, back], (s) => s.tvqCents) && cents(account['Total avec taxes'][0]) === total, JSON.stringify(account));
  check('by kind of payment', cents(payments['Carte de crédit'][1]) === sales[3].totalCents && cents(payments.Total[1]) === total && cents(payments.Total[2]) === tips, JSON.stringify(payments));
  check('by person: what the manager gave back comes off the cashier who sold it', people['Hélène Roy'][0] === '2' && cents(people['Hélène Roy'][4]) === back.subtotalCents && cents(people['Patronne Essai'][4]) === 0, JSON.stringify(people));
  check('by register; not by service, there was only one', cents(registers.Bar[1]) === 3000 && services === 0, JSON.stringify(registers));

  // 4. The chart, with the pointer, with the keyboard, in figures.
  const chart = p.getByTestId('columns');
  const column = chart.getByTestId('column').last();
  await column.hover();
  check('the pointer shows the hour, the sales, the receipts', /de \d+ h à \d+ h/i.test(plain(await p.getByTestId('column-detail').innerText())) && plain(await p.getByTestId('column-detail').innerText()).includes('facture'), plain(await p.getByTestId('column-detail').innerText()).replace(/\n/g, ' '));
  await p.mouse.move(0, 0);
  await chart.focus();
  await p.keyboard.press('ArrowRight');
  check('the keyboard too, and it is said', /^de \d+ h à \d+ h : .*\$, \d+ factures?$/.test(plain(await chart.getByRole('status').innerText())), plain(await chart.getByRole('status').innerText()));
  await p.getByText('Voir les chiffres').click();
  const hours = await report.locator('details tbody tr').evaluateAll((list) => list.map((r) => [...r.children].map((c) => c.innerText)));
  check('the same figures in a table, given back or not: when the restaurant is busy', sum(hours, (r) => cents(r[2])) === sold && sum(hours, (r) => Number(r[1])) === 4, JSON.stringify(hours));

  // 5. The periods: in the address, one at a time.
  await p.getByLabel('Période').selectOption('week');
  await p.getByText('Par jour', { exact: true }).waitFor();
  check('seven days, a column each', await p.getByTestId('columns').first().getByTestId('column').count() === 7 && new URL(p.url()).searchParams.get('periode') === 'week');
  await p.reload();
  await report.waitFor();
  check('the page read again keeps the period', await p.getByLabel('Période').inputValue() === 'week' && cents(await big('Ventes avant taxes')) === net);
  await p.getByLabel('Période').selectOption('yesterday');
  check('a day without a sale says so', await visible(p.getByText('Aucune vente pendant cette période.')) && !(await p.getByRole('button', { name: 'Imprimer' }).count()));
  await p.getByLabel('Période').selectOption('custom');
  const [from, to] = [p.getByLabel('Du', { exact: true }), p.getByLabel('Au (compris)')];
  const day = await to.inputValue(); // yesterday
  await from.fill('2025-01-01');
  check('more than a year: not asked, and said', await visible(p.getByText("Choisissez une période d'un an au plus.")) && !(await report.count()));
  await from.fill(day);
  const tomorrow = new Date(Date.parse(day) + 2 * 86_400_000).toISOString().slice(0, 10);
  await to.fill(tomorrow);
  await p.getByText('Par jour', { exact: true }).waitFor();
  check('dates that are chosen', cents(await big('Ventes avant taxes')) === net && await p.getByTestId('columns').first().getByTestId('column').count() === 3, plain(await p.getByTestId('report-dates').innerText()));
  await p.goBack();
  check('« back » leaves the report at once, whatever was chosen in it', new URL(p.url()).pathname === '/', p.url());

  // 6. One register.
  await p.goto(PAGE);
  await p.getByLabel('Caisse').selectOption({ label: 'Bar' });
  check('one register: its sales, and the page says which one', await becomes(() => big('Ventes avant taxes').then(cents), 3000) && plain(await p.getByTestId('report-dates').innerText()).includes(', Bar, jusqu'), plain(await p.getByTestId('report-dates').innerText()));
  const file = async () => { const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Articles (CSV)' }).click()]); return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), 'utf8') }; };
  const one = await file();
  check('its file holds its items alone', one.text === '\uFEFFArticle;Quantité;Ventes avant taxes\r\nBière;4;30,00\r\nTotal;;30,00\r\n', JSON.stringify(one.text));
  await p.getByLabel('Caisse').selectOption('');
  await becomes(() => big('Ventes avant taxes').then(cents), net);
  const whole = await file();
  const written = whole.text.replace('\uFEFF', '').trim().split('\r\n').map((l) => l.split(';'));
  check('the file of everything: the items, the discounts, the same total', /^articles-\d{4}-\d\d-\d\d-au-\d{4}-\d\d-\d\d\.csv$/.test(whole.name) && written.length === 17 && written[15][0] === 'Rabais' && Math.round(Number(written[16][2].replace(',', '.')) * 100) === net, `${whole.name}, ${written.length} lines, ${written.at(-1)}`);

  // 7. On paper.
  await p.emulateMedia({ media: 'print' });
  check('on paper: every item, without the menu nor the buttons', (await rows()).length === 14 && !(await p.getByLabel('Période').isVisible()) && !(await p.getByRole('link', { name: 'Tableau de bord' }).isVisible()) && !(await p.getByRole('button', { name: 'Par quantité' }).isVisible()) && plain(await p.getByTestId('paper-title').innerText()).startsWith('Restaurant Une journée') && / h \d\d$/.test(plain(await p.getByTestId('report-dates').innerText())), plain(await p.getByTestId('report-dates').innerText()));
  const paper = await p.pdf({ format: 'Letter', margin: { top: '1cm', bottom: '1cm', left: '1cm', right: '1cm' } });
  const sheets = (paper.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  check('on two sheets at most', sheets >= 1 && sheets <= 2, `${sheets}`);
  await shot(p, '2-paper');
  await p.emulateMedia({ media: 'screen' });

  // 8. A slow answer never comes over a newer one; a cut connection is said, and read again.
  let slow = true;
  await p.route('**/api/reports/sales?**', async (route) => { if (slow) { slow = false; await new Promise((r) => setTimeout(r, 2500)); } await route.continue().catch(() => undefined); });
  await p.getByLabel('Période').selectOption('month');
  await p.getByLabel('Période').selectOption('yesterday');
  await p.getByText('Aucune vente pendant cette période.').waitFor();
  await p.waitForTimeout(3500);
  check('the answer of a period that is no longer asked stays out', await p.getByText('Aucune vente pendant cette période.').isVisible());
  await p.unroute('**/api/reports/sales?**');
  await p.route('**/api/reports/sales?**', (route) => route.abort());
  await p.getByLabel('Période').selectOption('today');
  check('a cut connection: no figure of another period under these dates', await visible(p.getByText("Le rapport n'a pas pu être lu. Vérifiez la connexion.")) && !(await report.count()));
  await p.unroute('**/api/reports/sales?**');
  await p.getByRole('button', { name: 'Réessayer' }).click();
  check('« Réessayer » reads it', await becomes(() => big('Ventes avant taxes').then(cents), net));
  await sell([{ description: 'Café', unitPriceCents: 300 }]);
  await p.getByRole('button', { name: 'Actualiser' }).click();
  check('a sale made meanwhile is there once refreshed', await becomes(() => big('Ventes avant taxes').then(cents), net + 300));

  // 9. The other report, and who may look.
  await p.getByRole('link', { name: "Rapport de l'utilisateur" }).click();
  await p.waitForURL((u) => u.pathname === '/reports/user-report');
  check('the report that Revenu Québec asks for is next to it', await becomes(() => p.getByRole('link', { name: "Rapport de l'utilisateur" }).getAttribute('aria-current'), 'page') && await p.getByRole('heading', { name: 'Rapports', exact: true }).isVisible());
  const c = await signedIn(browser, cashier);
  await c.goto(web, { waitUntil: 'networkidle' });
  const offered = await c.getByRole('link', { name: 'Rapports' }).count();
  await c.goto(PAGE);
  check('a cashier is not offered it, and cannot read it', offered === 0 && await visible(c.getByText('Seuls les gérants voient ce rapport.')) && !(await c.getByTestId('sales-report').count()));

  // 10. On a phone.
  const m = await signedIn(browser, boss, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await m.goto(`${PAGE}?periode=week`);
  await m.getByTestId('sales-report').waitFor();
  const wide = await m.evaluate(() => { const box = document.querySelector('#page'); return box.scrollWidth - box.clientWidth; });
  const over = await m.getByTestId('sales-report').evaluate((r) => [...r.querySelectorAll('section')].some((s) => [...s.querySelectorAll('[aria-hidden="true"].flex.h-8 > span > span')].some((e, i, all) => i && e.getBoundingClientRect().left < all[i - 1].getBoundingClientRect().right - 0.5)));
  check('on a phone: no scrolling sideways, no word over another under the columns', wide <= 0 && !over, `${wide} px, ${over}`);
  await m.getByTestId('columns').first().getByTestId('column').last().tap();
  check('a finger shows the day', await visible(m.getByTestId('column-detail')) && plain(await m.getByTestId('column-detail').innerText()).includes('5 factures'), plain(await m.getByTestId('column-detail').innerText()).replace(/\n/g, ' '));
  await shot(m, '3-phone');
});
