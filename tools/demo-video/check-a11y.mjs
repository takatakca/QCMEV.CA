#!/usr/bin/env node
/**
 * Everyone can use the site: every page of frontend/src/pages, on a computer and on a phone, and what opens on it, against the
 * rules of axe-core (WCAG 2.2 A and AA, and its good practices); then the keyboard alone: a way past the menu, and what is
 * chosen always shows. A page added to the site and not to this list fails the check.
 *
 *   node tools/demo-video/check-a11y.mjs <demo.json with {"web": "..."}> [<screenshots dir>]     (needs the axe-core package)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { api, authenticator, check, main, restaurant, run, shot, signedIn, visible, web } from './lib.mjs';

const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const SIZES = { computer: { viewport: { width: 1280, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } };

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/src/pages');
const routes = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.tsx') && !path.basename(f).startsWith('_'))
  .map((f) => `/${f.slice(0, -4)}`.replace(/\/index$/, '') || '/').sort();

await main(async (browser) => {
  const { boss, device, sell } = await restaurant('Pour tous');
  const call = (method, p, body) => api(method, p, body, boss.accessToken);
  const order = () => call('POST', '/transactions', { deviceId: device.id, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 1295, tax: 'FP' }, { description: 'Bière', quantity: '3', unitPriceCents: 750, tax: 'FP' }], paymentMode: 'AUC', documentKind: 'ADDITION', printFormat: 'NON', serviceType: 'TBL', tableNumber: '5', numberOfCovers: 3 });
  await call('POST', '/menu', { items: [{ name: 'Poutine', unitPriceCents: 1295, category: 'Plats' }, { name: 'Bière', unitPriceCents: 750, category: 'Boissons' }] });
  const open = await order();
  const table = await order();
  const first = await call('POST', `/transactions/${table.id}/split`, { customers: 2, items: table.items.map((i) => ({ id: i.id, to: Array.from({ length: Number(i.quantity) }, () => [1, 2]) })), printFormat: 'PAP' });
  const sale = await sell('Café', 300);
  const sent = await sell('Dessert', 800, boss, { printFormat: 'ELE' });
  const large = await sell('Souper de groupe', 60000);
  const shift = await call('GET', `/closings/current?deviceId=${device.id}`);
  const closing = await call('POST', '/closings', { deviceId: device.id, from: shift.from, upTo: shift.upTo, floatCents: 10000, countedCents: 11000, paidOutCents: 0, leftCents: 10000 });
  const station = await call('POST', '/stations', { name: 'Tablette du bar' });
  const newcomer = { username: `tout-neuf-${run}`, password: boss.password };
  await api('POST', '/operators/register', { name: `Restaurant Tout neuf ${run} (données fictives)`, neq: String(Date.now()).slice(-10).replace(/^0/, '1'), noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001', adminUsername: newcomer.username, adminPassword: newcomer.password, adminFirstName: 'Patronne', adminLastName: 'Essai' });
  const fresh = await api('POST', '/auth/login', newcomer);
  await call('PUT', '/auth/pin', { currentPassword: boss.password, pin: '8024' });
  const careful = { username: `prudente-${run}`, password: boss.password };
  await call('POST', '/operators/users', { ...careful, firstName: 'Prudence', lastName: 'Essai' });
  const { accessToken } = await api('PUT', '/auth/password', { currentPassword: careful.password, newPassword: (careful.password += '-3') }, (await api('POST', '/auth/login', { ...careful, password: boss.password })).accessToken);
  const two = await api('POST', '/auth/two-steps', { currentPassword: careful.password }, accessToken);
  await api('PUT', '/auth/two-steps', { ticket: two.ticket, code: await authenticator(two.secret).code() }, accessToken);

  const press = (name) => (p) => p.getByRole('button', { name, exact: true }).first().click();
  const choose = (label, value) => (p) => p.getByLabel(label).selectOption(value);
  /** An address of each page, and what opens on it: [what, how], one after the other. */
  const SIGNED_IN = {
    '/': [`/`],
    '/transactions': ['/transactions'],
    '/transactions/new': ['/transactions/new', ['another line', press('+ Ajouter')], ['paid in cash', choose('Mode de paiement', 'CASH')], ['at a table', choose('Service', 'TBL')], ['a discount, a service charge, a package', async (p) => { await p.locator('#item-0-description').fill('Articles divers'); await p.locator('#item-0-price').fill('3'); for (const b of ['+ Rabais', '+ Frais de service', '+ Forfait']) await press(b)(p); await p.getByLabel('Montant du rabais').fill('5'); await choose('En pourcentage ou en dollars', '$')(p); }], ['a detail that is too long, and a contract', async (p) => { await press('+ Précisions')(p); await p.getByLabel('Sous l’article, une par ligne').fill('x'.repeat(91)); await press('+ Contrat')(p); }]],
    '/transactions/scan': ['/transactions/scan', ['the camera', (p) => p.waitForFunction(() => document.querySelector('video')?.videoWidth > 0)], ['the code of something else', async (p) => { await p.evaluate(() => { for (const c of 'https://exemple.ca/une-page-de-plus-de-quarante-signes') window.dispatchEvent(new KeyboardEvent('keydown', { key: c })); }); await p.getByTestId('scan-said').waitFor(); }]],
    '/transactions/[id]': [`/transactions/${sale.id}`, ['a refund', press('Note de crédit')]],
    '/transactions/[id] (electronic)': [`/transactions/${sent.id}`],
    '/transactions/[id] (an addition)': [`/transactions/${open.id}`, ['left without paying', press('Client parti sans payer')], ['cancelled', async (p) => { await press('Revenir')(p); await press("Annuler l'addition")(p); await p.getByLabel("Raison de l'annulation").fill('divers'); }]],
    '/transactions/[id] (a large sale)': [`/transactions/${large.id}`, ['the name of a company', press('Document complémentaire')]],
    '/transactions/[id]/revise': [`/transactions/${open.id}/revise`],
    '/transactions/[id]/correct': [`/transactions/${sale.id}/correct`],
    '/transactions/[id]/split': [`/transactions/${open.id}/split`, ['shared', async (p) => { await p.getByTestId('unit').first().click(); await p.getByTestId('customer').nth(1).click(); await p.getByTestId('unit').first().click(); }]],
    '/transactions/[id]/bills': [`/transactions/${first.id}/bills`],
    '/transactions/[id]/move': [`/transactions/${open.id}/move`, ['another addition', (p) => p.getByTestId('other').first().click()], ['an item that goes', (p) => p.getByTestId('unit').first().click()]],
    '/menu': ['/menu', ['one more item', press('+ Ajouter un article')], ['a name that does not say what is served', (p) => p.getByLabel('Nom, comme sur la facture').fill('Menu du jour n° 1')], ['a drink that is included', (p) => p.getByLabel('Boissons comprises').fill('1')], ['a pasted list', async (p) => { await press('Annuler')(p); await press('Coller une liste')(p); await p.getByTestId('menu-paste').locator('textarea').fill('Plats\nTourtière 14,50\nsans prix ni rien 12,x'); }]],
    '/menu/history': ['/menu/history', ['nothing of this name', (p) => p.getByLabel('Chercher un article').fill('zzz')]],
    '/closings': ['/closings', ['the questions of this page', press("Besoin d'aide ?")], ['an answer', (p) => p.getByRole('button', { name: 'Comment fermer la caisse à la fin du service ?' }).click()]],
    '/closings/[id]': [`/closings/${closing.id}`],
    '/devices': ['/devices', ['a new device', press('+ Enregistrer un appareil')]],
    '/reports/sales': ['/reports/sales?periode=week', ['the detail of a column', async (p) => { await p.getByTestId('columns').first().focus(); await p.keyboard.press('End'); }], ['its figures', (p) => p.getByText('Voir les chiffres').first().click()], ['chosen dates', choose('Période', 'custom')], ['a day without a sale', async (p) => { await choose('Période', 'yesterday')(p); await p.getByText('Aucune vente pendant cette période.').waitFor(); }]],
    '/reports/book': ['/reports/book', ['a line a month', choose('Période', 'custom')], ['a period without a sale', async (p) => { await choose('Période', 'last-year')(p); await p.getByText('Aucune vente pendant cette période.').waitFor(); }]],
    '/reports/user-report': ['/reports/user-report'],
    '/team': ['/team', ['a new person', press('+ Ajouter une personne')], ['a tablet no longer shared', press('Ne plus partager (Tablette du bar)')]],
    '/activity': ['/activity'],
    '/settings': ['/settings'],
    '/account': ['/account', ['two steps: the password again', async (p) => { await p.getByTestId('two-steps').getByRole('button', { name: 'Activer' }).click(); }], ['the code to scan', async (p) => { await p.locator('#two-password').fill(boss.password); await press('Continuer')(p); await p.getByTestId('two-key').waitFor(); }], ['the menu of a phone', async (p) => { const b = p.getByRole('button', { name: 'Ouvrir le menu' }); if (await b.isVisible()) await b.click(); }]],
  };
  const PUBLIC = {
    '/ (a visitor)': ['/', ['the help', press("Besoin d'aide ?")]],
    '/login': ['/login', ['the offer to sign up', (p) => p.getByTestId('signup-popup').waitFor({ timeout: 30_000 })]],
    '/login (two steps)': ['/login', ['the code', async (p) => { await p.getByTestId('signup-popup').getByRole('button', { name: "J'ai déjà un accès" }).click(); await p.locator('#login-username').fill(careful.username); await p.locator('#login-password').fill(careful.password); await press('Se connecter')(p); await p.getByTestId('login-code').waitFor(); }], ['without the telephone', press("Je n'ai pas mon téléphone")]],
    '/register': ['/register', ['empty fields', (p) => p.locator('form button[type=submit]').click()]],
    '/aide': ['/aide', ['an answer', press('Comment servir une table, de la commande au paiement ?')], ['a word that is nowhere', (p) => p.getByLabel('Chercher dans l’aide').fill('zzz')]],
    '/confidentialite': ['/confidentialite'],
    '/404': ['/nulle-part'],
    '/500': ['/500'],
  };
  const FRESH = { '/ (a new restaurant)': ['/'] };
  /** A tablet that several people share: their first names, a PIN, then the pages with the button that changes person. */
  const type = (digits) => async (p) => { for (const d of digits) await press(d)(p); };
  const SHARED = {
    '/login (a shared tablet)': ['/login',
      ['a PIN to type', (p) => p.getByTestId('person').first().click()],
      ['a wrong one', async (p) => { await type('1122')(p); await p.getByRole('alert').filter({ hasText: 'essais' }).waitFor(); }],
      ['the dashboard, with the name of who is there', async (p) => { await type('8024')(p); await p.waitForURL((u) => u.pathname === '/'); await p.waitForLoadState('networkidle'); }]],
  };
  const asShared = async (options) => {
    const p = await (await browser.newContext({ locale: 'fr-CA', reducedMotion: 'reduce', ...options })).newPage();
    await p.addInitScript((s) => localStorage.setItem('takatak_station', s), JSON.stringify({ id: station.id, name: station.name, secret: station.secret, lockMinutes: station.lockMinutes }));
    return p;
  };
  const known = new Set([...Object.keys(SIGNED_IN), ...Object.keys(PUBLIC)].map((r) => r.replace(/ \(.*/, '')));
  check('every page of the site is in this check', routes.every((r) => known.has(r)), routes.filter((r) => !known.has(r)).join(', '));

  /** The Food Hub part of the Devices page is left out: it is not ours to change for now. */
  const faults = (p) => p.evaluate(async () => (await window.axe.run({ exclude: [['[data-testid="food-hub"]']] }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] })).violations
    .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} (${(n.any[0] ?? n.all[0] ?? n.none[0])?.message ?? ''})`).join(' | ')}`));

  for (const [size, options] of Object.entries(SIZES)) {
    for (const [pages, context] of [[SIGNED_IN, () => signedIn(browser, boss, { ...options, reducedMotion: 'reduce' })], [FRESH, () => signedIn(browser, fresh, { ...options, reducedMotion: 'reduce' })], [PUBLIC, async () => (await browser.newContext({ locale: 'fr-CA', reducedMotion: 'reduce', ...options })).newPage()], [SHARED, () => asShared(options)]]) {
      const p = await context();
      await p.addInitScript(() => { window.print = () => undefined; });
      for (const [name, [url, ...opens]] of Object.entries(pages)) {
        await p.goto(web + url, { waitUntil: 'networkidle' });
        await p.addScriptTag({ content: axe });
        const found = [];
        const look = async (when) => { const f = await faults(p); if (f.length) { found.push(...f.map((x) => `[${when}] ${x}`)); await shot(p, `${size}-${name.replace(/\W+/g, '-')}-${when.replace(/\W+/g, '-')}`); } };
        await look('as it opens');
        for (const [what, how] of opens) {
          await how(p);
          await look(what);
        }
        check(`${size}, ${name}${opens.length ? ` (${opens.map(([what]) => what).join(', ')})` : ''}`, !found.length, found.join('\n      '));
      }
      await p.context().close();
    }
  }

  // The keyboard alone: past the menu in one key, then each thing it reaches shows that it is the one.
  const reaches = async (k, name, least = 6) => {
    await k.evaluate(() => document.activeElement?.blur());
    const hidden = await k.evaluate(() => { window.look = (e) => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth, s.boxShadow, s.borderColor].join(); }; return []; });
    let reached = 0;
    for (; reached < 70; reached++) {
      await k.keyboard.press('Tab');
      const unseen = await k.evaluate(() => {
        const [before, now] = [window.last, document.activeElement];
        const same = before?.e.isConnected && window.look(before.e) === before.style ? (before.e.getAttribute('aria-label') ?? before.e.innerText ?? before.e.id).slice(0, 40) : null;
        window.last = now && now !== document.body ? { e: now, style: window.look(now) } : undefined;
        return { same, end: !window.last };
      });
      if (unseen.same !== null) hidden.push(unseen.same);
      if (unseen.end) break;
    }
    check(`with the keyboard, ${name}: what is chosen always shows (${reached} stops)`, reached >= least && !hidden.length, hidden.join(' | '));
  };
  const k = await signedIn(browser, boss, SIZES.computer);
  for (const url of ['/', '/transactions', '/transactions/new', '/transactions/scan', `/transactions/${sale.id}`, `/transactions/${open.id}/split`, `/transactions/${open.id}/move`, '/menu', '/devices', '/reports/sales', '/reports/book', '/team', '/settings', '/account']) {
    await k.goto(web + url, { waitUntil: 'networkidle' });
    await reaches(k, url.replace(/[0-9a-f-]{36}/, '[id]'));
  }
  const tablet = await asShared(SIZES.computer);
  await tablet.goto(`${web}/login`, { waitUntil: 'networkidle' });
  await reaches(tablet, 'the names on a shared tablet', 3); // from the title on: a name, the password, the help
  await tablet.getByTestId('person').first().click();
  await reaches(tablet, 'the keypad of a PIN');
  await k.goto(`${web}/transactions`, { waitUntil: 'networkidle' });
  await k.keyboard.press('Tab');
  const skip = k.getByRole('link', { name: 'Aller au contenu' });
  const seen = await visible(skip) && await skip.evaluate((e) => e === document.activeElement && e.getBoundingClientRect().width > 50);
  await shot(k, 'skip');
  await k.keyboard.press('Enter');
  check('the first key offers to go past the menu, and it does', seen && await k.evaluate(() => document.activeElement?.id === 'page'));
  await k.keyboard.press('Tab');
  check('the next one is in the page', await k.evaluate(() => !!document.activeElement?.closest('[data-page]')));

  await k.getByRole('button', { name: 'en', exact: false }).first().click();
  const [frame, work] = await k.evaluate(() => [document.documentElement.lang, document.getElementById('page').lang]);
  await k.goto(`${web}/team`, { waitUntil: 'networkidle' });
  check('in English, a screen that stays in French says so to a screen reader; a translated one does not', frame === 'en-CA' && work === 'fr-CA' && await k.evaluate(() => document.getElementById('page').lang) === '');
}, { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }); // a camera, for « Numériser une facture »
