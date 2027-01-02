#!/usr/bin/env node
/**
 * Browser check of what MEV-WEB refused (frontend/src/components/RefusedSale.tsx, RedoRefused.tsx) and of the reminders that come
 * with an outage, against a running stack in SIMULATOR mode: a refused sale is not printed, and is done again in one gesture;
 * when the answer to an earlier sending was lost, a manager looks first; an addition and its receipt; a whole outage refused;
 * what became of a refused one; the errors of a batch; the sales that wait leave when the person signs out.
 *
 *   node tools/demo-video/check-refused.mjs <demo.json with {"web", "api"}> [<screenshots dir>]
 *
 * `api`: the backend itself. The switches of the simulator are not served by the website.
 */
import fs from 'node:fs';
import path from 'node:path';
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const demo = JSON.parse(fs.readFileSync(process.argv[2] ?? path.join(process.env.QCMEV_DEMO_DIR ?? '', 'demo.json'), 'utf8'));
const simulator = async (switches) => {
  const r = await fetch(`${demo.api}/mev-simulator/_control`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(switches) });
  if (!r.ok) throw new Error(`simulator → ${r.status}`);
};

await main(async (browser) => {
  const { boss, cashier, device, sell } = await restaurant('Refus');
  const call = (method, p, body, by = boss) => api(method, p, body, by.accessToken);
  const read = (id) => call('GET', `/transactions/${id}`);
  const flush = () => call('POST', `/devices/${device.id}/flush-queue`, {});
  /** MEV-WEB got it, and its answer was lost: sent again, it is refused. */
  const doubtful = async (name, cents) => { await simulator({ lostAnswers: 1 }); const t = await sell(name, cents); await flush(); return t; };
  const refusedNext = async (n, work) => { await simulator({ refuseNext: n }); return work(); };
  const printer = (page) => page.addInitScript(() => { window.print = () => { window.printed = (window.printed ?? 0) + 1; }; });
  const printed = (page) => page.evaluate(() => window.printed ?? 0);
  const state = (page) => page.locator('text=MEV-WEB :').first().locator('span').innerText();
  const idOf = (page) => page.url().split('/').pop().replace(/\?.*/, '');
  const wide = (page) => page.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.textContent.slice(0, 40)));
  try {
    // ── At the register ──
    const till = await signedIn(browser, cashier);
    await printer(till);
    await till.goto(`${web}/transactions/new`);
    await till.getByRole('option', { name: /Caisse essai/ }).waitFor({ state: 'attached' });
    await till.locator('#item-0-description').fill('Poutine');
    await till.locator('#item-0-price').fill('12.99');
    await simulator({ refuseNext: 1 });
    await till.getByRole('button', { name: 'Émettre et imprimer' }).click();
    await till.waitForURL(/\/transactions\/[0-9a-f-]{36}$/);
    const refused = till.getByTestId('refused');
    check('a refused sale says so, and what to do', await visible(refused.getByText('Le MEV-WEB a refusé cette transaction')) && await visible(refused.getByText('Refaites-la : même contenu, nouveau numéro.')) && await visible(till.getByText(/Erreurs MEV : 92/)));
    check('its invoice does not go to the customer: nothing is printed', await printed(till) === 0 && await visible(till.getByText('Ne remettez pas ce document au client')) && await till.getByRole('button', { name: 'Reproduction' }).count() === 0);
    await shot(till, '1-refused');
    const first = idOf(till);
    await till.reload({ waitUntil: 'networkidle' });
    const urgent = await visible(till.getByTestId('urgent-banner').getByText(/Le MEV-WEB a refusé la dernière vente/));
    await refused.getByRole('button', { name: 'Refaire cette vente' }).click();
    check('done again in one gesture, accepted, and printed once', await becomes(() => state(till), 'Acceptée') && idOf(till) !== first && await becomes(() => printed(till), 1));
    check('the red banner goes at once', urgent && await becomes(() => till.getByTestId('urgent-banner').count(), 0));
    check('the new one says which one it does again', await visible(till.getByTestId('linked').getByText(/Refait la transaction 1 du .*, refusée par le MEV-WEB/)));
    await shot(till, '2-done-again');
    await till.getByTestId('linked').getByRole('link').click();
    check('the refused one is settled, and leads to the new one', await visible(till.getByTestId('settled').getByText(/ne compte plus dans les ventes.*Refaite par la transaction 2/)) && await becomes(() => state(till), 'Refusée, réglée') && await refused.count() === 0);

    // ── The answer to a first sending was lost ──
    const [there, absent] = [await doubtful('Burger', 1450), await doubtful('Soupe', 650)];
    await till.goto(`${web}/transactions/${there.id}`, { waitUntil: 'networkidle' });
    check('Revenu Québec may have it already: a cashier cannot do it again', await visible(refused.getByText("Revenu Québec l'a peut-être déjà.")) && await visible(refused.getByText("Un gérant doit d'abord la chercher")) && await refused.getByRole('button').count() === 0);
    const page = await signedIn(browser, boss);
    await printer(page);
    const card = page.getByTestId('refused');
    await page.goto(`${web}/transactions/${there.id}`, { waitUntil: 'networkidle' });
    const words = plain(await card.innerText());
    check('a manager is told what to look for, and where', words.includes(`la transaction ${there.noTrans} du`) && words.includes(`de ${(there.totalCents / 100).toFixed(2).replace('.', ',')} $`) && (await card.getByRole('link', { name: 'Mon dossier pour les entreprises' }).getAttribute('href')) === 'https://www.revenuquebec.ca/fr/entreprises/mon-dossier-pour-les-entreprises/', words);
    await shot(page, '3-maybe-received');
    await card.getByRole('button', { name: 'Elle y est : ne rien refaire' }).click();
    check('it is there: an accepted sale like any other', await becomes(() => state(page), 'Acceptée') && await card.count() === 0 && await visible(page.getByRole('button', { name: 'Note de crédit' })) && (await read(there.id)).mevStatus === 'ACCEPTED');
    await page.goto(`${web}/transactions/${absent.id}`, { waitUntil: 'networkidle' });
    await card.getByRole('button', { name: "Elle n'y est pas : la refaire" }).click();
    check('it is not there: done again', await visible(page.getByTestId('linked').getByText(/Refait la transaction/)) && await becomes(() => state(page), 'Acceptée'));

    // ── A table ──
    const order = await sell("Table d'hôte", 2400, boss, { documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '7' });
    const revised = await refusedNext(1, () => call('POST', `/transactions/${order.id}/revise`, { items: [{ description: "Table d'hôte", unitPriceCents: 2400, tax: 'FP' }, { description: 'Gâteau', unitPriceCents: 800, tax: 'FP' }] }));
    await page.goto(`${web}/transactions/${revised.id}`, { waitUntil: 'networkidle' });
    await card.getByRole('button', { name: 'Refaire cette addition' }).click();
    check('a refused version of an addition is done again on the same bill, which can be closed', await visible(page.getByRole('heading', { name: /^Addition révisée .* · table 7/ })) && await visible(page.getByTestId('close-bill').getByText(/La première est la transaction/)));
    const receipt = await refusedNext(1, () => call('POST', `/transactions/${idOf(page)}/close`, { outcome: 'PAID', paymentMode: 'DEB' }));
    await page.goto(`${web}/transactions/${receipt.id}`, { waitUntil: 'networkidle' });
    check('its refused receipt has closed nothing, and says so', await visible(page.getByTestId('closes').getByText(/^Devait fermer l'addition/)));
    await card.getByRole('button', { name: 'Refaire cette vente' }).click();
    check('done again, it closes the addition', await visible(page.getByTestId('closes').getByText(/^Ferme l'addition/)) && (await call('GET', '/transactions/open')).count === 0);

    // ── What became of it ──
    const trial = await refusedNext(1, () => sell('Essai', 100));
    await page.goto(`${web}/transactions/${trial.id}`, { waitUntil: 'networkidle' });
    await card.getByRole('button', { name: 'Marquer comme réglée' }).click();
    const form = card.getByTestId('settle-form');
    check('three choices, none chosen for the person', await form.getByRole('radio').count() === 3 && await form.getByRole('button', { name: 'Confirmer' }).isDisabled());
    await shot(page, '4-settle');
    const banner = await visible(page.getByTestId('urgent-banner'));
    await form.getByLabel(/Rien à transmettre/).check();
    await form.getByRole('button', { name: 'Confirmer' }).click();
    check('settled by hand: the banner goes, and the log says who', banner && await visible(page.getByTestId('settled')) && await becomes(() => page.getByTestId('urgent-banner').count(), 0) && (await call('GET', '/operators/audit?take=20')).entries.some((e) => e.action === 'refusedNothingToSend' && e.by.id === boss.user.id));

    // ── A whole outage refused ──
    await refusedNext(3, async () => { for (const [name, cents] of [['Café', 275], ['Thé', 250], ['Jus', 350]]) await sell(name, cents); });
    await page.goto(`${web}/closings`);
    const shift = page.getByTestId('shift');
    check('closing the register: they are to settle first', await visible(shift.getByText('Transactions refusées par le MEV-WEB : 3. Réglez-les avant de compter')) && (await shift.getByRole('link', { name: 'Les voir' }).getAttribute('href')) === '/transactions?etat=TO_SETTLE');
    await page.goto(`${web}/`, { waitUntil: 'networkidle' });
    const todo = page.getByTestId('attention-lastSaleRefused');
    check('the dashboard counts them, until they are settled', await visible(todo.getByText(/Le MEV-WEB a refusé la dernière vente de Caisse essai.*En tout, 3 sont à refaire/)));
    await todo.getByRole('link', { name: 'Voir les ventes refusées' }).click();
    await page.waitForURL(/\/transactions\?etat=TO_SETTLE$/);
    const rows = async () => (await page.getByTestId('sale').evaluateAll((l) => l.map((r) => r.children[3].innerText))).join();
    check('its link shows those, and only those', await becomes(rows, 'Jus,Thé,Café'));
    const before = plain(await page.getByTestId('sales-totals').innerText());
    await simulator({ refuseNext: 1 });
    const all = page.getByTestId('redo-refused');
    await all.getByRole('button', { name: 'Les refaire toutes' }).click();
    await shot(page, '5-redo-all');
    await all.getByRole('button', { name: 'Oui, les refaire' }).click();
    check('the cause is still there: it stops at once, and says which one to look at', await visible(all.getByText(/Le MEV-WEB refuse encore/)) && await visible(all.getByRole('link', { name: 'Ouvrir cette transaction' })) && await becomes(rows, 'Café,Jus,Thé'));
    await all.getByRole('button', { name: 'Les refaire toutes' }).click();
    await all.getByRole('button', { name: 'Oui, les refaire' }).click();
    check('the cause is gone: all done again, nothing left', await becomes(() => page.getByTestId('redo-result').innerText(), '3 transactions refaites.') && await becomes(rows, ''));
    await shot(page, '6-all-done');
    await page.goto(`${web}/transactions?type=SALES`, { waitUntil: 'networkidle' });
    const totals = plain(await page.getByTestId('sales-totals').innerText());
    const sold = [1299, 1450, 650, 3200, 275, 250, 350];
    check('each sale counts once in the totals', totals.includes(`Ventes (${sold.length})`) && totals.includes(`${(sold.reduce((a, b) => a + b) / 100).toFixed(2).replace('.', ',')} $`) && before.includes('Ventes (3)'), totals.replace(/\n/g, ' '));
    await page.goto(`${web}/closings`);
    await page.getByLabel('Argent compté dans le tiroir').fill('49,25');
    const drawer = plain(await page.getByTestId('drawer-result').innerText()).replace(/\s+/g, ' ');
    check('and once in the drawer', plain(await shift.innerText()).includes(`Ventes : ${sold.length}. Notes de crédit : 0.`) && drawer.includes('Attendu 49,25 $') && await shift.getByText(/refusées/).count() === 0, drawer);
    await page.goto(`${web}/transactions?etat=REJECTED`, { waitUntil: 'networkidle' });
    const badges = await page.getByTestId('sale').evaluateAll((l) => l.map((r) => r.lastElementChild.innerText));
    check('the list keeps the refused ones, « réglée »', badges.length >= 8 && badges.every((b) => b === 'Refusée, réglée'), badges.join());

    // ── After a batch ──
    await simulator({ mevDown: true });
    await sell('Eau', 200);
    await sell('Bière', 700);
    await simulator({ mevDown: false });
    await flush();
    await page.goto(`${web}/`, { waitUntil: 'networkidle' });
    const batch = page.getByTestId('attention-batchToCheck');
    check('after a batch: its errors are only in « Mon dossier », with the link', await visible(batch.getByText(/Des ventes sont parties en lot le .*ne l'affiche que dans Mon dossier/)) && (await batch.getByRole('link', { name: 'Ouvrir Mon dossier' }).getAttribute('href')).startsWith('https://www.revenuquebec.ca/fr/'));
    await shot(page, '7-batch');
    for (const [language, text, href] of [['en', /Sales were sent in a batch on .*My Account for businesses/, 'https://www.revenuquebec.ca/en/'], ['es', /Se enviaron ventas en lote el /, 'https://www.revenuquebec.ca/fr/']]) {
      await page.getByTestId('language-switcher').getByRole('button', { name: language, exact: true }).first().click();
      check(`the same in ${language === 'en' ? 'English' : 'Spanish'}`, await visible(batch.getByText(text)) && (await batch.getByRole('link').getAttribute('href')).startsWith(href));
    }
    await page.getByTestId('language-switcher').getByRole('button', { name: 'fr', exact: true }).first().click();
    await batch.getByRole('button', { name: "J'ai vérifié" }).click();
    check('checked: nothing left to do', await visible(page.getByText("C'est noté : les envois en lot sont vérifiés.")) && await visible(page.getByTestId('all-good')) && await batch.count() === 0);

    // ── Signing out, on a phone ──
    await simulator({ mevDown: true });
    const late = await sell('Frites', 450, cashier);
    const phone = await signedIn(browser, cashier, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await simulator({ mevDown: false, refuseNext: 1 }); // together: the server also sends what waits by itself, every minute
    await flush();
    await becomes(async () => (await read(late.id)).mevStatus, 'REJECTED');
    await phone.goto(`${web}/transactions/${late.id}`, { waitUntil: 'networkidle' });
    check('on a phone, nothing sticks out', await visible(phone.getByTestId('refused')) && (await wide(phone)).length === 0, JSON.stringify(await wide(phone)));
    await shot(phone, '8-phone');
    await simulator({ mevDown: true });
    const last = await sell('Salade', 950, cashier);
    await simulator({ mevDown: false });
    await phone.getByRole('button', { name: 'Ouvrir le menu' }).click();
    await phone.getByRole('button', { name: 'Déconnexion' }).click();
    await phone.waitForURL(/\/login/);
    check('signing out sends the sales that wait', await becomes(async () => (await read(last.id)).mevStatus, 'ACCEPTED') && await phone.evaluate(() => localStorage.getItem('takatak_token')) === null);
  } finally {
    await simulator({ mevDown: false, refuseNext: 0, lostAnswers: 0 }).catch(() => undefined);
  }
});
