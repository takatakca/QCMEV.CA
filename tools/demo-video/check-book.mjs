#!/usr/bin/env node
/**
 * Browser check of the sales book, against a running stack (SIMULATOR): what an accountant writes down. Every figure is worked out
 * again here, from the answers given when each sale was made; then the months, one register, the file, the paper, a phone, and who
 * may look.
 *
 *   node tools/demo-video/check-book.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import fs from 'node:fs';
import { api, becomes, check, main, plain, restaurant, run, shot, signedIn, visible, web } from './lib.mjs';

/** « 1 234,50 $ », « -3,00 » or « 1234,50 », in cents. */
const cents = (text) => Math.round(Number(/[-−]?[\d ]+(,\d+)?/.exec(plain(text))?.[0].replace(/ /g, '').replace('−', '-').replace(',', '.')) * 100);
const sum = (list, of) => list.reduce((s, x) => s + of(x), 0);
const cash = (c) => Math.sign(c) * Math.round(Math.abs(c) / 5) * 5; // to the nearest five cents

await main(async (browser) => {
  const { boss, cashier, device } = await restaurant('Le comptable');
  const call = (method, p, body, by = boss) => api(method, p, body, by.accessToken);
  const bar = await call('POST', '/devices', { serialNumber: `LIV-${run.toUpperCase()}`, name: 'Bar', fileNumber: 'ER0001', authorizationCode: 'ABCD-1234' });
  await call('POST', `/devices/${bar.id}/certificate`, {});
  const sell = (items, extra = {}) => call('POST', '/transactions', { deviceId: device.id, items: items.map((i) => ({ quantity: '1', tax: 'FP', ...i })), paymentMode: 'DEB', serviceType: 'CMP', ...extra }, cashier);
  const inCash = await sell([{ description: 'Poutine', unitPriceCents: 1299 }, { description: 'Pain', unitPriceCents: 400, tax: 'NON' }], { paymentMode: 'ARG', tipCents: 200 });
  const byCard = await sell([{ description: 'Souper', quantity: '2', unitPriceCents: 3000 }], { tipCents: 900 });
  const beer = await sell([{ description: 'Bière', quantity: '4', unitPriceCents: 750 }], { deviceId: bar.id, paymentMode: 'CRE' });
  const back = await call('POST', `/transactions/${byCard.id}/credit-note`, { items: [{ id: byCard.items[0].id, quantity: '1' }] });
  // A wrong price, corrected: the tip went back with the wrong invoice and came again with the right one.
  const wrong = await sell([{ description: 'Burger', unitPriceCents: 1500 }], { tipCents: 300 });
  const right = await call('POST', `/transactions/${wrong.id}/correct`, { items: [{ description: 'Burger', quantity: '1', unitPriceCents: 1700, tax: 'FP' }], paymentMode: 'CRE', tipCents: 300, serviceType: 'CMP' });
  await sell([{ description: 'Noce', unitPriceCents: 99900 }], { documentKind: 'ESTIMATE', paymentMode: 'AUC' });
  const shift = await call('GET', `/closings/current?deviceId=${device.id}`);
  await call('POST', '/closings', { deviceId: device.id, from: shift.from, upTo: shift.upTo, floatCents: 10000, countedCents: 12000, paidOutCents: 0, leftCents: 10000 });
  const all = [inCash, byCard, beer, back];
  const net = sum(all, (s) => s.subtotalCents) + 1700; // the wrong burger and its credit note leave nothing
  const [tps, tvq] = [sum(all, (s) => s.tpsCents), sum(all, (s) => s.tvqCents)].map((c, i) => c + [right.tpsCents, right.tvqCents][i]);
  const tips = 200 + 900 + 300;
  const drawer = cash(inCash.totalCents + 200);

  // 1. Next to the other reports.
  const p = await signedIn(browser, boss);
  await p.goto(`${web}/reports/sales`, { waitUntil: 'networkidle' });
  await p.getByRole('link', { name: 'Livre des ventes' }).click();
  await p.waitForURL((u) => u.pathname === '/reports/book');
  const book = p.getByTestId('sales-book');
  await book.waitFor();
  const line = async (n) => cents(await p.getByTestId(`line-${n}`).locator('p').nth(1).innerText());
  check('« Livre des ventes » opens this month', await p.getByLabel('Période').inputValue() === 'month' && await becomes(() => p.getByRole('link', { name: 'Livre des ventes' }).getAttribute('aria-current'), 'page'));
  check('the three amounts of the return', JSON.stringify([await line(101), await line(103), await line(203)]) === JSON.stringify([net, tps, tvq]), `${await line(101)} ${await line(103)} ${await line(203)}, ${net} ${tps} ${tvq}`);
  check('each with its line', JSON.stringify(await Promise.all([101, 103, 203].map((n) => p.getByTestId(`line-${n}`).locator('p').nth(2).innerText()))) === JSON.stringify(['Ligne 101', 'Ligne 103', 'Ligne 203']));

  // 2. A line for the day, in two tables that end with the same amount.
  const table = async (title, part = 'tbody', on = p) => {
    const t = on.getByRole('region', { name: title, exact: true }).locator('table');
    const titles = (await t.locator('thead th').allInnerTexts()).map(plain);
    return (await t.locator(`${part} tr`).evaluateAll((list) => list.map((r) => [...r.children].map((c) => c.innerText)))).map((r) => Object.fromEntries(r.map((c, i) => [titles[i], i && c ? cents(c) : plain(c)])));
  };
  const [sold, received] = [(await table('Ventes et taxes'))[0], (await table('Ce qui est entré'))[0]];
  check('what was sold: credit notes, taxes, tips once, the cents of the cash', sold.Ventes === net - back.subtotalCents + 1500 && sold['Notes de crédit'] === back.subtotalCents - 1500 && sold.TPS === tps && sold.TVQ === tvq && sold.Pourboires === tips && sold.Arrondi === drawer - inCash.totalCents - 200, JSON.stringify(sold));
  check('what came in, by kind of payment', received['Argent comptant'] === drawer && received['Carte de débit'] === byCard.totalCents + 900 + back.totalCents && received['Carte de crédit'] === beer.totalCents + right.totalCents + 300, JSON.stringify(received));
  check('both end with the same amount', sold.Total === received.Total && sold.Total === net + tps + tvq + tips + sold.Arrondi, `${sold.Total}, ${received.Total}`);
  check('the deposit of the closing, and what was missing', received['Dépôt'] === 2000 && received['Écart de caisse'] === 12000 - 10000 - drawer, JSON.stringify(received));
  check('the totals under both', JSON.stringify([(await table('Ventes et taxes', 'tfoot'))[0].Total, (await table('Ce qui est entré', 'tfoot'))[0].Total]) === JSON.stringify([sold.Total, received.Total]));
  const taxes = Object.fromEntries((await book.locator('section').filter({ has: p.getByRole('heading', { name: 'Selon la taxe', exact: true }) }).locator('tr').evaluateAll((list) => list.slice(1).map((r) => [...r.children].map((c) => c.innerText)))).map(([a, b]) => [plain(a), cents(b)]));
  check('the sales by tax', taxes['Ventes sans taxe'] === 400 && taxes['Ventes avec TPS et TVQ'] === net - 400 && taxes.Total === net, JSON.stringify(taxes));
  await shot(p, '1-book');

  // 3. The other report says the same tips, and the list of the day is one click away.
  const report = await p.context().newPage();
  await report.goto(`${web}/reports/sales`);
  await report.getByTestId('sales-report').waitFor();
  check('the sales report: the tip of a corrected invoice, once', cents(await report.locator('.card').filter({ has: report.getByText('Pourboires', { exact: true }) }).first().locator('p').nth(1).innerText()) === tips);
  await report.close();
  await p.getByRole('region', { name: 'Ventes et taxes' }).getByRole('link').first().click();
  await p.waitForURL((u) => u.pathname === '/transactions' && u.searchParams.get('periode') === 'custom');
  check('the day opens its transactions', await visible(p.getByText(beer.noTrans, { exact: true }).first()) || await visible(p.getByText(`n° ${beer.noTrans}`).first()), p.url());
  await p.goBack();
  await book.waitFor();

  // 4. The file says what the page says.
  const file = async () => { const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Livre (CSV)' }).click()]); return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), 'utf8') }; };
  const written = await file();
  const [titles, ...lines] = written.text.replace('\uFEFF', '').trim().split('\r\n').map((l) => l.split(';'));
  const at = (row, title) => cents(row[titles.indexOf(title)]);
  check('the file: a line a day, and the total', /^livre-des-ventes-\d{4}-\d\d-\d\d-au-\d{4}-\d\d-\d\d\.csv$/.test(written.name) && lines.length === 2 && lines[1][0] === 'Total' && at(lines[0], 'Ventes nettes') === net && at(lines[0], 'TPS') === tps && at(lines[0], 'TVQ') === tvq && at(lines[1], 'Total encaissé') === received.Total && at(lines[0], 'Argent comptant') === drawer && at(lines[0], 'Dépôt') === 2000, `${written.name} ${JSON.stringify(lines)}`);

  // 5. A longer period: a line a month, and a month opens its days.
  await p.getByLabel('Période').selectOption('custom');
  const to = await p.getByLabel('Au (compris)').inputValue();
  await p.getByLabel('Du', { exact: true }).fill(new Date(Date.parse(to) - 200 * 86_400_000).toISOString().slice(0, 10));
  const month = p.getByRole('region', { name: 'Ventes et taxes' }).getByRole('button');
  await month.waitFor();
  const byMonth = (await table('Ventes et taxes'))[0];
  check('more than two months: a line a month', /^\p{L}+ \d{4}$/u.test(byMonth.Mois) && byMonth.Total === sold.Total, JSON.stringify(byMonth));
  await month.click();
  await p.getByRole('region', { name: 'Ventes et taxes' }).getByRole('link').waitFor();
  check('a month opens its days', await p.getByLabel('Du', { exact: true }).inputValue() === `${to.slice(0, 7)}-01` && await p.getByLabel('Au (compris)').inputValue() === to && (await table('Ventes et taxes'))[0].Total === sold.Total);
  for (const [period, first] of [['quarter', new RegExp(`^${to.slice(0, 4)}-(01|04|07|10)-01$`)], ['year', new RegExp(`^${to.slice(0, 4)}-01-01$`)]]) {
    await p.getByLabel('Période').selectOption(period);
    await becomes(() => p.getByTestId('report-dates').innerText().then((t) => t !== 'Lecture…'), true);
    const asked = await p.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.includes('/reports/book?')).at(-1));
    check(`« ${period} » from its first day, in the address`, first.test(new URL(asked).searchParams.get('from')) && new URL(p.url()).searchParams.get('periode') === period && await line(101) === net, asked);
  }
  await p.getByLabel('Période').selectOption('last-year');
  check('a period without a sale says so, and has no file', await visible(p.getByText('Aucune vente pendant cette période.')) && !(await p.getByRole('button', { name: 'Livre (CSV)' }).count()));

  // 6. One register.
  await p.getByLabel('Période').selectOption('month');
  await p.getByLabel('Caisse').selectOption({ label: 'Bar' });
  check('one register: its sales alone, no deposit', await becomes(() => line(101), 3000) && !('Dépôt' in (await table('Ce qui est entré'))[0]) && plain(await p.getByTestId('report-dates').innerText()).includes(', Bar'), plain(await p.getByTestId('report-dates').innerText()));
  await p.getByLabel('Caisse').selectOption('');
  await becomes(() => line(101), net);

  // 7. On paper: everything, within the width of a sheet.
  await p.setViewportSize({ width: 740, height: 980 });
  await p.emulateMedia({ media: 'print' });
  const cut = await p.evaluate(() => [...document.querySelectorAll('[role="region"] table, [role="region"]')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1).length);
  check('on paper: the name, the dates, nothing cut', plain(await p.getByTestId('paper-title').innerText()).endsWith(': livre des ventes') && cut === 0 && !(await p.getByLabel('Période').isVisible()) && !(await p.getByRole('button', { name: 'Livre (CSV)' }).isVisible()), `${cut} cut, ${plain(await p.getByTestId('paper-title').innerText())}`);
  const sheets = ((await p.pdf({ format: 'Letter', margin: { top: '1cm', bottom: '1cm', left: '1cm', right: '1cm' } })).toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  check('one sheet for one day', sheets === 1, `${sheets}`);
  await shot(p, '2-paper');
  await p.emulateMedia({ media: 'screen' });

  // 8. On a phone, and who may look.
  const m = await signedIn(browser, boss, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await m.goto(`${web}/reports/book`);
  await m.getByTestId('sales-book').waitFor();
  const wide = await m.evaluate(() => { const box = document.querySelector('#page'); return box.scrollWidth - box.clientWidth; });
  const region = m.getByRole('region', { name: 'Ventes et taxes' });
  const stays = await region.evaluate((r) => { const day = r.querySelector('tbody th'); const before = day.getBoundingClientRect().left; r.scrollLeft = 999; return [r.scrollLeft > 0, Math.abs(day.getBoundingClientRect().left - before) < 1]; });
  check('on a phone: the table scrolls, not the page, and the day stays', wide <= 0 && stays[0] && stays[1], `${wide} px, ${stays}`);
  await shot(m, '3-phone');
  const c = await signedIn(browser, cashier);
  await c.goto(`${web}/reports/book`);
  check('a cashier cannot read it', await visible(c.getByText('Seuls les gérants voient ce rapport.')) && !(await c.getByTestId('sales-book').count()));
});
