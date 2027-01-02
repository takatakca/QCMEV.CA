#!/usr/bin/env node
/**
 * Browser check of the public site, against a running stack (SIMULATOR): the home page of a visitor (what it says, the register to
 * try, every size and language), the dashboard at the same address for who is signed in, pages that do not exist, and what search
 * engines, shared links and the home screen of a tablet read.
 *
 *   node tools/demo-video/check-home.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import { becomes, check, main, plain, restaurant, shot, signedIn, visible, web } from './lib.mjs';

const SITE = 'https://qcmev.ca';
const size = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)];

await main(async (browser) => {
  const open = async (locale, options = {}) => {
    const context = await browser.newContext({ locale, viewport: { width: 1280, height: 900 }, ...options });
    const page = await context.newPage();
    page.elsewhere = new Set();
    page.wrong = [];
    page.on('request', (r) => { if (!r.url().startsWith(web) && !/^(data|blob):/.test(r.url())) page.elsewhere.add(new URL(r.url()).origin); });
    page.on('response', (r) => { if (r.status() >= 400) page.wrong.push(`${r.status()} ${r.url()}`); });
    page.on('pageerror', (e) => page.wrong.push(e.message));
    return page;
  };
  const get = async (path) => { const r = await fetch(`${web}${path}`); return { status: r.status, type: r.headers.get('content-type') ?? '', body: Buffer.from(await r.arrayBuffer()) }; };

  // 1. Before any script: what a search engine, or a link pasted somewhere, reads.
  const html = plain((await get('/')).body.toString('utf8'));
  const meta = (name) => new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`).exec(html)?.[1];
  check('the served page is the home page, in French', /<html[^>]*lang="fr-CA"/.test(html) && /<h1[^>]*>Une caisse faite pour la facturation obligatoire<\/h1>/.test(html));
  check('its first lines say that it is not certified', html.includes('Pas encore certifiée par Revenu Québec.') && /pas encore certifiée/.test(meta('description')) && /pas encore certifiée/.test(meta('og:description')));
  check('it may be listed, under one address', !/name="robots"/.test(html) && html.includes(`<link rel="canonical" href="${SITE}/"`) && meta('og:url') === `${SITE}/` && meta('og:image') === `${SITE}/partage.png`);

  // 2. A visitor, on a computer.
  const p = await open('fr-CA');
  await p.goto(web);
  await p.getByTestId('demo').waitFor();
  check('a visitor stays at the address of the site', new URL(p.url()).pathname === '/' && (await p.title()).startsWith('Takatak MEV'), await p.title());
  const invoice = async () => plain(await p.getByTestId('sample').innerText());
  const item = (name) => p.getByTestId('menu-item').filter({ hasText: name });
  check('the sample invoice adds up', /TOTAL : +32,65 \$/.test(await invoice()) && (await invoice()).includes('Casse-croûte Exemple'));
  await item('Cheeseburger').click();
  await item('Cheeseburger').focus();
  await p.keyboard.press('Enter');
  check('an item touched goes on the invoice, by mouse or keyboard', /2 x Cheeseburger +18,50 \$ FP/.test(await invoice()) && /TOTAL : +53,93 \$/.test(await invoice()), /TOTAL.*/.exec(await invoice())?.[0]);
  check('its new total is announced', plain(await p.getByTestId('demo-total').innerText()) === 'Total de la facture : 53,93 $');
  await shot(p, '1-computer');
  await p.getByRole('button', { name: 'Recommencer' }).click();
  check('and it starts over', /TOTAL : +32,65 \$/.test(await invoice()) && !(await invoice()).includes('Cheeseburger'));
  const pictures = await p.locator('ol img').evaluateAll(async (all) => Promise.all(all.map(async (i) => { i.loading = 'eager'; await i.decode(); return { alt: i.alt.length > 20, ratio: Math.abs(i.naturalWidth / i.naturalHeight - i.width / i.height) < 0.02 }; })));
  check('the five pictures are there, described, at their own shape', pictures.length === 5 && pictures.every((i) => i.alt && i.ratio), JSON.stringify(pictures));
  await p.getByTestId('not-certified').getByRole('link').click();
  check('the line about certification leads to where it stands', await becomes(() => p.getByRole('heading', { name: 'Où en est la certification' }).evaluate((e) => { const r = e.getBoundingClientRect(); return r.top > 40 && r.top < innerHeight; }), true));
  const official = await p.getByRole('link', { name: 'systèmes certifiés par Revenu Québec' }).getAttribute('href');
  check('and to the official list', new URL(official).host === 'www.revenuquebec.ca');
  await p.getByText('Et si Internet coupe ?').click();
  check('a question opens', await visible(p.getByText('Sans Internet, la caisse ne peut pas faire de facture.', { exact: false })));
  const levels = await p.locator('h1, h2, h3').evaluateAll((all) => all.map((h) => Number(h.tagName[1])));
  check('one title, and headings in order', levels.filter((n) => n === 1).length === 1 && levels.every((n, i) => i === 0 || n <= levels[i - 1] + 1), levels.join(' '));
  check('nothing is asked from anyone else, nothing is missing', p.elsewhere.size === 0 && p.wrong.length === 0, [...p.elsewhere, ...p.wrong].join(', '));
  await p.getByRole('link', { name: "Créer un compte d'essai" }).first().click();
  await p.waitForURL(/\/register$/);
  check('the trial account: the form says again what it is for', await visible(p.getByTestId('not-certified').getByText("vos vraies factures doivent venir d'un système certifié", { exact: false })));
  await p.getByTestId('public-header').getByRole('link', { name: 'Takatak MEV' }).click();
  await p.getByTestId('demo').waitFor();
  await p.getByTestId('public-header').getByRole('link', { name: 'Se connecter' }).click();
  await p.waitForURL(/\/login$/);
  check('the name of the site leads home, and « Se connecter » to the sign-in page', true);

  // 3. The invitation to sign up lets the visitor read first.
  const slow = await open('fr-CA');
  await slow.clock.install();
  await slow.goto(web);
  await slow.getByTestId('demo').waitFor();
  await slow.clock.fastForward(15_000);
  const early = await slow.getByTestId('signup-popup').count();
  await slow.clock.fastForward(6_000);
  check('the sign-up window waits twenty seconds, and says that the software is not certified', early === 0 && await visible(slow.getByTestId('signup-popup').getByText("n'est pas encore certifié par Revenu Québec", { exact: false })));

  // 3b. Sign-up closed on this server (QCMEV_PUBLIC_REGISTRATION=false): the pages offer to write instead.
  const shut = await open('fr-CA');
  await shut.route('**/api/operators/register', (r) => r.fulfill({ json: { open: false } }));
  await shut.goto(web);
  const ask = shut.getByRole('link', { name: "Demander un compte d'essai" });
  check('sign-up closed: the home page offers to write', await visible(ask) && (await ask.count()) === 2 && /^mailto:/.test(await ask.first().getAttribute('href')));
  await shut.goto(`${web}/login`);
  await shut.waitForTimeout(1_500);
  const invited = await shut.getByTestId('signup-popup').count();
  const fromLogin = await ask.count();
  await shut.goto(`${web}/register`);
  check('sign-up closed: no window, no form that would refuse at the end', invited === 0 && fromLogin === 1 && await visible(shut.getByTestId('signup-closed')) && (await shut.locator('form').count()) === 0);

  // 4. The other languages, and every width.
  for (const [locale, title, status, lang] of [['en-CA', 'A register built for mandatory billing', 'Not yet certified by Revenu Québec.', 'en-CA'], ['es-MX', 'Una caja hecha para la facturación obligatoria', 'Todavía no certificada por Revenu Québec.', 'es']]) {
    const q = await open(locale, { viewport: { width: 820, height: 1180 } });
    await q.goto(web);
    check(`${lang}: the same page`, await visible(q.getByRole('heading', { level: 1, name: title })) && await visible(q.getByText(status, { exact: false })) && (await q.evaluate(() => document.documentElement.lang)) === lang);
    await q.context().close();
  }
  const m = await open('fr-CA', { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await m.goto(web);
  await m.getByTestId('demo').waitFor();
  check('on a phone: what it is, where it stands and how to start, without scrolling', await m.evaluate(() => ['h1', '[data-testid="not-certified"]', 'a[href="/register"]'].every((s) => document.querySelector(s).getBoundingClientRect().bottom <= innerHeight)));
  await m.getByTestId('menu-item').filter({ hasText: 'Frites' }).tap();
  check('on a phone: the total follows under the items', plain(await m.getByTestId('demo-total').innerText()) === 'Total de la facture : 38,98 $', await m.getByTestId('demo-total').innerText());
  await shot(m, '2-phone');
  const tooWide = [];
  for (const width of [320, 360, 414, 640, 768, 1024, 1280, 1920]) {
    await m.setViewportSize({ width, height: 800 });
    const over = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) tooWide.push(`${width}: +${over}`);
  }
  check('nothing is wider than the screen, from 320 to 1920 pixels', tooWide.length === 0, tooWide.join(', '));
  const still = await open('fr-CA', { reducedMotion: 'reduce' });
  await still.goto(web);
  check('nothing moves for who asked for less motion', (await still.getByTestId('sample').evaluate((e) => getComputedStyle(e).animationName)) === 'none');

  // 5. Signed in: the dashboard at the same address, and never the home page, not even for an instant.
  const { boss } = await restaurant('Accueil');
  const d = await signedIn(browser, boss);
  await d.addInitScript(() => {
    window.seen = false;
    const look = () => { const e = document.querySelector('[data-visitor]'); if (e && getComputedStyle(e).visibility === 'visible') window.seen = true; requestAnimationFrame(look); };
    look();
  });
  await d.goto(web);
  await d.getByRole('heading', { name: 'Tableau de bord' }).waitFor();
  check('signed in: the dashboard, and the home page never goes by', !(await d.evaluate(() => window.seen)) && (await d.title()) === 'Tableau de bord · Takatak MEV' && (await d.locator('meta[name="robots"]').getAttribute('content')) === 'noindex, nofollow');
  await d.goto(`${web}/nexiste-pas`);
  check('signed in: a wrong address leads back to the dashboard', await visible(d.getByRole('link', { name: 'Aller au tableau de bord' })));
  await d.goto(web);
  await d.getByRole('heading', { name: 'Tableau de bord' }).waitFor();
  await d.evaluate(() => { for (const k of ['takatak_token', 'takatak_user']) localStorage.removeItem(k); window.dispatchEvent(new StorageEvent('storage')); });
  check('signed out in another tab: the home page, in plain sight', await visible(d.getByRole('heading', { level: 1, name: 'Une caisse faite pour la facturation obligatoire' })));

  // 6. An address that does not exist.
  const lost = await get('/nexiste-pas');
  check('a wrong address answers 404, and is not listed', lost.status === 404 && /name="robots" content="noindex/.test(lost.body.toString()));
  for (const [locale, title, back] of [['fr-CA', "Cette page n'existe pas", "Aller à l'accueil"], ['en-CA', 'This page does not exist', 'Go to the home page'], ['es-MX', 'Esta página no existe', 'Ir a la página de inicio']]) {
    const w = await open(locale);
    await w.goto(`${web}/nexiste-pas`);
    const said = await visible(w.getByRole('heading', { name: title }));
    await w.getByRole('link', { name: back }).click();
    check(`${locale}: a wrong address says so, and leads home`, said && await visible(w.getByTestId('demo')));
    await w.context().close();
  }

  // 7. The files.
  const robots = await get('/robots.txt');
  check('robots.txt', robots.status === 200 && robots.type.startsWith('text/plain') && robots.body.toString().includes(`Sitemap: ${SITE}/sitemap.xml`));
  const listed = [...(await get('/sitemap.xml')).body.toString().matchAll(/<loc>(.*?)<\/loc>/g)].map((x) => x[1]);
  const answers = await Promise.all(listed.map(async (url) => { const r = await get(new URL(url).pathname); return r.status === 200 && !/name="robots"/.test(r.body.toString()); }));
  check('every page of the sitemap answers, and may be listed', listed.length === 4 && answers.every(Boolean), listed.join(' '));
  const manifest = await get('/manifest.webmanifest');
  const app = JSON.parse(manifest.body.toString());
  const icons = await Promise.all(app.icons.map(async (i) => size((await get(i.src)).body).join('x') === i.sizes));
  check('a tablet can keep it on its home screen: name, address, icons of the size they say', /manifest\+json/.test(manifest.type) && app.display === 'standalone' && (await get(app.start_url)).status === 200 && icons.length === 3 && icons.every(Boolean));
  const [share, ico, apple] = await Promise.all(['/partage.png', '/favicon.ico', '/apple-touch-icon.png'].map(get));
  check('the picture of a shared link, and the icon of the tab', size(share.body).join('x') === '1200x630' && ico.status === 200 && size(apple.body).join('x') === '180x180');
});
