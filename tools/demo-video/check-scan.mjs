#!/usr/bin/env node
/**
 * Browser check of « Numériser une facture », against a running stack in SIMULATOR mode: the camera of the browser films an invoice
 * as it was printed, held a little askew, and the sale opens; the invoice of another business; no camera: a photo; a code reader
 * that types like a keyboard, on a French one too.
 *
 *   node tools/demo-video/check-scan.mjs <demo.json with {"web": "..."}> [<screenshots dir>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { api, becomes, check, launch, main, out, plain, restaurant, run, shot, signedIn, visible, web } from './lib.mjs';

const SALE = (id) => (u) => u.pathname === `/transactions/${id}`;
const CAMERA = (file) => ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(file ? [`--use-file-for-fake-video-capture=${file}`] : [])];

/** What a camera sees of this paper: nothing, then the invoice coming, then held still, a little askew, grainy. A YUV4MPEG2 file. */
async function film(page, paper, qr, file) {
  const frames = await page.evaluate(async ({ png, qr }) => {
    const [W, H] = [1280, 720];
    const sheet = new Image();
    sheet.src = `data:image/png;base64,${png}`;
    await sheet.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const c = canvas.getContext('2d', { willReadFrequently: true });
    const shots = [];
    for (const [away, turn] of [[2000, 0], [420, 14], [150, 10], [12, 7], [6, 7], [0, 6], [4, 6], [8, 7]]) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.filter = 'none';
      c.fillStyle = '#6b5b4b'; // the counter
      c.fillRect(0, 0, W, H);
      const size = 500 / qr.width; // as in the frame on the screen: the code of an invoice is dense
      c.translate(W / 2, H / 2 + away);
      c.rotate((turn * Math.PI) / 180);
      c.transform(1, 0.03, -0.05, 1, 0, 0);
      c.filter = 'blur(0.7px) brightness(0.86)';
      c.drawImage(sheet, -(qr.x + qr.width / 2) * size, -(qr.y + qr.height / 2) * size, sheet.width * size, sheet.height * size);
      const { data } = c.getImageData(0, 0, W, H);
      const yuv = new Uint8Array((W * H * 3) / 2).fill(128);
      for (let i = 0; i < W * H; i++) {
        const grain = ((i * 7919) % 23) - 11;
        yuv[i] = Math.max(16, Math.min(235, 16 + (0.257 * data[4 * i] + 0.504 * data[4 * i + 1] + 0.098 * data[4 * i + 2]) + grain));
      }
      let text = '';
      for (let i = 0; i < yuv.length; i += 32768) text += String.fromCharCode(...yuv.subarray(i, i + 32768));
      shots.push(btoa(text));
    }
    return shots;
  }, { png: paper.toString('base64'), qr });
  const parts = [Buffer.from('YUV4MPEG2 W1280 H720 F5:1 Ip A1:1 C420mpeg2\n')];
  for (const f of frames) parts.push(Buffer.from('FRAME\n'), Buffer.from(f, 'base64'));
  fs.writeFileSync(file, Buffer.concat(parts));
}

await main(async (browser) => {
  const { boss, sell } = await restaurant('Numériser');
  await sell('Café', 300);
  const sale = await sell('Poutine', 1299);
  const { qr } = await api('GET', `/transactions/${sale.id}/receipt`, undefined, boss.accessToken);
  await sell('Club sandwich', 1850);
  const lookups = (page) => { const seen = []; page.on('request', (r) => { if (r.url().endsWith('/transactions/scanned')) seen.push(r.postDataJSON().content); }); return seen; };
  const opens = (page, id = sale.id) => page.waitForURL(SALE(id), { timeout: 20_000 }).then(() => true, () => false);

  // The paper: the invoice as the site prints it.
  const p = await signedIn(browser, boss, { deviceScaleFactor: 2 });
  await p.goto(`${web}/transactions/${sale.id}`);
  const sheet = p.getByTestId('receipt');
  await sheet.waitFor();
  const paper = await sheet.screenshot();
  const [box, code] = [await sheet.boundingBox(), await sheet.locator('img').boundingBox()];
  const video = path.join(out, 'scan-camera.y4m');
  await film(p, paper, { x: 2 * (code.x - box.x), y: 2 * (code.y - box.y), width: 2 * code.width, height: 2 * code.height }, video);

  // 1. The camera.
  const filming = await launch({ args: CAMERA(video) });
  const tablet = { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true };
  const t = await signedIn(filming, boss, tablet);
  await t.addInitScript(() => { const ask = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices); if (ask) navigator.mediaDevices.getUserMedia = async (o) => (window.stream = await ask(o)); });
  const asked = lookups(t);
  await t.goto(`${web}/transactions`);
  await t.getByRole('link', { name: 'Numériser une facture' }).tap();
  await t.getByTestId('camera').waitFor();
  await t.waitForFunction(() => document.querySelector('video')?.videoWidth > 0);
  await shot(t, '1-camera');
  check('an invoice in front of the camera: its sale opens by itself', await opens(t) && await visible(t.getByTestId('receipt').getByText('Poutine')));
  check('what was read is the link of its QR code, asked once', asked.length === 1 && asked[0] === qr.content, String(asked.length));
  check('the camera is off as soon as the sale is open', await t.evaluate(() => window.stream.getTracks().every((track) => track.readyState === 'ended')));
  check('from there, one can give the money back', await visible(t.getByRole('button', { name: 'Note de crédit' })));
  await t.goBack();
  check('« back » leads to the list, not to the camera', await becomes(async () => new URL(t.url()).pathname, '/transactions'));

  // 2. The connection drops, then comes back: nothing to touch.
  await t.route('**/api/transactions/scanned', (route) => route.abort('connectionreset'), { times: 1 });
  await t.goto(`${web}/transactions/scan`);
  check('without an answer, it says so, then finds the sale by itself', await visible(t.getByTestId('scan-said').getByText("La transaction n'a pas pu être cherchée. Vérifiez la connexion.")) && await opens(t));

  // 3. The invoice of someone else.
  const username = `voisin-${run}`;
  await api('POST', '/operators/register', { name: 'Restaurant Voisin (données fictives)', neq: String(Date.now()).slice(-10).padStart(10, '1'), noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001', adminUsername: username, adminPassword: boss.password, adminFirstName: 'Voisine', adminLastName: 'Essai', address: '2 rue Exemple', city: 'Montréal', postalCode: 'H2X 1Y4' });
  const neighbour = await api('POST', '/auth/login', { username, password: boss.password });
  const n = await signedIn(filming, neighbour, { ...tablet, viewport: { width: 360, height: 740 } });
  const theirs = lookups(n);
  await n.goto(`${web}/transactions/scan`);
  check('the invoice of another business: it says so', await visible(n.getByTestId('scan-said').getByText("Aucune transaction de ce restaurant n'a ce code.")));
  await n.waitForTimeout(2_500);
  check('still in front of the camera, it is not asked again and again', theirs.length === 1 && new URL(n.url()).pathname === '/transactions/scan', String(theirs.length));
  check('on a phone, everything fits', await n.evaluate(() => document.documentElement.scrollWidth <= 360));
  await shot(n, '2-elsewhere-phone');

  // 4. The reader of the device itself, when it has one; and when that one does not work.
  const native = (fails) => `window.native = 0; window.BarcodeDetector = class { static async getSupportedFormats() { return ['qr_code']; } async detect(c) { window.native += 1; if (${fails}) throw new DOMException('Barcode detection service unavailable.', 'NotSupportedError'); return [{ rawValue: ${JSON.stringify(qr.content)}, size: c.width }]; } };`;
  for (const fails of [false, true]) {
    const d = await signedIn(filming, boss, tablet);
    await d.addInitScript(native(fails));
    await d.goto(`${web}/transactions/scan`);
    check(fails ? 'a reader of the device that does not work: ours takes over, after one try' : 'the reader of the device is used when there is one', await opens(d) && (await d.evaluate(() => window.native)) === 1);
    await d.context().close();
  }

  // 5. No camera, or refused: a photo.
  const q = await signedIn(browser, boss);
  await q.goto(`${web}/transactions/scan`);
  check('without a camera, the page says what else to do', await visible(q.getByTestId('no-camera')) && await visible(q.getByRole('button', { name: 'Réessayer la caméra' })));
  await shot(q, '3-no-camera');
  const photo = (file) => q.getByLabel('Prendre une photo').setInputFiles(file);
  await photo({ name: 'table.png', mimeType: 'image/png', buffer: await q.screenshot() });
  check('a photo without a code', await visible(q.getByTestId('scan-said').getByText('Aucun code QR lisible sur cette photo.')));
  await photo({ name: 'texte.txt', mimeType: 'image/png', buffer: Buffer.from('pas une image') });
  check('a file that is not a picture', await visible(q.getByTestId('scan-said').getByText('Aucun code QR lisible sur cette photo.')));
  await photo({ name: 'facture.png', mimeType: 'image/png', buffer: paper });
  check('a photo of the whole invoice opens its sale', await opens(q));
  // The same one out of a receipt printer: 72 mm, 203 dots an inch, black or white; then photographed by hand, whole.
  const roll = await signedIn(browser, boss, { viewport: { width: 302, height: 1100 }, deviceScaleFactor: 203 / 96 });
  await roll.goto(`${web}/transactions/${sale.id}`);
  await roll.getByTestId('receipt').waitFor();
  await roll.evaluate(() => { document.querySelector('.receipt-sheet').dataset.printing = 'true'; }); // as printSheet does
  await roll.emulateMedia({ media: 'print' });
  const dots = await roll.locator('.receipt').screenshot();
  const byHand = await q.evaluate(async (png) => {
    const printed = new Image();
    printed.src = `data:image/png;base64,${png}`;
    await printed.decode();
    const draw = (width, height) => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
    const paper = draw(printed.width, printed.height);
    paper.drawImage(printed, 0, 0);
    const seen = paper.getImageData(0, 0, printed.width, printed.height);
    for (let i = 0; i < seen.data.length; i += 4) seen.data.fill(seen.data[i] + seen.data[i + 1] + seen.data[i + 2] < 384 ? 20 : 240, i, i + 3);
    paper.putImageData(seen, 0, 0);
    const c = draw(2250, 3000); // three to four, like a phone; the invoice fills most of its height
    c.fillStyle = '#6b5b4b';
    c.fillRect(0, 0, 2250, 3000);
    c.translate(1125, 1500);
    c.rotate((3 * Math.PI) / 180);
    c.transform(1, 0.02, -0.03, 1, 0, 0);
    c.scale(2700 / printed.height, 2700 / printed.height);
    c.filter = 'blur(1px) brightness(0.9)';
    c.drawImage(paper.canvas, -printed.width / 2, -printed.height / 2);
    return c.canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
  }, dots.toString('base64'));
  fs.writeFileSync(path.join(out, '4-thermal-by-hand.jpg'), Buffer.from(byHand, 'base64'));
  await q.goto(`${web}/transactions/scan`);
  await photo({ name: 'facture.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(byHand, 'base64') });
  check('out of a thermal printer, then photographed by hand: still read', await opens(q));

  // 6. A code reader, plugged in the register: it types.
  const reader = (page, text, enter = true) => page.evaluate(([text, enter]) => {
    const key = (k) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    for (const c of text) key(c);
    if (enter) key('Enter');
  }, [text, enter]);
  const list = async () => { await q.goto(`${web}/transactions`); await q.getByTestId('sale').first().waitFor(); }; // it listens once the list is there
  await list();
  const field = q.getByLabel('Chercher');
  await field.click();
  await reader(q, qr.content);
  check('a code reader, from the list: the sale opens', await opens(q));
  await q.goBack();
  await q.waitForURL((u) => u.pathname === '/transactions');
  check('and what it typed is not taken for a search', new URL(q.url()).search === '' && await field.inputValue() === '');
  await reader(q, qr.content.replace(/\//g, 'é').replace(/\?/g, 'É'), false);
  check('on a French keyboard, and one that does not press Enter', await opens(q));
  await list();
  await reader(q, 'WIFI:S:Le resto;T:WPA;P:un-mot-de-passe-assez-long;;');
  check('the code of something else', await visible(q.getByTestId('scan-said').getByText("Ce code n'est pas celui d'une facture.")) && await visible(q.getByRole('button', { name: 'Ouvrir la caméra' })));
  await q.goto(`${web}/transactions`);
  await field.click();
  await q.keyboard.type('Club sandwich', { delay: 60 });
  check('someone who types is left alone', await becomes(() => q.getByTestId('sale').count(), 1) && plain(await q.getByTestId('sale').innerText()).includes('Club sandwich') && new URL(q.url()).pathname === '/transactions');

  const policy = (await fetch(`${web}/login`)).headers.get('permissions-policy') ?? '';
  check('the camera is allowed to this site only, the microphone to nobody', /camera=\(self\)/.test(policy) && /microphone=\(\)/.test(policy), policy);
});
