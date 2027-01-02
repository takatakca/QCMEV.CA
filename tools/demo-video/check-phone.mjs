#!/usr/bin/env node
/**
 * Browser check of the signed-in pages on a small phone (360 × 740), against a running stack (SIMULATOR): the menu opens and
 * closes, by touch and by keyboard; every page fits the screen; a whole sale is made with one hand; the help bubble never
 * covers a button.
 *
 *   node tools/demo-video/check-phone.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
const SALE = /\/transactions\/[0-9a-f-]{36}$/;

await main(async (browser) => {
  const { boss, sell } = await restaurant('Téléphone');
  const sale = await sell('Assiette de fruits de mer pour deux personnes, avec accompagnements du jour', 123456);
  await sell('Café filtre', 275);
  const p = await signedIn(browser, boss, PHONE);
  await p.addInitScript(() => { window.print = () => {}; });

  // 1. The menu.
  await p.goto(`${web}/transactions`);
  const open = p.getByRole('button', { name: 'Ouvrir le menu' });
  const menu = p.locator('#menu');
  check('the menu leaves the whole width to the page until it is opened', await visible(open) && !(await menu.isVisible()) && (await p.locator('main').boundingBox()).width === 360);
  check('the language choice stays on the screen', await p.getByTestId('mobile-header').getByTestId('language-switcher').isVisible());
  await open.tap();
  check('the menu opens over the page, the focus on its first link', await visible(menu.getByRole('link', { name: /Nouvelle vente/ })) && await becomes(() => p.evaluate(() => document.activeElement?.getAttribute('href')), '/'));
  await shot(p, '1-menu');
  await p.keyboard.press('Escape');
  check('Escape closes it, and the focus is back on the button', !(await menu.isVisible()) && await becomes(() => p.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Ouvrir le menu'));
  await open.tap();
  await p.getByTestId('menu-backdrop').tap({ position: { x: 330, y: 400 } });
  check('touching the page closes it', !(await menu.isVisible()));
  await open.tap();
  await menu.getByRole('link', { name: /Équipe/ }).tap();
  await p.waitForURL(`${web}/team`);
  check('a choice opens its page and closes the menu', await visible(p.getByRole('heading', { name: 'Équipe', exact: true })) && !(await menu.isVisible()));
  await p.getByTestId('mobile-header').getByRole('button', { name: 'es', exact: true }).tap();
  await p.getByRole('button', { name: 'Abrir el menú' }).tap();
  check('the menu follows the language', await visible(menu.getByRole('link', { name: /Transacciones/ })));
  await menu.getByRole('button', { name: 'Cerrar el menú' }).tap();
  await p.getByTestId('mobile-header').getByRole('button', { name: 'fr', exact: true }).tap();

  // 2. Every page fits, and the help bubble covers nothing at the end of the page.
  for (const page of ['/transactions', '/transactions/new', `/transactions/${sale.id}`, '/menu', '/closings', '/devices', '/reports/user-report', '/team', '/activity', '/settings', '/account']) {
    await p.goto(web + page);
    await p.waitForLoadState('networkidle');
    const seen = await p.evaluate(() => {
      const box = document.querySelector('main > [data-page]');
      const wide = [...box.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => `${e.tagName.toLowerCase()} ${e.textContent.trim().slice(0, 30)}`);
      box.scrollTop = box.scrollHeight;
      const bubble = document.querySelector('[data-testid="help-bubble"] button').getBoundingClientRect();
      const covered = [...box.querySelectorAll('button, a, input, select')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.left < bubble.right && r.right > bubble.left && r.top < bubble.bottom && r.bottom > bubble.top; }).map((e) => e.textContent.trim().slice(0, 30) || e.tagName);
      return { wide: wide.slice(0, 3), sideways: box.scrollWidth - box.clientWidth, covered };
    });
    check(`${page.replace(sale.id, ':id')} fits the screen`, !seen.wide.length && seen.sideways <= 1, seen.wide.join(' | '));
    check(`${page.replace(sale.id, ':id')}: nothing under the help bubble at the end`, !seen.covered.length, seen.covered.join(' | '));
  }
  await p.goto(`${web}/transactions/${sale.id}`);
  check('the whole invoice is readable without moving sideways', await p.getByTestId('receipt').evaluate((e) => [...e.querySelectorAll('pre')].every((pre) => pre.scrollWidth <= pre.clientWidth + 1 && pre.getBoundingClientRect().right <= innerWidth)));
  await shot(p, '2-sale');

  // 3. Finding a sale: the results first, the other filters on demand.
  await p.goto(`${web}/transactions`);
  const card = p.locator('main li.card').first();
  check('the sales start on the first screen', await visible(card) && (await card.boundingBox()).y < 740);
  await p.getByRole('button', { name: 'Autres filtres et totaux' }).tap();
  check('the other filters, the totals and the file are one touch away', await visible(p.getByLabel('Vendu par')) && await p.getByTestId('sales-totals').isVisible() && await p.getByRole('button', { name: 'Exporter (CSV)' }).isVisible());

  // 4. A sale with one hand.
  await p.goto(`${web}/transactions/new`);
  await p.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
  const line = (i, field) => p.locator(`#item-${i}-${field}`);
  check('every field is large enough for the phone not to zoom in', await p.evaluate(() => [...document.querySelectorAll('form input:not([type=checkbox]), form select')].every((e) => parseFloat(getComputedStyle(e).fontSize) >= 16)));
  check('every field has its name', await p.evaluate(() => [...document.querySelectorAll('form input, form select')].every((e) => e.labels?.length && e.labels[0].textContent.trim())));
  await line(0, 'description').fill('Poutine');
  await line(0, 'price').fill('12.99');
  await p.getByRole('button', { name: '+ Ajouter' }).tap();
  await line(1, 'description').fill('Erreur');
  await p.getByRole('button', { name: "Retirer l'article 2" }).tap();
  await p.getByRole('button', { name: '+ Ajouter' }).tap();
  await line(1, 'description').fill('Café');
  await line(1, 'price').fill('2.75');
  const bar = p.getByTestId('issue-bar');
  const bottom = async () => { const b = await bar.boundingBox(); return Math.round(b.y + b.height); };
  const atTop = await bottom();
  const bubble = await p.getByTestId('help-bubble').boundingBox();
  const issue = bar.getByRole('button', { name: 'Émettre et imprimer' });
  const button = await issue.boundingBox();
  await shot(p, '3-new');
  await p.evaluate(() => { const box = document.querySelector('main > [data-page]'); box.scrollTop = box.scrollHeight; });
  const atEnd = await bottom();
  check('the total and the button are at the bottom of the screen all along', atTop === 740 && atEnd === 740 && plain(await bar.locator('span').innerText()) === '18,10 $', `${atTop}, ${atEnd}, ${plain(await bar.locator('span').innerText())}`);
  check('the help bubble leaves the button alone', button.x + button.width <= bubble.x, `${Math.round(button.x + button.width)} / ${Math.round(bubble.x)}`);
  await issue.tap();
  await p.waitForURL(SALE, { timeout: 20_000 });
  check('the sale is issued', await visible(p.getByText('Acceptée', { exact: true })) && plain(await p.getByTestId('receipt').innerText()).includes('18,10 $'));

  // 5. A large screen keeps its menu at the left.
  const d = await signedIn(browser, boss);
  await d.goto(`${web}/transactions`);
  check('on a large screen the menu is always there, without the bar', await visible(d.locator('#menu').getByRole('link', { name: /Transactions/ })) && !(await d.getByTestId('mobile-header').isVisible()));
});
