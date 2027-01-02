#!/usr/bin/env node
/**
 * Browser check of what comes out of the printer, against a running stack (SIMULATOR): only the document, whole, at the
 * width of the paper (80 mm, 58 mm, a sheet); the original once, then declared copies; nothing for an electronic invoice.
 * The print window itself is replaced: each call is noted with what was ready to be printed at that moment.
 *
 *   node tools/demo-video/check-print.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const MM = 96 / 25.4; // CSS pixels in a millimetre
const SALE = /\/transactions\/[0-9a-f-]{36}$/;

await main(async (browser) => {
  const { boss, cashier, sell } = await restaurant('Impression');

  /** A page whose print window is a note: { path, text } of the sheet that was ready, or null when none was. */
  const withPrinter = async (session) => {
    const page = await signedIn(browser, session);
    await page.addInitScript(() => {
      window.papers = [];
      window.print = () => { const sheet = document.querySelector('.receipt-sheet[data-printing]'); window.papers.push(sheet ? { path: location.pathname, text: sheet.textContent } : null); };
    });
    return page;
  };
  /** How many times each document went to the printer since the page was loaded (the site changes pages without reloading). */
  const papers = (page) => page.evaluate(() => window.papers);
  const closePrintWindow = (page) => page.evaluate(() => window.dispatchEvent(new Event('afterprint')));

  // 1. A cashier sells on paper: one gesture.
  const c = await withPrinter(cashier);
  await c.goto(`${web}/transactions/new`);
  await c.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
  const line = (i, field) => c.locator(`#item-${i}-${field}`);
  await line(0, 'description').fill('Poutine aux trois fromages');
  await line(0, 'price').fill('12.99');
  await c.getByRole('button', { name: '+ Ajouter' }).click();
  await line(1, 'description').fill('Pizza toute garnie 12 pouces avec supplément de fromage');
  await line(1, 'price').fill('24.50');
  await c.getByRole('button', { name: 'Émettre et imprimer' }).click();
  await c.waitForURL(SALE, { timeout: 20_000 });
  const sale = new URL(c.url()).pathname;
  check('the invoice is issued and goes to the printer by itself, once', await becomes(async () => (await papers(c)).map((p) => p?.path), [sale]));
  const [paper] = await papers(c);
  check('with its items, its mention and its closing line', ['Poutine aux trois fromages', '24,50 $ FP', 'PAIEMENT REÇU', 'TVQ 9,975 %'].every((t) => paper.text.replace(/\u00a0/g, ' ').includes(t)));

  // 2. The browser's own print command makes no undeclared copy.
  await closePrintWindow(c);
  await c.emulateMedia({ media: 'print' });
  check('the browser’s own print command prints a notice, not the invoice', await c.getByText('Pour imprimer ce document, utilisez le bouton « Imprimer »').isVisible() && !(await c.locator('.receipt').isVisible()));
  await c.emulateMedia({ media: null });

  // 3. What the paper shows, for each width. 80 and 58 mm rolls print on 72 and 48 mm; some drivers announce only that.
  for (const [name, width, height, printable] of [['80 mm', 80, 297, 72], ['72 mm', 72, 297, 72], ['58 mm', 58, 297, 48], ['48 mm', 48, 297, 48], ['letter', 215.9, 279.4, 200]]) {
    const ready = () => c.evaluate(() => { document.querySelector('.receipt-sheet').dataset.printing = 'true'; }); // as printSheet does
    await ready();
    await c.emulateMedia({ media: 'print' });
    await c.setViewportSize({ width: Math.round(width * MM), height: Math.round(height * MM) });
    const seen = await c.evaluate(() => {
      const sheet = document.querySelector('.receipt');
      const box = (r) => ({ left: r.left, right: r.right, width: r.width, height: r.height });
      const outside = [];
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        // Next.js reads the page title aloud from a hidden element of one pixel.
        if (!n.textContent.trim() || sheet.contains(n) || n.parentElement.closest('script, style, noscript, [aria-live="assertive"]')) continue;
        const range = document.createRange(); range.selectNodeContents(n);
        if (range.getBoundingClientRect().width > 1) outside.push(n.textContent.trim());
      }
      const text = [...sheet.querySelectorAll('pre')].map((pre) => { const range = document.createRange(); range.selectNodeContents(pre); return box(range.getBoundingClientRect()); });
      return { outside, left: Math.min(...text.map((t) => t.left)), right: Math.max(...text.map((t) => t.right)), qr: box(sheet.querySelector('.receipt-qr').getBoundingClientRect()), loaded: sheet.querySelector('.receipt-qr').naturalWidth > 0, squares: Number(/viewBox="0 0 (\d+) /.exec(decodeURIComponent(sheet.querySelector('.receipt-qr').src))[1]) };
    });
    const margin = ((width - printable) / 2) * MM;
    check(`${name}: nothing but the document`, seen.outside.length === 0, seen.outside.slice(0, 3).join(' | '));
    check(`${name}: the 42 columns fit in what the printer can reach, and use it`, seen.left >= margin - 1 && seen.right <= Math.round(width * MM) - margin + 1 && (width > 100 || seen.right - seen.left >= printable * MM * 0.88), `${(seen.left / MM).toFixed(1)} to ${(seen.right / MM).toFixed(1)} mm`);
    check(`${name}: the QR code is there, each square as wide as four dots of the printer, or almost`, seen.loaded && seen.qr.width / MM / seen.squares > 0.45 && seen.qr.left >= margin - 1 && seen.qr.right <= Math.round(width * MM) - margin + 1, `${(seen.qr.width / MM).toFixed(1)} mm, ${seen.squares} squares`);
    await c.emulateMedia({ media: null });
    await ready();
    const pdf = (await c.pdf({ width: `${width}mm`, height: `${height}mm` })).toString('latin1');
    check(`${name}: one page, no blank one after it`, (pdf.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length === 1);
  }
  await c.setViewportSize({ width: 1280, height: 900 });

  // 4. Once. Then the printer problem, and the copies.
  await c.reload();
  const again = c.getByRole('button', { name: "Rien n'est sorti ? Réessayer" });
  check('after a reload: printed, with the time; no « Imprimer » any more, and nothing printed again', await visible(c.getByText(/^Document imprimé le /)) && (await c.getByRole('button', { name: 'Imprimer', exact: true }).count()) === 0 && (await papers(c)).length === 0);
  await shot(c, '1-printed');
  await again.click();
  check('nothing came out: the same document again', await becomes(async () => (await papers(c)).map((p) => p?.path), [sale]));
  await closePrintWindow(c);
  await c.getByRole('button', { name: 'Reproduction' }).click();
  await c.waitForURL((u) => SALE.test(u.pathname) && u.pathname !== sale, { timeout: 20_000 });
  check('a copy for the customer is a new document, marked « REPRODUCTION » between the amounts and « PAIEMENT REÇU », printed at once', await becomes(async () => (await papers(c)).map((p) => [p?.path === sale, /TOTAL[^\n]*\n\s*REPRODUCTION\s*\n\s*PAIEMENT REÇU/.test(p?.text)]), [[true, false], [false, true]]));
  await c.goto(web + sale);
  await c.getByRole('button', { name: 'Copie du commerçant' }).click();
  await c.waitForURL((u) => SALE.test(u.pathname) && u.pathname !== sale, { timeout: 20_000 });
  check('the merchant’s copy says so, and under its last line, that it is not for the customer', await becomes(async () => (await papers(c)).map((p) => /COPIE DU COMMERÇANT\*+\s*\n\s*PAIEMENT REÇU[\s\S]*={42}\s*NE PAS REMETTRE AU CLIENT/.test(p?.text)), [true]));

  // 5. Two screens, one original.
  const api1 = await sell('Café filtre', 275, cashier);
  const b = await withPrinter(boss);
  await c.goto(`${web}/transactions/${api1.id}`);
  await b.goto(`${web}/transactions/${api1.id}`);
  const printB = b.getByRole('button', { name: 'Imprimer', exact: true });
  await printB.waitFor();
  check('a sale that was not printed offers « Imprimer », and no copy before the original', (await b.getByRole('button', { name: 'Reproduction' }).count()) === 0);
  await c.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await c.getByText(/^Document imprimé le /).waitFor();
  await printB.click();
  check('the second screen is told that it is done, and prints nothing', await visible(b.getByText('Ce document est déjà imprimé. Pour une autre copie, faites une reproduction.')) && await visible(b.getByText(/^Document imprimé le /)) && (await papers(b)).length === 0);
  await b.getByRole('button', { name: 'Note de crédit' }).click();
  await b.getByTestId('refund').getByRole('button', { name: /^Rembourser/ }).click();
  await b.waitForURL((u) => SALE.test(u.pathname) && !u.pathname.endsWith(api1.id), { timeout: 20_000 });
  check('a credit note is printed at once', await becomes(async () => (await papers(b)).map((p) => /NOTE DE CRÉDIT[\s\S]*SIM/.test(p?.text)), [true]));
  await b.goto(`${web}/activity`);
  check('the activity log tells who printed the same document twice', await visible(b.getByRole('row', { name: /Document imprimé de nouveau \(problème d'imprimante\).*Hélène Roy/ })));

  // 6. No paper: an electronic invoice, a free coffee, an addition.
  await c.goto(`${web}/transactions/new`);
  await c.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
  await line(0, 'description').fill('Café offert');
  check('a total of zero is announced as « Aucun paiement »', await visible(c.getByText('Total de 0 $ : transmis comme « Aucun paiement ».')));
  check('and the coffee as « Gratuit »', await visible(c.getByText('À 0 $, donc « Gratuit » sur la facture : Café offert.')));
  await c.getByLabel('Support de la facture').selectOption({ label: 'Électronique' });
  await c.getByRole('button', { name: 'Émettre la transaction' }).click();
  await c.waitForURL(SALE, { timeout: 20_000 });
  check('an electronic invoice is shown, with its link, and not printed', await visible(c.getByText(/^Document électronique : il ne s'imprime pas/)) && await c.getByRole('link', { name: 'Consulter la transaction en ligne' }).isVisible() && (await papers(c)).length === 0);
  check('a free coffee: « Gratuit » on the invoice, accepted with « Aucun paiement »', /1 x Café offert +Gratuit\n/.test(plain(await c.getByTestId('receipt').innerText())) && await c.getByText('Paiement : Aucun paiement').first().isVisible() && await c.getByText('Acceptée', { exact: true }).isVisible());
  await c.getByRole('button', { name: 'Reproduction' }).click();
  check('a customer who wants paper after all gets a reproduction on paper', await becomes(async () => (await papers(c)).map((p) => [/REPRODUCTION/.test(p?.text), /Copie électronique|Consulter la transaction/.test(p?.text)]), [[true, false]]));
  await c.goto(`${web}/transactions/new`);
  check('this register keeps its support for the next sale', await becomes(() => c.getByLabel('Support de la facture').inputValue(), 'ELE'));
  await c.getByLabel('Support de la facture').selectOption({ label: 'Papier' });
  await c.getByLabel('Document', { exact: true }).selectOption({ label: 'Addition (avant paiement)' });
  check('an addition asks for no payment and no tip', await c.getByLabel('Mode de paiement').isDisabled() && (await c.getByLabel('Pourboire ($)').count()) === 0);
  await line(0, 'description').fill('Table d’hôte');
  await line(0, 'price').fill('32');
  await c.getByRole('button', { name: 'Émettre et imprimer' }).click();
  await c.waitForURL(SALE, { timeout: 20_000 });
  check('an addition is printed as « FACTURE ORIGINALE », not as paid', await becomes(async () => (await papers(c)).map((p) => [/FACTURE ORIGINALE/.test(p?.text), /PAIEMENT REÇU/.test(p?.text)]), [[true, false]]));

  // 7. The user report takes the same path.
  await b.goto(`${web}/reports/user-report`);
  await b.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
  await b.getByRole('button', { name: 'Produire le rapport' }).click();
  await b.getByTestId('receipt').waitFor();
  check('a report names its state in words', await b.getByText('Accepté', { exact: true }).first().isVisible());
  await b.getByRole('button', { name: 'Imprimer' }).click();
  check('the user report is printed alone too', await becomes(async () => (await papers(b)).map((p) => /RAPPORT DE L'UTILISATEUR/i.test(p?.text)), [true]));
  await shot(b, '2-report');

  // 8. Trying the printer costs no invoice.
  await c.goto(`${web}/settings`);
  await c.getByRole('button', { name: "Imprimer une page d'essai" }).click();
  check('the test page is printed', await becomes(async () => (await papers(c)).map((p) => /PAGE D'ESSAI[\s\S]*n'est pas une facture/.test(p?.text)), [true]));
  await closePrintWindow(c);
  await c.emulateMedia({ media: 'print' });
  check('then the settings print like any page, without the menu', await becomes(async () => [await c.getByRole('heading', { name: 'Paramètres' }).isVisible(), await c.getByTestId('receipt').count(), await c.locator('#menu').isVisible()], [true, 0, false]));
  await c.emulateMedia({ media: null });
  const total = (await api('GET', '/transactions/search', undefined, boss.accessToken)).total;
  check('every copy is a transaction, and no print made another one', total === 8, String(total)); // sale, RPR, DUP, coffee, credit note, free coffee, its RPR, addition
});
