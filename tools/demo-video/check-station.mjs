#!/usr/bin/env node
/**
 * Browser check of a tablet that several people share (backend/src/auth/stations.ts), against a running stack in SIMULATOR mode: a
 * manager shares it, each one chooses a PIN, touches their name and types it; every sale under the right name, a sale that was
 * started waits for the one who started it; wrong PINs, nobody touching the tablet, the tablet no longer shared.
 *
 *   node tools/demo-video/check-station.mjs <demo.json with {"web"}> [<screenshots dir>]
 */
import { api, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const TABLET = { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true };

await main(async (browser) => {
  const { boss, cashier, device } = await restaurant('Tablette partagée');
  await api('POST', '/menu', { items: [{ name: 'Poutine', unitPriceCents: 1295, category: 'Plats' }, { name: 'Café', unitPriceCents: 300, category: 'Boissons' }] }, boss.accessToken);
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const person = (page, name) => page.getByTestId('person').filter({ hasText: name });
  const people = async (page) => (await page.getByTestId('person').allInnerTexts()).map((t) => plain(t).replace(/\s+/g, ' '));
  const type = async (page, pin) => { for (const d of pin) await button(page, d).tap(); };
  const at = (page, path) => page.waitForURL((u) => path.test(u.pathname), { timeout: 20_000 }).then(() => true, () => false);
  const fits = (page) => page.evaluate(() => [...document.querySelectorAll('body *')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1; }));
  const sales = async () => (await api('GET', '/transactions/search?pageSize=20', undefined, boss.accessToken)).items.map((s) => [s.items[0].description, s.soldBy]);
  const password = { boss: boss.password, cashier: cashier.password };
  /** A browser that keeps its own session, as a real one: signed in on the sign-in page. */
  const signsIn = async (page, who, words = ["Nom d'utilisateur", 'Mot de passe', 'Se connecter']) => {
    await page.getByLabel(words[0]).fill(who.user.username);
    await page.getByLabel(words[1]).fill(who.password);
    await button(page, words[2]).click();
  };
  const fresh = async (options) => {
    const page = await (await browser.newContext({ locale: 'fr-CA', ...options })).newPage();
    page.on('response', (r) => { if (r.status() >= 400) console.log(`      ${r.status()} ${r.request().method()} ${r.url()}`); });
    await page.addInitScript(() => { window.print = () => window.dispatchEvent(new Event('afterprint')); });
    await page.goto(`${web}/login`);
    return page;
  };

  // 1. A manager shares the tablet, and chooses a PIN.
  const t = await fresh(TABLET);
  await signsIn(t, boss);
  await at(t, /^\/$/);
  await t.goto(`${web}/team`);
  check('before: no name to change at the top, as on any other screen', await visible(t.getByTestId('stations')) && await t.getByTestId('change-person').count() === 0);
  await button(t, 'Partager cette tablette').tap();
  await t.getByLabel('Son nom').fill('Tablette du bar');
  await button(t, 'Partager').tap();
  check('the tablet is shared, and the page says what comes next', await visible(t.getByText('Tablette du bar est partagée. Chacun choisit maintenant son NIP')) && await visible(t.getByTestId('station').getByText('Celle-ci')) && await button(t, 'Partager cette tablette').count() === 0);
  await shot(t, '1-shared');
  await t.goto(`${web}/account`);
  const pin = async (secret, a, b = a) => {
    await t.getByTestId('pin-form').getByLabel('Mot de passe actuel').fill(secret);
    await t.getByLabel('NIP (4 à 8 chiffres)').fill(a);
    await t.getByLabel('Le même NIP, une autre fois').fill(b);
    await button(t, 'Choisir ce NIP').tap();
  };
  await pin(password.boss, '1234');
  check('a PIN that everyone tries first is refused', await visible(t.getByText('Ce NIP se devine trop vite.')));
  await pin(password.boss, '8024', '8042');
  check('two that differ too', await visible(t.getByText('Les deux NIP ne sont pas pareils.')));
  await pin(password.boss, '8024');
  check('a good one', await visible(t.getByText('NIP choisi.')) && await visible(button(t, 'Retirer mon NIP')));

  // 2. The first time for someone else: their password, once.
  await t.getByTestId('change-person').first().tap();
  await at(t, /^\/login$/);
  check('« Qui sert ? »: the first names of those who have a PIN, and nothing else', await visible(t.getByRole('heading', { name: 'Qui sert ?' })) && await becomes(() => people(t), ['Patronne']) && !/patron-|caisse-|Essai/.test(await t.locator('[data-testid=who-serves]').innerText()));
  await button(t, 'Entrer avec un mot de passe').tap();
  await signsIn(t, cashier);
  check('with a password, on a shared tablet: one is offered a PIN at once', await at(t, /^\/account$/) && await visible(t.getByText('Cette tablette est partagée. Choisissez un NIP')));
  await pin(password.cashier, '735192');
  await visible(t.getByText('NIP choisi.'));

  // 3. She starts a sale, and someone else needs the tablet.
  await t.goto(`${web}/transactions/new`);
  await t.getByRole('button', { name: /^Poutine/ }).first().tap();
  await t.waitForTimeout(400);
  await t.getByTestId('change-person').first().tap();
  check('her name says that a sale waits for her', await becomes(() => people(t), ['Hélène vente commencée', 'Patronne']));
  await shot(t, '2-who');
  await person(t, 'Patronne').tap();
  check('a keypad, and how many digits are to type', await visible(t.getByRole('heading', { name: 'Le NIP de Patronne' })) && await t.getByTestId('dots').locator('span').count() === 4);
  await shot(t, '3-pin');
  await type(t, '8024');
  check('the last digit opens the session, no other button, on the page where she was', await at(t, /^\/account$/) && await visible(t.getByTestId('change-person').filter({ hasText: 'Patronne' })));
  await t.goto(`${web}/team`);
  check('with a PIN, an admin has the rights of a manager', await visible(t.getByTestId('team-person')) && await button(t, '+ Ajouter une personne').count() === 0);
  await t.goto(`${web}/transactions/new`);
  await t.getByRole('button', { name: /^Café/ }).first().waitFor();
  check('the sale that someone else started is not on her screen', await t.getByText('Sur la vente :').count() === 0);
  await t.getByRole('button', { name: /^Café/ }).first().tap();
  await t.getByRole('button', { name: /Émettre et imprimer/ }).last().tap();
  await at(t, /^\/transactions\/[0-9a-f-]{36}$/);
  await visible(t.getByText(/Document imprimé le/));

  // 4. The first one comes back.
  const start = Date.now();
  await t.getByTestId('change-person').first().tap();
  await person(t, 'Hélène').tap();
  await type(t, '735192');
  const back = await at(t, /^\/transactions\/new$/);
  const seconds = (Date.now() - start) / 1000;
  check('back on her page, with her sale, in a few seconds', back && await visible(t.getByText('Sur la vente :')) && seconds < 8, `${seconds.toFixed(1)} s`);
  await t.getByRole('button', { name: /Émettre et imprimer/ }).last().tap();
  await at(t, /^\/transactions\/[0-9a-f-]{36}$/);
  check('each sale left under the name of the one who made it', JSON.stringify(await sales()) === JSON.stringify([['Poutine', 'Hélène Roy'], ['Café', 'Patronne Essai']]), JSON.stringify(await sales()));
  const mine = new URL(t.url()).pathname;
  await visible(t.getByText(/Document imprimé le/));

  // 5. Wrong PINs.
  await t.getByTestId('change-person').first().tap();
  await person(t, 'Hélène').tap();
  await type(t, '735193');
  check('a wrong one: it is said, with what is left', await visible(t.getByText("Ce n'est pas ce NIP. Il reste 4 essais.")));
  for (let i = 0; i < 2; i++) { await type(t, '111222'); await visible(t.getByText(`Il reste ${3 - i} essais.`)); }
  await type(t, '111222');
  check('one try left', await visible(t.getByText("Il reste un essai.")));
  await type(t, '111222');
  check('five: the password is needed, and the page says why', await visible(t.getByTestId('why-password').getByText("Trop d'erreurs.")) && await visible(t.getByLabel('Mot de passe')));
  await button(t, 'Revenir aux prénoms').tap();
  check('the others go on; her name says what she needs', await becomes(() => people(t), ['Hélène mot de passe demandé', 'Patronne']));
  await person(t, 'Hélène').tap();
  await signsIn(t, cashier);
  check('her password opens her page, and gives her PIN back', await at(t, new RegExp(`^${mine}$`)));
  await t.getByTestId('change-person').first().tap();
  check('indeed', await becomes(() => people(t), ['Hélène', 'Patronne']));
  for (const d of '73519') await t.keyboard.press(d); // nobody is chosen yet: nothing happens
  await person(t, 'Hélène').tap();
  await t.keyboard.type('73511');
  await t.keyboard.press('Backspace');
  await t.keyboard.type('92');
  check('the keys of a keyboard work too', await at(t, new RegExp(`^${mine}$`)));

  // 6. Nobody touches it.
  await t.goto(`${web}/team`); // a cashier: nothing there
  const id = (await api('GET', '/stations', undefined, boss.accessToken))[0].id;
  await api('PUT', `/stations/${id}`, { lockMinutes: 1 }, boss.accessToken);
  await t.getByTestId('change-person').first().tap();
  await person(t, 'Hélène').waitFor(); // the page reads what the manager changed from another browser
  await person(t, 'Hélène').tap();
  await type(t, '735192');
  await at(t, /^\/team$/);
  await t.clock.install();
  await t.goto(`${web}/transactions?type=SALES`);
  await t.getByRole('heading', { name: 'Transactions' }).first().waitFor();
  /** In small steps: what the page asks for meanwhile gets its answer. */
  const idle = async (seconds) => { for (let s = 0; s < seconds && !t.url().endsWith('/login'); s += 5) { await t.clock.runFor(5_000); await new Promise((r) => { setTimeout(r, 60); }); } };
  await idle(40);
  await t.mouse.wheel(0, 50);
  await idle(40);
  check('someone who reads and scrolls is left alone', new URL(t.url()).pathname === '/transactions');
  await idle(70);
  check('a minute without a touch: « Qui sert ? »', await at(t, /^\/login$/) && await visible(person(t, 'Hélène')));
  await person(t, 'Hélène').tap();
  await type(t, '735192');
  check('and she finds her page again, with its filter', await at(t, /^\/transactions$/) && new URL(t.url()).search === '?type=SALES');
  const order = t.getByRole('link', { name: '+ Nouvelle transaction' });
  await order.waitFor();
  await t.clock.setSystemTime(await t.evaluate(() => Date.now() + 10 * 60_000)); // the tablet slept: its timers too
  await order.tap();
  check('a tablet that slept: the first touch leads to « Qui sert ? », not to the page of the person before', await at(t, /^\/login$/) && await visible(person(t, 'Hélène')) && await t.evaluate(() => localStorage.getItem('takatak_token')) === null);
  await person(t, 'Hélène').tap();
  await type(t, '735192');
  await at(t, /^\/transactions$/);
  check('every screen fits the tablet', await fits(t));

  // 7. On a small phone, in English.
  const p = await fresh({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, locale: 'en-CA' });
  const own = await api('POST', '/stations', { name: 'Téléphone' }, boss.accessToken);
  await p.evaluate((s) => { localStorage.setItem('takatak_station', JSON.stringify({ id: s.id, name: s.name, secret: s.secret, lockMinutes: 5 })); }, own);
  await p.reload();
  await person(p, 'Patronne').tap();
  await type(p, '8024');
  await at(p, /^\/$/);
  check('on a phone, the name, the menu and the languages fit', await visible(p.getByTestId('change-person')) && await fits(p));
  await shot(p, '4-phone');
  await p.getByTestId('change-person').first().tap();
  check('in English too', await visible(p.getByRole('heading', { name: 'Who is serving?' })) && await fits(p));
  await person(p, 'Hélène').tap();
  await shot(p, '5-phone-pin');
  check('the keypad fits a phone without scrolling', await p.evaluate(() => { const k = [...document.querySelectorAll('button')].filter((b) => /^\d$/.test(b.textContent)).at(-1).getBoundingClientRect(); return k.bottom <= innerHeight; }));
  await p.goto(`${web}/`);
  check('its home address leads to the names, not to the page of a visitor', await at(p, /^\/login$/) && await visible(p.getByTestId('person')));

  // 8. The manager takes it back, from the office.
  const office = await signedIn(browser, boss);
  await office.goto(`${web}/team`);
  await office.getByRole('button', { name: 'Ne plus partager (Tablette du bar)' }).click();
  await office.getByRole('button', { name: 'Oui, ne plus la partager' }).click();
  check('from the office: the tablet is no longer shared', await visible(office.getByText("Tablette du bar n'est plus partagée.")));
  await t.goto(`${web}/transactions`);
  check('on it, the session has ended, and the page says why', await at(t, /^\/login$/) && await visible(t.getByText("Cette tablette n'est plus partagée. Entrez avec votre mot de passe.")) && await t.getByTestId('person').count() === 0);
  await shot(t, '6-no-longer');
  await t.reload();
  check('from then on, it is a browser like any other', await visible(t.getByLabel('Mot de passe')) && await t.getByText('Revenir aux prénoms').count() === 0);
  const log = (await api('GET', '/operators/audit?take=100', undefined, boss.accessToken)).entries.map((e) => e.action);
  check('the activity log says who did what', ['stationAdded', 'stationRemoved', 'pinChosen'].every((a) => log.includes(a)));
});
