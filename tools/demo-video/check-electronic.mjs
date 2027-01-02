#!/usr/bin/env node
/**
 * Browser check of the electronic invoice, against a running stack (SIMULATOR): the PDF that the customer receives, sent from
 * a phone with the share sheet (simulated here) or from a computer through the downloads, once, and what is kept of it.
 * Nothing is sent to anybody.
 *
 *   node tools/demo-video/check-electronic.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import fs from 'node:fs';
import { inflateSync } from 'node:zlib';
import { becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const SALE = /\/transactions\/[0-9a-f-]{36}$/;
/** The lines of text of a PDF made by receipt-pdf.ts. */
function linesOf(pdf) {
  const raw = pdf.toString('latin1');
  return [...raw.matchAll(/\/FlateDecode >>\nstream\n/g)].flatMap((m) => {
    const from = m.index + m[0].length;
    const content = inflateSync(Buffer.from(raw.slice(from, raw.indexOf('\nendstream', from)), 'latin1')).toString('latin1');
    return [...content.matchAll(/<([0-9a-f]*)> Tj/g)].map((t) => new TextDecoder('windows-1252').decode(Buffer.from(t[1], 'hex')).trim());
  });
}

await main(async (browser) => {
  const { boss, sell } = await restaurant('Électronique');
  const text = async (page) => plain(await page.getByTestId('sending').innerText());

  // 1. A computer without a share sheet: the PDF goes to the downloads.
  const p = await signedIn(browser, boss);
  await p.addInitScript(() => { window.papers = 0; window.print = () => { window.papers += 1; }; Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true }); });
  await p.goto(`${web}/transactions/new`);
  await p.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
  await p.locator('#item-0-description').fill('Crème brûlée à l’érable');
  await p.locator('#item-0-price').fill('9.50');
  await p.locator('#printFormat').selectOption('ELE');
  await p.getByRole('button', { name: /Émettre la transaction/ }).click();
  await p.waitForURL(SALE, { timeout: 20_000 });
  const first = new URL(p.url()).pathname;
  const card = p.getByTestId('sending');
  const to = card.getByLabel('Courriel ou cellulaire du client');
  const send = card.getByRole('button', { name: 'Envoyer la facture' });
  await send.waitFor();
  check('an electronic invoice asks where to send it, and is not printed', await to.evaluate((e) => e === document.activeElement) && (await p.evaluate(() => window.papers)) === 0);
  await to.fill('marie@');
  await send.click();
  check('what is not an address is refused', await to.evaluate((e) => e.validity.patternMismatch));
  await to.fill('marie.exemple@example.test');
  const [download] = await Promise.all([p.waitForEvent('download'), send.click()]);
  const pdf = fs.readFileSync(await download.path());
  const shown = plain(await p.getByTestId('receipt').innerText()).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('Pour imprimer'));
  const printed = linesOf(pdf).map(plain);
  check('the PDF has a name, and says what the page says', /^facture-1-\d{4}-\d\d-\d\d\.pdf$/.test(download.suggestedFilename()) && printed.length > 15 && JSON.stringify(printed) === JSON.stringify(shown), `${download.suggestedFilename()}, ${printed.length} lines`);
  check('the page says what to do with it, in a message already addressed', (await text(p)).includes('Le PDF est dans vos téléchargements.') && (await card.getByRole('link', { name: 'un courriel' }).getAttribute('href')).startsWith('mailto:marie.exemple%40example.test?subject=Votre%20facture%20de%20'));
  await shot(p, '1-downloaded');
  check('nothing is noted until the person says that it has left', !(await text(p)).includes('Document envoyé'));
  await card.getByRole('button', { name: "C'est envoyé" }).click();
  check('then it is, with a masked address', await becomes(async () => (await text(p)).startsWith('Document envoyé à mari****** le '), true) && !(await p.content()).includes('marie.exemple'));
  await shot(p, '2-sent');

  // 2. A phone, with its share sheet.
  const m = await signedIn(browser, boss, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await m.addInitScript(() => {
    window.shared = [];
    window.shareFails = 'AbortError';
    Object.defineProperty(Navigator.prototype, 'canShare', { value: (d) => d.files.every((f) => f.type === 'application/pdf'), configurable: true });
    Object.defineProperty(Navigator.prototype, 'share', { value: async (d) => { if (window.shareFails) throw new DOMException('closed', window.shareFails); window.shared.push([d.files[0].name, d.files[0].size > 2000, d.text]); }, configurable: true });
  });
  const second = await sell('Poutine', 1299, boss, { printFormat: 'ELE' });
  await m.goto(`${web}/transactions/${second.id}`);
  const phoneCard = m.getByTestId('sending');
  const phoneTo = phoneCard.getByLabel('Courriel ou cellulaire du client');
  const phoneSend = phoneCard.getByRole('button', { name: 'Envoyer la facture' });
  await phoneTo.fill('514 555-1234');
  await phoneSend.click();
  await m.waitForTimeout(500);
  check('the share sheet is closed without choosing: nothing is noted', await phoneSend.isEnabled() && !(await text(m)).includes('Document envoyé'));
  await m.evaluate(() => { window.shareFails = ''; });
  await m.route('**/api/transactions/*/sent', (route) => route.abort('connectionreset'), { times: 1 });
  await phoneSend.click();
  const note = phoneCard.getByRole('button', { name: "Noter l'envoi" });
  check('it has left, but the server could not be told: the page asks to note it, not to send it again', await visible(note));
  await note.click();
  check('sent once, and noted', await becomes(async () => (await text(m)).startsWith('Document envoyé à ******1234 le '), true) && JSON.stringify(await m.evaluate(() => window.shared)) === JSON.stringify([[`facture-${second.noTrans}-${second.civilDate.replace(/(....)(..)(..)/, '$1-$2-$3')}.pdf`, true, `Votre facture de ${second.establishment.name}`]]), JSON.stringify(await m.evaluate(() => window.shared)));
  check('it fits on a phone', await m.evaluate(() => document.documentElement.scrollWidth <= 360));
  await shot(m, '3-phone');

  await p.goto(`${web}/reports/user-report`);
  await p.getByRole('button', { name: 'Produire le rapport' }).click();
  check("the user report says to whom the last document went", await visible(p.getByText(/Destinataire\s*:\s*\*{6}1234/)));

  // 3. It did not arrive; another copy; another screen.
  await phoneCard.getByRole('button', { name: 'Pas reçu ? Envoyer de nouveau' }).click();
  await phoneTo.fill('jean@example.test');
  await phoneSend.click();
  check('not received: the same document again, to the right address', await becomes(async () => (await text(m)).startsWith('Document envoyé à jean****** le '), true));
  await m.getByRole('button', { name: 'Envoyer une copie' }).click();
  await m.waitForURL((u) => SALE.test(u.pathname) && !u.pathname.endsWith(second.id), { timeout: 20_000 });
  await phoneSend.waitFor();
  check('another copy is a reproduction, with a sending of its own', plain(await m.getByTestId('receipt').innerText()).includes('REPRODUCTION'));
  const late = await signedIn(browser, boss);
  await late.addInitScript(() => Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true }));
  await late.goto(m.url());
  await late.getByLabel('Courriel ou cellulaire du client').fill('a.b@example.test');
  await Promise.all([late.waitForEvent('download'), late.getByRole('button', { name: 'Envoyer la facture' }).click()]);
  await phoneTo.fill('5145551234');
  await phoneSend.click();
  await becomes(async () => (await text(m)).startsWith('Document envoyé à ******1234 le '), true);
  await late.getByRole('button', { name: "C'est envoyé" }).click();
  check('sent from two screens: the second one learns it', await visible(late.getByText(/^Document envoyé à \*\*\*\*\*\*1234 le /)));

  // 4. On paper and electronically.
  const both = await sell('Club sandwich', 1850, boss, { printFormat: 'PEL' });
  await p.goto(`${web}/transactions/${both.id}`);
  await send.waitFor();
  check('on paper and electronically: the page offers both', await p.getByRole('button', { name: 'Imprimer', exact: true }).isVisible());
  await p.goto(web + first);
  await card.waitFor();
  check('a document on paper only has nothing to send', await (async () => { await p.goto(`${web}/transactions/${(await sell('Soupe', 600)).id}`); await p.getByTestId('receipt').waitFor(); return (await card.count()) === 0; })());
});
