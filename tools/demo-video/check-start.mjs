#!/usr/bin/env node
/**
 * Browser check of the first day of a restaurant, against a running stack (SIMULATOR): its first steps, each one ticked when it is
 * really done, until the first real sale; then the help, in the bubble of each page, on its own page, and when the connection is cut.
 *
 *   node tools/demo-video/check-start.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import crypto from 'node:crypto';
import { api, becomes, check, main, plain, restaurant, run, shot, signedIn, visible, web } from './lib.mjs';

const SALE = /\/transactions\/[0-9a-f-]{36}$/;

await main(async (browser) => {
  // 1. A restaurant that has just signed up, without its address.
  const [adminUsername, adminPassword] = [`neuf-${run}`, `Essai-${crypto.randomBytes(8).toString('hex')}`];
  await api('POST', '/operators/register', { name: `Restaurant Tout neuf ${run} (données fictives)`, neq: String(crypto.randomInt(1_000_000_000, 9_999_999_999)), noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001', adminUsername, adminPassword, adminFirstName: 'Patronne', adminLastName: 'Essai' });
  const boss = await api('POST', '/auth/login', { username: adminUsername, password: adminPassword });
  const p = await signedIn(browser, boss);
  const card = p.getByTestId('first-steps');
  const progress = async () => plain(await p.getByTestId('first-steps-progress').innerText());
  const done = async () => card.locator('li[data-done="true"]').evaluateAll((l) => l.map((x) => x.dataset.testid.slice(5)));
  const home = async () => { await p.goto(web, { waitUntil: 'networkidle' }); };
  await home();
  check('a new restaurant finds its first steps, and the one to begin with', await progress() === '0 sur 5' && await card.locator('[aria-current="step"]').getAttribute('data-testid') === 'step-address');
  check('the same thing is not asked twice', !(await p.getByText('Ajoutez un appareil pour commencer à facturer.').count()));
  check('nothing to sell with yet: no sale is offered', !(await card.getByRole('link', { name: "Faire une vente d'essai" }).count()) && !(await card.getByRole('link', { name: 'Nouvelle vente' }).count()));
  await shot(p, '1-first-visit');
  await card.getByRole('link', { name: 'Où prendre le code' }).click();
  await p.waitForURL((u) => u.pathname === '/aide');
  check('where the code comes from: the answer is open, with the official page', await visible(p.getByText('90 minutes')) && /revenuquebec\.ca/.test(await p.getByRole('link', { name: 'Ouvrir Mon dossier pour les entreprises' }).getAttribute('href')));

  // 2. Each step, where it leads.
  await home();
  await card.getByRole('link', { name: "Écrire l'adresse" }).click();
  await p.waitForURL((u) => u.pathname === '/settings');
  const section = p.locator('.card').filter({ has: p.getByRole('heading', { name: 'Votre entreprise, sur chaque facture' }) });
  await section.getByLabel('Adresse').fill('1 rue Exemple');
  await section.getByLabel('Ville').fill('Montréal');
  await section.getByLabel('Code postal').fill('H2X 1Y4');
  await section.getByRole('button', { name: 'Enregistrer' }).click();
  await becomes(async () => (await api('GET', '/operators/first-steps', undefined, boss.accessToken)).address, true);
  await home();
  check('the address is written: ticked', await progress() === '1 sur 5' && (await done()).join() === 'address');
  await card.getByRole('link', { name: 'Ajouter une caisse' }).click();
  await p.waitForURL((u) => u.pathname === '/devices');
  await p.getByRole('button', { name: '+ Enregistrer un appareil' }).click();
  await p.getByLabel("Nom de l'appareil").fill('Caisse du comptoir');
  await p.getByLabel('N° de série').fill(`NEUF-${run}`);
  await p.getByLabel('N° de dossier (facturation obligatoire)').fill('ER0001');
  await p.getByLabel('Code d’autorisation (XXXX-XXXX)').fill('ABCD-1234');
  await p.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  const request = p.getByRole('button', { name: 'Demander le certificat' });
  check('a register that was just added asks for its certificate, on the same page', await visible(request));
  await shot(p, '2-certificate');
  await request.click();
  check('received: the register is ready', await visible(p.getByText('Certificat reçu pour Caisse du comptoir.')) && await visible(p.getByText('Prêt à facturer')));
  await home();
  check('the register is ticked, and a practice sale is offered', await progress() === '2 sur 5' && await visible(card.getByRole('link', { name: "Faire une vente d'essai" })));
  await api('POST', '/menu', { items: [{ name: 'Poutine', unitPriceCents: 1299 }] }, boss.accessToken);
  await home();
  check('the menu too; the team is optional', await progress() === '3 sur 5' && plain(await p.getByTestId('step-team').innerText()).includes('Facultatif'));

  // 3. A practice sale, then a real one.
  const sell = async () => { await p.getByRole('button', { name: /Poutine/ }).first().click(); await p.getByRole('button', { name: /Émettre/ }).locator('visible=true').click(); await p.waitForURL((u) => SALE.test(u.pathname), { timeout: 20_000 }); };
  await p.addInitScript(() => { window.print = () => undefined; });
  await card.getByRole('link', { name: "Faire une vente d'essai" }).click();
  await p.waitForURL((u) => u.pathname === '/transactions/new');
  check('it opens in training mode', await becomes(() => p.getByLabel('Mode formation (document sans valeur)').isChecked(), true));
  await sell();
  check('the invoice says so', await visible(p.getByText('DOCUMENT DE FORMATION')));
  await home();
  check('ticked, and the list stays until a real sale', await progress() === '4 sur 5' && await card.locator('[aria-current="step"]').getAttribute('data-testid') === 'step-sale');
  await card.getByRole('link', { name: 'Nouvelle vente' }).click();
  await p.waitForURL((u) => u.pathname === '/transactions/new');
  check('this one is real', !(await p.getByLabel('Mode formation (document sans valeur)').isChecked()));
  await sell();
  await home();
  check('the first real sale: the list is gone', await visible(p.getByText('Rien à régler.')) && !(await card.count()));

  // 4. The bubble: what is asked on this page, answered here.
  const bubble = (q) => q.getByTestId('help-bubble').getByRole('button', { name: /Besoin d'aide|Need help|Ayuda|ayuda/ });
  const panel = p.getByTestId('help-panel');
  await p.goto(`${web}/transactions/new`, { waitUntil: 'networkidle' });
  await p.locator('#item-0-description').fill('Vente commencée');
  await bubble(p).click();
  const question = panel.getByRole('button', { name: 'Comment servir une table, de la commande au paiement ?' });
  check('the bubble offers what one asks on this page', await visible(question) && !(await panel.getByText('Comment fermer la caisse').count()));
  await question.click();
  check('the answer is there, step by step, without leaving the page', await panel.locator('ol > li').count() === 5 && new URL(p.url()).pathname === '/transactions/new' && await p.locator('#item-0-description').inputValue() === 'Vente commencée');
  await shot(p, '3-bubble');
  await panel.getByRole('button', { name: /Revenir aux questions/ }).click();
  check('and back to the questions', await visible(question));
  await p.keyboard.press('Escape');
  check('Escape closes it', !(await panel.count()));
  await p.goto(web, { waitUntil: 'networkidle' });
  await p.waitForTimeout(3500); // what the bubble opens arrives after the page
  await p.context().setOffline(true);
  await bubble(p).click();
  await panel.getByRole('button', { name: "Pas d’Internet au restaurant ?" }).click();
  check('the connection is cut: what to do is still there', await visible(panel.getByText('partage de connexion')) && await visible(panel.getByRole('link', { name: 'Joindre Revenu Québec' })));
  await p.context().setOffline(false);

  // 5. All the answers, for everyone.
  const v = await (await browser.newContext({ locale: 'fr-CA', viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })).newPage();
  await v.goto(`${web}/login`, { waitUntil: 'networkidle' });
  await bubble(v).click();
  check('at the sign-in: a forgotten password', await visible(v.getByTestId('help-panel').getByRole('button', { name: 'Mot de passe oublié ?' })));
  await v.getByTestId('help-panel').getByRole('link', { name: 'Toutes les réponses' }).click();
  await v.getByRole('heading', { name: 'Aide', exact: true }).waitFor();
  const questions = () => v.locator('h3').count();
  const total = await questions();
  check('the page of all the answers, without an account, on a phone', total > 20 && await v.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${total}`);
  check('a search engine may list it', !(await v.locator('meta[name="robots"]').count()) && (await (await fetch(`${web}/sitemap.xml`)).text()).includes('/aide'));
  await v.getByLabel('Chercher dans l’aide').fill('séparer');
  check('a word leaves the answers that have it, already open when there are few', await becomes(questions, 1) && await visible(v.getByText('Tout partager en parts égales')), `${await questions()}`);
  await v.getByLabel('Chercher dans l’aide').fill('zzz');
  check('nothing: another way to ask', await becomes(questions, 0) && await visible(v.getByText('Rien sur ce mot.')));
  await v.getByLabel('Chercher dans l’aide').fill('');
  await v.getByRole('button', { name: 'Comment rembourser un client ?' }).tap();
  check('a question opens with a finger, and closes', await visible(v.getByText('Un article ne se rembourse qu’une fois.')));
  await v.getByRole('button', { name: 'Comment rembourser un client ?' }).tap();
  check('closed again', await becomes(() => v.getByText('Un article ne se rembourse qu’une fois.').count(), 0));
  await shot(v, '4-help-phone');
  await v.getByRole('button', { name: 'EN', exact: true }).click();
  check('in English, with the French words of the screens translated', await visible(v.getByRole('heading', { name: 'Help', exact: true })) && await becomes(async () => { await v.getByLabel('Search the help').fill('split the bill'); return v.getByText('“Séparer” (split)').count(); }, 1));
  await v.getByRole('button', { name: 'ES', exact: true }).click();
  check('in Spanish', await visible(v.getByRole('heading', { name: 'Ayuda', exact: true })));

  // 6. Someone who is not a manager has no first steps to take.
  const { cashier } = await restaurant('Déjà ouvert');
  const c = await signedIn(browser, cashier);
  await c.goto(web, { waitUntil: 'networkidle' });
  check('a cashier has no first steps', await visible(c.getByRole('heading', { name: 'Tableau de bord' })) && !(await c.getByTestId('first-steps').count()));
});
