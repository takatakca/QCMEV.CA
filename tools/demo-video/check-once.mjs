#!/usr/bin/env node
/**
 * Browser check of a connection that drops while a sale, a copy or a refund is being issued, against a running stack
 * (SIMULATOR): the server received it, its answer never arrived, and the person presses again. One transaction, not two.
 *
 *   node tools/demo-video/check-once.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const SALE = /\/transactions\/[0-9a-f-]{36}$/;
const SAFE = "La réponse n'est pas arrivée. Appuyez de nouveau : rien ne partira deux fois.";

await main(async (browser) => {
  const { boss, sell } = await restaurant('Connexion');
  const p = await signedIn(browser, boss);
  await p.addInitScript(() => { window.papers = 0; window.print = () => { window.papers += 1; }; });
  const issue = p.getByRole('button', { name: /Émettre et imprimer/ });
  const receipt = async () => plain(await p.getByTestId('receipt').innerText());
  const opened = (not = []) => p.waitForURL((u) => SALE.test(u.pathname) && !not.includes(u.pathname), { timeout: 20_000 }).then(() => new URL(p.url()).pathname);
  let documents = 0;
  /** How many documents were added since the last time. */
  const added = async () => { const { total } = await api('GET', '/transactions/search', undefined, boss.accessToken); const more = total - documents; documents = total; return more; };
  /** The next requests reach the server; their answers do not come back. The site asks again once by itself. */
  const loseAnswers = async (pattern, times) => p.route(pattern, async (route) => { await route.fetch(); await route.abort('connectionreset'); }, { times });
  const openForm = async () => { await p.goto(`${web}/transactions/new`); await p.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' }); };
  const fill = async (name, price) => { await p.locator('#item-0-description').fill(name); await p.locator('#item-0-price').fill(price); };

  // 1. A short cut: the site asks again by itself.
  await openForm();
  await fill('Poutine', '12.99');
  await loseAnswers('**/api/transactions', 1);
  await issue.click();
  await opened();
  check('one answer lost: the sale opens all the same, issued once, printed once', (await added()) === 1 && await becomes(() => p.evaluate(() => window.papers), 1));

  // 2. A longer one: the person presses again.
  await openForm();
  await fill('Club sandwich', '18.50');
  await loseAnswers('**/api/transactions', 2);
  await issue.click();
  check('two answers lost: it is said, and that pressing again is safe', await visible(p.getByText(SAFE)));
  await shot(p, '1-lost');
  await issue.click();
  const club = await opened();
  check('pressing again opens the sale that was already issued', (await added()) === 1 && (await receipt()).includes('Club sandwich'));

  // 3. The reflex: the page is reloaded. The entry comes back with it, and so does its key.
  await openForm();
  await fill('Soupe', '6.00');
  await loseAnswers('**/api/transactions', 2);
  await issue.click();
  await p.getByText(SAFE).waitFor();
  await p.reload();
  await p.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
  check('the page is reloaded: the entry is there again', await becomes(() => p.locator('#item-0-description').inputValue(), 'Soupe'));
  await issue.click();
  await opened();
  check('sent again after that: still one sale', (await added()) === 1 && (await receipt()).includes('Soupe'));

  // 4. The screen shows something else when the person presses again.
  await openForm();
  await fill('Tarte', '5.00');
  await loseAnswers('**/api/transactions', 2);
  await issue.click();
  await p.getByText(SAFE).waitFor();
  await fill('Tarte', '7.00');
  await issue.click();
  const told = p.getByTestId('already-issued');
  const another = told.getByRole('button', { name: "C'est une autre vente : l'envoyer aussi" });
  check('changed after a lost answer: nothing leaves, and the page says that the first version is issued', /^La dernière vente envoyée d'ici est bien émise : transaction 4, .+ Ce que montre l'écran n'est pas parti\./.test(plain(await told.innerText())) && (await added()) === 1);
  await shot(p, '2-changed');
  await p.setViewportSize({ width: 360, height: 740 });
  check('on a phone too, both choices fit in the page', await p.evaluate(() => document.documentElement.scrollWidth <= 360) && await visible(another));
  await told.scrollIntoViewIfNeeded();
  await shot(p, '2-changed-phone');
  await p.setViewportSize({ width: 1280, height: 900 });
  await told.getByRole('link', { name: 'Ouvrir la transaction 4' }).click();
  await opened();
  check('it is one touch away, as it was issued', /Tarte +5,00 \$ FP/.test(await receipt()));
  await openForm();
  await fill('Repas du client suivant', '20.00');
  await issue.click();
  await told.waitFor();
  await another.click();
  await opened();
  check('for the next customer, one touch issues the sale on the screen', (await added()) === 1 && (await receipt()).includes('Repas du client suivant'));
  await openForm();
  await fill('Repas du client suivant', '20.00');
  await issue.click();
  await opened();
  check('the same order later, answered every time: two sales', (await added()) === 1);

  // 5. The entry is given up after a lost answer: it was issued, so nothing can be given up any more.
  await openForm();
  await fill('Burger', '15.00');
  await loseAnswers('**/api/transactions', 2);
  await issue.click();
  await p.getByText(SAFE).waitFor();
  await p.getByRole('button', { name: 'Annuler la saisie' }).click();
  await p.getByRole('button', { name: 'Confirmer' }).click();
  check('given up after a lost answer: the page says that it is issued, and sends nothing', await visible(told) && (await added()) === 1);
  await shot(p, '3-given-up');
  await another.click();
  await opened();
  check('the next entry, given up on purpose, is sent', (await added()) === 1 && (await p.locator('h2').innerText()).startsWith('Annulation'));
  await openForm();
  await fill('Salade', '11.00');
  await loseAnswers('**/api/transactions/without-payment', 2);
  await p.getByRole('button', { name: 'Client parti sans payer' }).click();
  await p.getByRole('button', { name: 'Confirmer' }).click();
  await p.getByText(SAFE).waitFor();
  await p.getByRole('button', { name: 'Confirmer' }).click();
  await opened();
  check('a customer who left without paying is not sent twice', (await added()) === 1 && (await p.locator('h2').innerText()).startsWith('Parti sans payer'));

  // 6. An addition and its receipt.
  await openForm();
  await fill('Repas de la table 4', '40.00');
  await p.locator('#documentKind').selectOption('ADDITION');
  await issue.click();
  const original = await opened();
  await added();
  await p.getByRole('link', { name: 'Modifier' }).click();
  await p.locator('#item-0-price').fill('45');
  await loseAnswers('**/api/transactions/*/revise', 2);
  await issue.click();
  await p.getByText(SAFE).waitFor();
  await p.locator('#item-0-price').fill('46');
  await issue.click();
  check('changed after a lost answer: the page says that the revised addition is issued, and offers nothing else to send', await visible(told) && (await told.getByRole('button').count()) === 0 && (await added()) === 1);
  await told.getByRole('link').click();
  const bill = await opened([original]);
  check('it is the one that was sent', /Repas de la table 4 +45,00 \$ FP/.test(await receipt()) && (await receipt()).includes('Remplace 1 facture'));
  await loseAnswers('**/api/transactions/*/close', 2);
  const pay = p.getByRole('button', { name: 'Paiement reçu : fermer' });
  await pay.click();
  await opened([original, bill]);
  check('an addition is not closed twice: the receipt that was issued opens by itself', (await added()) === 1 && (await receipt()).includes('PAIEMENT REÇU'));
  await p.goto(web + bill);
  check('and the addition leads to it', await visible(p.getByTestId('closed-by')) && (await pay.count()) === 0);
  const order = (await sell('Souper', 6400, boss, { documentKind: 'ADDITION', serviceType: 'TBL', tableNumber: '5', printFormat: 'NON' })).id;
  await added();
  await p.goto(`${web}/transactions/${order}`);
  await p.evaluate(() => { window.papers = 0; });
  await loseAnswers('**/api/transactions/*/revise', 2);
  await p.getByRole('button', { name: "Imprimer l'addition" }).click();
  await opened([`/transactions/${order}`]);
  check('the addition of a table, its answer lost: issued once, opened by itself, printed once', (await added()) === 1 && (await receipt()).includes('Remplace 1 facture') && await becomes(() => p.evaluate(() => window.papers), 1));

  // 7. Copies and refunds.
  const copy = p.getByRole('button', { name: 'Reproduction' });
  const refund = p.getByRole('button', { name: 'Note de crédit' });
  await p.goto(web + club);
  await copy.waitFor();
  await loseAnswers('**/api/transactions/*/reprint', 2);
  await copy.click();
  await p.getByText(SAFE).waitFor();
  await copy.click();
  const first = await opened([club]);
  check('a copy is not issued twice', (await added()) === 1 && (await receipt()).includes('REPRODUCTION'));
  await p.goto(web + club);
  await copy.click();
  await opened([club, first]);
  check('a second copy, when one is wanted, is a new one', (await added()) === 1);
  await p.route('**/api/transactions/*/reprint', async (route) => { await route.fetch(); await route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }); }, { times: 1 });
  await p.goto(web + club);
  await copy.click();
  check('the proxy of the site gives up waiting: the same words as a lost answer', await visible(p.getByText(SAFE)));
  await copy.click();
  await opened([club, first]);
  check('and the same protection', (await added()) === 1);
  await p.goto(web + club);
  await refund.click();
  const giveBack = p.getByTestId('refund').getByRole('button', { name: /^Rembourser/ });
  await loseAnswers('**/api/transactions/*/credit-note', 2);
  await giveBack.click();
  await p.getByText(SAFE).waitFor();
  await giveBack.click();
  await opened([club]);
  check('a refund is not issued twice, and pressing again opens it', (await added()) === 1 && (await receipt()).includes('NOTE DE CRÉDIT'));

  // 8. No connection at all.
  await openForm();
  check('with a connection, no warning', (await p.getByTestId('offline-banner').count()) === 0);
  await p.context().setOffline(true);
  check('without one, the page says that nothing can be issued from here', await visible(p.getByText(/Pas de connexion : aucune vente ne peut être émise d'ici/)));
  await shot(p, '4-offline');
  await p.context().setOffline(false);
  check('and it goes away with the connection back', await becomes(() => p.getByTestId('offline-banner').count(), 0));

  // 9. A sale that could not be read is not a sale that does not exist.
  const { id, noTrans } = await sell('Souper du groupe', 9000, boss, { documentKind: 'ADDITION', serviceType: 'TBL', tableNumber: '6', printFormat: 'NON' });
  const unread = p.getByTestId('unread');
  const retry = unread.getByRole('button', { name: 'Réessayer' });
  const words = async () => plain(await unread.locator('p').innerText());
  const reading = new RegExp(`/api/transactions/${id}$`);
  for (const at of ['', '/revise', '/correct', '/split', '/move', '/bills']) {
    await p.route(reading, (route) => route.abort('connectionreset'));
    await p.goto(`${web}/transactions/${id}${at}`);
    const said = await becomes(words, "Cette transaction n'a pas pu être lue. Vérifiez la connexion, puis réessayez.");
    await p.unroute(reading);
    await retry.click();
    check(`${at || 'the page of a sale'}: the answer lost, it says so, and one touch reads it again`, said && await becomes(() => unread.count(), 0) && await visible(p.getByRole('heading', { name: new RegExp(`${noTrans}|table 6`, 'i') })));
  }
  await p.route(reading, (route) => route.fulfill({ status: 429, json: { statusCode: 429, message: 'Too Many Requests' } }), { times: 1 });
  await p.goto(`${web}/transactions/${id}`);
  check('too many requests at once: it says to wait', await becomes(words, 'Trop de demandes à la fois. Attendez quelques secondes, puis réessayez.') && await visible(retry));
  await shot(p, '5-unread');
  await p.goto(`${web}/transactions?q=${noTrans}`);
  const row = p.locator(`a[href="/transactions/${id}"]`).first();
  await row.waitFor();
  await p.waitForLoadState('networkidle');
  await p.context().setOffline(true);
  await row.click();
  const cut = await visible(retry);
  await p.context().setOffline(false);
  check('opened without a connection, it reads itself when the connection is back', cut && await becomes(() => unread.count(), 0) && await visible(p.getByText('Souper du groupe').first()));
  await p.goto(`${web}/transactions/${crypto.randomUUID()}`);
  check('a sale that does not exist: « introuvable », and nothing to try again', await becomes(words, 'Transaction introuvable') && (await retry.count()) === 0);
});
