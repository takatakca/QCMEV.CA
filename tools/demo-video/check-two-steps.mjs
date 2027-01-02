#!/usr/bin/env node
/**
 * Browser check of the two-step sign-in (backend/src/auth/two-steps.ts), against a running stack in SIMULATOR mode: turned on in
 * « Mon compte » with an authenticator application, asked for at the next sign-in, a browser that is trusted, recovery codes, too
 * many wrong codes, and the ways back in for someone who lost their telephone.
 *
 *   node tools/demo-video/check-two-steps.mjs <demo.json with {"web"}> [<screenshots dir>]     (needs the jsqr package)
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { api, authenticator, becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const jsqr = fs.readFileSync(createRequire(import.meta.url).resolve('jsqr'), 'utf8');
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const WORDS = {
  'fr-CA': { user: "Nom d'utilisateur", password: 'Mot de passe', submit: 'Se connecter', code: 'Code de votre application', remember: 'Ne plus le demander sur cet appareil pendant 30 jours' },
  'en-CA': { user: 'Username', password: 'Password', submit: 'Sign in', code: 'Code from your app', remember: 'Do not ask again on this device for 30 days' },
  es: { user: 'Nombre de usuario', password: 'Contraseña', submit: 'Iniciar sesión', code: 'Código de su aplicación', remember: 'No volver a pedirlo en este dispositivo durante 30 días' },
};

await main(async (browser) => {
  const { boss, cashier } = await restaurant('Deux étapes');
  const button = (p, name) => p.getByRole('button', { name, exact: true });
  const fits = (p) => p.evaluate(() => [...document.querySelectorAll('body *')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1; }));
  const fresh = async (options = {}) => {
    const p = await (await browser.newContext({ locale: 'fr-CA', ...options })).newPage();
    p.words = WORDS[options.locale ?? 'fr-CA'];
    return p;
  };
  const signIn = async (p, username, password) => {
    await p.goto(`${web}/login`);
    await p.getByLabel(p.words.user).fill(username);
    await p.getByLabel(p.words.password, { exact: true }).fill(password);
    await submit(p);
  };
  /** One person signs in ten times here: waits when the limit of a minute is reached. */
  const submit = async (p) => {
    for (let i = 0; i < 8; i++) {
      const [answer] = await Promise.all([p.waitForResponse((r) => r.url().endsWith('/api/auth/login')), button(p, p.words.submit).click()]);
      if (answer.status() !== 429) return;
      await p.waitForTimeout(10_000);
    }
  };
  const code = (p) => p.locator('#login-code');
  const give = async (p, value) => { await code(p).fill(value); await code(p).press('Enter'); };
  const home = (p) => p.waitForURL((u) => u.pathname === '/', { timeout: 15_000 }).then(() => true, () => false);
  const said = (p, text) => visible(p.getByRole('alert').filter({ hasText: text }));
  const session = (p) => p.evaluate(() => localStorage.getItem('takatak_token'));

  // 1. Turned on, in « Mon compte ».
  const a = await signedIn(browser, boss);
  await a.goto(`${web}/account`);
  const section = a.getByTestId('two-steps');
  check('« Mon compte » offers it, and says why an administrator should', await visible(section.getByText("Un mot de passe volé n'ouvre plus rien. Conseillée aux administrateurs")));
  await section.getByRole('button', { name: 'Activer' }).click();
  await a.locator('#two-password').fill('pas le bon mot de passe');
  await button(a, 'Continuer').click();
  check('the password is asked again, and a wrong one shows nothing', await said(a, "Le mot de passe actuel n'est pas le bon.") && await a.getByTestId('two-key').count() === 0);
  await a.locator('#two-password').fill(boss.password);
  await button(a, 'Continuer').click();
  const key = plain(await a.getByTestId('two-key').innerText());
  await a.addScriptTag({ content: jsqr });
  const read = await a.evaluate(async () => {
    const image = document.querySelector('[data-testid=two-steps] img');
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
    const pen = canvas.getContext('2d');
    pen.drawImage(image, 0, 0);
    const { data, width, height } = pen.getImageData(0, 0, canvas.width, canvas.height);
    return window.jsQR(data, width, height)?.data;
  });
  const uri = new URL(read);
  check('the QR code says whose code it is, and holds the key that is written under it', uri.protocol === 'otpauth:' && decodeURIComponent(uri.pathname) === `/Takatak MEV:${boss.user.username}` && uri.searchParams.get('secret') === key.replace(/ /g, ''), read.replace(/secret=\w+/, 'secret=…'));
  await shot(a, '1-scan');
  const app = authenticator(key);
  await a.locator('#two-code').fill(app.wrong());
  await section.getByRole('button', { name: 'Activer' }).click();
  check('a wrong code: nothing is turned on, and one tries again', await said(a, "Ce n'est pas le bon code") && await a.getByTestId('two-key').isVisible());
  const first = await app.code();
  await a.locator('#two-code').fill(`${first.slice(0, 3)} ${first.slice(3)}`);
  await section.getByRole('button', { name: 'Activer' }).click();
  const list = a.getByTestId('recovery-codes').getByRole('listitem');
  await list.first().waitFor();
  const recovery = await list.allInnerTexts();
  check('the right one: ten recovery codes', recovery.length === 10 && recovery.every((c) => /^[a-z2-9]{5}-[a-z2-9]{5}$/.test(c)));
  await shot(a, '2-codes');
  const [file] = await Promise.all([a.waitForEvent('download'), button(a, 'Télécharger').click()]);
  check('they can be kept in a file', file.suggestedFilename() === 'takatak-mev-codes.txt' && (await fs.promises.readFile(await file.path(), 'utf8')).split('\n').filter((l) => recovery.includes(l)).length === 10);
  await button(a, 'Je les ai gardés').click();
  check('then they are shown no more; the page says since when, and how many are left', await visible(section.getByText(/Activée depuis le .+ 20\d\d\. Codes de secours qui restent : 10\./)) && !(await section.innerText()).includes(recovery[0]));

  // 2. At the next sign-in, on a phone.
  const p = await fresh(PHONE);
  await signIn(p, boss.user.username, boss.password);
  check('the password is right, and nothing is open yet: a code is asked, and the field is ready', await visible(p.getByLabel(p.words.code)) && await becomes(() => p.evaluate(() => document.activeElement?.id), 'login-code') && await session(p) === null);
  check('on a phone: digits, filled by the telephone when it can, and nothing wider than the screen', await code(p).getAttribute('inputmode') === 'numeric' && await code(p).getAttribute('autocomplete') === 'one-time-code' && await fits(p));
  await shot(p, '3-code');
  await give(p, first);
  check('the code that was used already is refused', await said(p, "Ce n'est pas le bon code") && await session(p) === null);
  await give(p, await app.code());
  check('the next one opens the dashboard', await home(p) && await session(p) !== null && await p.evaluate(() => localStorage.getItem('takatak_trusted')) === null);

  // 3. « Ne plus le demander sur cet appareil ».
  const t = await fresh();
  await signIn(t, boss.user.username, boss.password);
  await t.getByLabel(t.words.remember).check();
  await give(t, await app.code());
  await home(t);
  await t.evaluate(() => { localStorage.removeItem('takatak_token'); localStorage.removeItem('takatak_user'); });
  await signIn(t, boss.user.username, boss.password);
  check('on a browser that one trusts, the password is enough the next time', await home(t) && await session(t) !== null);
  const other = await fresh();
  await signIn(other, boss.user.username, boss.password);
  check('on any other, the code is still asked', await visible(code(other)) && await session(other) === null);

  // 4. Without the telephone.
  await button(other, "Je n'ai pas mon téléphone").click();
  check('without it: a recovery code is asked instead, and the page says what to do with none left', await visible(other.getByLabel('Un de vos codes de secours')) && await visible(other.getByText('Un administrateur de votre entreprise vous donne un mot de passe temporaire')) && await code(other).getAttribute('inputmode') === 'text' && await other.evaluate(() => document.activeElement?.id) === 'login-code');
  await shot(other, '4-without');
  await give(other, recovery[2].toUpperCase());
  check('a recovery code opens the dashboard', await home(other));
  await signIn(other, boss.user.username, boss.password);
  await give(other, recovery[2]);
  check('once', await said(other, "Ce code de secours n'est pas le bon, ou il a déjà servi."));
  await a.goto(`${web}/account`);
  check('« Mon compte » says how many are left', await visible(section.getByText('Codes de secours qui restent : 9.')));

  // 5. Someone who knows the password and guesses.
  for (let i = 0; i < 4; i++) { await give(other, app.wrong()); await becomes(() => code(other).inputValue(), ''); }
  await give(other, app.wrong());
  check('after too many wrong codes, one waits', await said(other, "Trop d'erreurs. Attendez 15 minutes, ou écrivez un code de secours."));
  await give(other, await app.code());
  await becomes(() => code(other).inputValue(), '');
  check('even with the right one', await said(other, "Trop d'erreurs.") && new URL(other.url()).pathname === '/login');
  await give(other, recovery[3]);
  check('but a recovery code still opens: nobody can keep someone out', await home(other));

  // 6. New codes, then turned off.
  await section.getByRole('button', { name: 'Nouveaux codes de secours' }).click();
  await a.locator('#two-password').fill(boss.password);
  await section.getByRole('button', { name: 'Nouveaux codes de secours' }).click();
  await list.first().waitFor();
  const renewed = await list.allInnerTexts();
  check('new recovery codes: ten, all different from the first ones', renewed.length === 10 && !renewed.some((c) => recovery.includes(c)));
  await button(a, 'Je les ai gardés').click();
  await signIn(other, boss.user.username, boss.password);
  await give(other, recovery[4]);
  check('the older ones no longer work', await said(other, "Ce code de secours n'est pas le bon"));

  // 7. A cashier whose telephone is lost: a temporary password.
  const on = await api('POST', '/auth/two-steps', { currentPassword: cashier.password }, cashier.accessToken);
  await api('PUT', '/auth/two-steps', { ticket: on.ticket, code: await authenticator(on.secret).code() }, cashier.accessToken);
  await a.goto(`${web}/team`);
  const person = (name) => a.getByTestId('team-person').filter({ hasText: name });
  check('« Équipe » says who has it', await visible(person('Hélène').getByText('Deux étapes')) && await visible(person('Patronne').getByText('Deux étapes')));
  await shot(a, '5-team');
  await api('PUT', `/operators/users/${cashier.user.id}/password`, { password: `${cashier.password}-T` }, boss.accessToken);
  const c = await fresh(PHONE);
  await signIn(c, cashier.user.username, `${cashier.password}-T`);
  check('a temporary password opens without a code', await c.waitForURL((u) => u.pathname === '/account', { timeout: 15_000 }).then(() => true, () => false) && await visible(c.getByText('Choisissez votre mot de passe')));
  await a.reload();
  check('and the team no longer shows it', await visible(person('Hélène')) && await person('Hélène').getByText('Deux étapes').count() === 0);

  // 8. On a tablet that several people share: nobody makes it forget the code.
  const station = await api('POST', '/stations', { name: 'Tablette du bar' }, boss.accessToken);
  const s = await fresh();
  await s.addInitScript((v) => localStorage.setItem('takatak_station', v), JSON.stringify({ id: station.id, name: station.name, secret: station.secret, lockMinutes: station.lockMinutes }));
  await s.goto(`${web}/login`);
  await button(s, 'Entrer avec un mot de passe').click();
  await s.getByLabel(s.words.user).fill(boss.user.username);
  await s.getByLabel(s.words.password, { exact: true }).fill(boss.password);
  await submit(s);
  check('on a shared tablet, the code is asked each time', await visible(code(s)) && await s.getByLabel(s.words.remember).count() === 0);

  // 9. The other languages; then turned off, and the journal.
  for (const locale of ['en-CA', 'es']) {
    const l = await fresh({ ...PHONE, locale });
    await signIn(l, boss.user.username, boss.password);
    check(`the same step (${locale})`, await visible(l.getByLabel(l.words.code)) && await visible(l.getByLabel(l.words.remember)) && await fits(l));
  }
  await a.goto(`${web}/account`);
  await section.getByRole('button', { name: 'Désactiver' }).click();
  await a.locator('#two-password').fill(boss.password);
  await section.getByRole('button', { name: 'Désactiver' }).click();
  check('turned off: the page offers it again', await visible(section.getByRole('button', { name: 'Activer' })));
  await signIn(other, boss.user.username, boss.password);
  check('and the password alone opens, as before', await home(other));
  await a.goto(`${web}/activity`);
  const journal = a.locator('main');
  check('the journal says it all', (await Promise.all(['Vérification en deux étapes activée', 'Entrée avec un code de secours', 'Nouveaux codes de secours', 'Vérification en deux étapes désactivée'].map((w) => visible(journal.getByText(w))))).every(Boolean));
  await shot(a, '6-journal');
});
