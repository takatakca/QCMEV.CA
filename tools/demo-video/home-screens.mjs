#!/usr/bin/env node
/**
 * Makes the pictures of the public site again, from the real screens of a running stack (SIMULATOR) and a fictitious restaurant:
 * the screens of the home page, the icons from icon.svg, and the picture of a shared link. To run when one of these screens changes.
 *
 *   NODE_PATH=<playwright>/node_modules node tools/demo-video/home-screens.mjs <demo.json with {"web": "..."}>
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { api, main, out, restaurant, signedIn, web } from './lib.mjs';

const site = fileURLToPath(new URL('../../frontend/', import.meta.url));
const sharp = createRequire(`${site}package.json`)('sharp'); // comes with Next.js
const pub = path.join(site, 'public');
const MENU = [['Poutine régulière', 1095], ['Poutine italienne', 1295], ['Poutine au poulet', 1350], ['Hot-dog vapeur', 375], ['Cheeseburger', 925], ['Frites', 550], ["Rondelles d'oignon", 625], ['Café', 275], ['Boisson gazeuse', 295], ["Bière d'épinette", 350], ['Tarte au sucre', 595], ['Pouding chômeur', 650]];
const LIST = "Poutines\nPoutine régulière\t10,95 $\nPoutine italienne\t12,95 $\nPoutine au poulet\t13,50 $\nBoissons\nCafé\t2,75 $\nBoisson gazeuse\t2,95 $\nBière d'épinette\t3,50 $";

/** About as wide as on the home page, so that its text stays readable there. */
const WIDTH = 560;
/** Two pixels for one, on white: the corners of a card are not transparent. */
async function picture(name, png) {
  const info = await sharp(png).flatten({ background: '#fff' }).webp({ quality: 82 }).toFile(path.join(pub, 'accueil', `${name}.webp`));
  console.log(`${name}: [${info.width / 2}, ${info.height / 2}], ${Math.round(info.size / 1024)} KB`);
}

await main(async (browser) => {
  const { boss, cashier, device } = await restaurant('Accueil', { name: 'Casse-croûte Exemple' });
  const sell = (items, extra) => api('POST', '/transactions', { deviceId: device.id, items: items.map(([description, unitPriceCents, quantity = '1']) => ({ description, quantity, unitPriceCents, tax: 'FP' })), paymentMode: 'ARG', serviceType: 'CMP', ...extra }, cashier.accessToken);
  const open = async (who, where, width, more = {}) => {
    const page = await signedIn(browser, who, { viewport: { width, height: 1600 }, deviceScaleFactor: 2, ...more });
    await page.goto(`${web}${where}`);
    await page.addStyleTag({ content: '[data-testid="help-bubble"] { display: none; }' });
    return page;
  };
  /** From the top of one element to the bottom of another (or of itself), without the black ring of the field that was filled last. */
  const part = async (page, first, last = first, margin = 0) => {
    await page.evaluate(() => document.activeElement?.blur());
    await first.evaluate((e) => e.scrollIntoView({ block: 'center' })); // not under the bar at the bottom of a sale
    await page.mouse.move(0, 0);
    const [a, b] = [await first.boundingBox(), await last.boundingBox()];
    return page.screenshot({ clip: { x: a.x - margin, y: a.y - margin, width: a.width + 2 * margin, height: b.y + b.height - a.y + 2 * margin } });
  };

  const menu = await open(boss, '/menu', WIDTH);
  await menu.getByRole('button', { name: 'Coller une liste' }).first().click();
  await menu.locator('textarea').fill(LIST);
  await menu.getByTestId('menu-preview').waitFor();
  await picture('menu', await part(menu, menu.getByTestId('menu-paste').locator('xpath=..')));
  await api('POST', '/menu', { items: MENU.map(([name, unitPriceCents]) => ({ name, unitPriceCents, tax: 'FP' })) }, boss.accessToken);

  const counter = await open(cashier, '/transactions/new', WIDTH);
  for (const name of ['Poutine régulière', 'Poutine régulière', 'Hot-dog vapeur', 'Café']) // the sale of the sample invoice
    await counter.getByTestId('menu-item').filter({ hasText: name }).click();
  await counter.getByLabel('Argent reçu (facultatif)').fill('40');
  await picture('comptant', await part(counter, counter.getByTestId('cash')));

  const bill = await sell([['Cheeseburger', 925, '2'], ['Frites', 550], ["Bière d'épinette", 350, '2']], { documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '4' });
  const table = await open(cashier, `/transactions/${bill.id}/revise?ajout=ligne`, 390, { viewport: { width: 390, height: 576 }, isMobile: true, hasTouch: true });
  await table.getByTestId('menu-item').first().waitFor();
  await table.locator('[data-page]').evaluate((e) => e.scrollTo(0, 175)); // the table and the items on its bill, together
  await picture('table', await table.screenshot());

  const sale = await sell([['Cheeseburger', 925, '2'], ['Frites', 550], ['Café', 275]], { paymentMode: 'CRE' });
  const refund = await open(boss, `/transactions/${sale.id}`, WIDTH);
  await refund.getByRole('button', { name: 'Note de crédit' }).click();
  const form = refund.getByTestId('refund');
  for (const name of ['Frites', 'Café']) await form.getByRole('checkbox', { name: new RegExp(name) }).uncheck();
  await form.getByRole('spinbutton').fill('1');
  await picture('remboursement', await part(refund, form.getByRole('heading'), form.getByRole('group', { name: 'Articles à rembourser' }), 16));

  const closing = await open(cashier, '/closings', 680);
  await closing.getByLabel('Fonds de caisse au début').fill('200');
  await closing.getByText('Compter les billets et les pièces').click();
  for (const [face, many] of [[10000, 1], [5000, 2], [2000, 9], [1000, 4], [500, 5], [200, 11], [100, 8], [25, 12], [10, 9], [5, 6]]) await closing.locator(`#face-${face}`).fill(String(many));
  await picture('fermeture', await part(closing, closing.getByTestId('drawer'), closing.locator('details'), 16));

  // The picture of a shared link: the top of the home page, as it is.
  const visitor = await (await browser.newContext({ locale: 'fr-CA', viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' })).newPage();
  await visitor.goto(web);
  await visitor.evaluate(() => document.fonts.ready);
  await visitor.addStyleTag({ content: '[data-testid="help-bubble"] { display: none; }' });
  await sharp(await visitor.screenshot()).png({ palette: true, quality: 90 }).toFile(path.join(pub, 'partage.png'));

  const svg = fs.readFileSync(path.join(pub, 'icon.svg'), 'utf8');
  const icon = (size, source = svg) => sharp(Buffer.from(source), { density: 72 * size / 64 }).resize(size, size).png({ palette: true });
  // Cut to a circle or to any other shape by the system: no corners, and the receipt inside the safe area. No corners on an iPhone either.
  const square = svg.replace(' rx="14"', '');
  const safe = square.replace(/(<rect[^>]*\/>)(.*)(<\/svg>)/, '$1<g transform="translate(8 8) scale(.75)">$2</g>$3');
  for (const [name, size, source] of [['icon-192', 192], ['icon-512', 512], ['icon-maskable-512', 512, safe], ['apple-touch-icon', 180, square]]) await icon(size, source).toFile(path.join(pub, `${name}.png`));
  const small = [16, 32, 48].map((size) => [size, path.join(out, `icon-${size}.png`)]);
  for (const [size, file] of small) await icon(size).toFile(file);
  execFileSync('convert', [...small.map(([, file]) => file), path.join(pub, 'favicon.ico')]);
});
