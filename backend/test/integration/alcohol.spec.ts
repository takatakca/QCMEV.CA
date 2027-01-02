/**
 * An alcoholic drink, over a real PostgreSQL: from the menu to the invoice, and on every document that follows. The wording:
 * test/alcohol.spec.ts.
 */
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('an alcoholic drink (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => {
    h = await Harness.start();
    b = await h.business();
    device = await h.certifiedDevice(b);
  }, 60_000);
  afterAll(() => h.stop());

  const BEER = { description: 'Bière blonde', quantity: '2', unitPriceCents: 800, alcohol: true };
  const LUNCH = { description: 'Poutine', unitPriceCents: 1299 };
  const post = async (p: string, body: object) => (await h.api('POST', `/transactions${p}`, body, b.admin.token)).body;
  const sell = (items: object[] = [LUNCH, BEER], extra: object = {}) => h.ok('POST', '/transactions', { deviceId: device, items, paymentMode: 'CRE', ...extra }, b.admin.token);
  const read = (id: string) => h.ok('GET', `/transactions/${id}`, undefined, b.admin.token);
  const which = async (id: string) => (await read(id)).items.filter((i: any) => i.alcohol).map((i: any) => i.description);
  /** The items of the invoice that have the S, and the line that explains it. */
  const printed = async (id: string): Promise<string[]> =>
    (await h.ok('GET', `/transactions/${id}/receipt`, undefined, b.admin.token)).text80mm.map((l: string) => l.trim().replace(/\s+/g, ' ')).filter((l: string) => / (FPS|PS)$|^S : /.test(l));
  const INCLUDED = 'S : taxe spécifique comprise dans le prix';

  it('a sale: the invoice and its copy say so, and the credit note; what is sent is what it would be without it', async () => {
    const sale = await sell();
    const copy = await post(`/${sale.id}/reprint`, { mode: 'RPR' });
    for (const t of [sale, copy]) expect([await which(t.id), await printed(t.id)]).toEqual([['Bière blonde'], ['2 x Bière blonde 16,00 $ FPS', INCLUDED]]);
    const note = await post(`/${sale.id}/credit-note`, { items: [{ id: sale.items[1].id, quantity: '1' }] });
    expect(await printed(note.id)).toEqual(['1 x Bière blonde -8,00 $ FPS', 'S : comprend la taxe spécifique remboursée']);
    const plain = await sell([LUNCH, { ...BEER, alcohol: undefined }]);
    expect(await printed(plain.id)).toEqual([]);
    expect((await read(sale.id)).requestJson.items).toEqual((await read(plain.id)).requestJson.items);
  });

  it('a drink without the taxes that it always has: refused, and nothing is issued', async () => {
    const before = await h.prisma.transaction.count({ where: { deviceId: device } });
    const answer = async (more: object) => (await h.api('POST', '/transactions', { deviceId: device, items: [LUNCH, { ...BEER, ...more }], paymentMode: 'CRE' }, b.admin.token));
    for (const tax of ['NON', 'F']) expect(await answer({ tax })).toMatchObject({ status: 422, body: { errors: [{ field: 'items[1].tax' }] } });
    expect((await answer({ alcohol: 'oui' })).status).toBe(400);
    expect(await h.prisma.transaction.count({ where: { deviceId: device } })).toBe(before);
    expect(await printed((await answer({ tax: 'P' })).body.id)).toEqual(['2 x Bière blonde 16,00 $ PS', INCLUDED]);
  });

  it('at a table: kept when the bill changes, is split, takes in another one, is paid, is corrected; and after a refusal', async () => {
    const first = await sell([LUNCH], { documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '4', printFormat: 'NON' });
    const bill = await post(`/${first.id}/revise`, { items: [LUNCH, BEER] });
    const split = await post(`/${bill.id}/split`, { customers: 2, items: [{ id: bill.items[0].id, to: [[1]] }, { id: bill.items[1].id, to: [[1], [2]] }] });
    const { split: bills } = await h.ok('GET', `/transactions/${split.id}/settlement`, undefined, b.admin.token);
    for (const part of bills) expect(await which(part.id)).toEqual(['Bière blonde']);
    const whole = await post(`/${bills[0].id}/group`, { with: [bills[1].id] });
    const receipt = await post(`/${whole.id}/close`, { outcome: 'PAID', paymentMode: 'DEB', printFormat: 'PAP' });
    expect(await printed(receipt.id)).toEqual(['2 x Bière blonde 16,00 $ FPS', INCLUDED]);
    const right = await post(`/${receipt.id}/correct`, { items: [{ ...BEER, quantity: '1' }], paymentMode: 'DEB' });
    expect([await which(right.creditNote.id), await which(right.id)]).toEqual([['Bière blonde'], ['Bière blonde']]);
    await h.ok('POST', '/mev-simulator/_control', { refuseNext: 1 });
    const refused = await sell();
    expect([refused.mevStatus, await which((await post(`/${refused.id}/redo`, {})).id)]).toEqual(['REJECTED', ['Bière blonde']]);
  });

  it('a price changed on an invoice: the new one says all that the item said', async () => {
    const DOOR = { description: "Droit d'entrée", unitPriceCents: 2000, alcohol: true, activity: 'BAR', drinks: 1, details: 'Verre de vin maison' };
    const sale = await sell([LUNCH, DOOR]);
    const { replacement } = await post(`/${sale.id}/items/${sale.items[1].id}/price`, { newUnitPriceCents: 1500 });
    expect((await read(replacement.id)).items).toMatchObject([{ ...DOOR, unitPriceCents: 1500, totalCents: 1500, quantity: '1' }]);
    const added = await post(`/${sale.id}/items`, { ...BEER, activity: 'BAR' });
    expect((await read(added.id)).items).toMatchObject([{ ...BEER, activity: 'BAR' }]);
  });

  it('the menu says it once, and keeps it; the menus that are kept too, and the file', async () => {
    const menu = (method: string, p: string, body?: object) => h.api(method, `/menu${p}`, body, b.admin.token);
    const alcohol = (r: any) => r.body.items.map((i: any) => [i.name, i.tax, i.alcohol]);
    const LIST = [{ name: 'Poutine', unitPriceCents: 1299 }, { name: 'Bière blonde', unitPriceCents: 800, alcohol: true }, { name: 'Vin maison', unitPriceCents: 900 }];
    const added = await menu('POST', '', { items: LIST });
    expect(alcohol(added)).toEqual([['Poutine', 'FP', false], ['Bière blonde', 'FP', true], ['Vin maison', 'FP', false]]);
    const [, beer, wine] = added.body.items;
    expect(alcohol(await menu('PUT', `/${wine.id}`, { alcohol: true }))[2]).toEqual(['Vin maison', 'FP', true]);
    // A list that does not say it changes nothing of it; neither does a new price.
    expect(alcohol(await menu('POST', '', { items: LIST.map(({ name }) => ({ name, unitPriceCents: 1000 })) })).map(([, , yes]: any) => yes)).toEqual([false, true, true]);
    for (const wrong of [{ tax: 'NON' }, { tax: 'F' }]) expect((await menu('PUT', `/${beer.id}`, wrong)).status).toBe(422);
    expect((await menu('POST', '', { items: [{ name: 'Cidre', unitPriceCents: 700, tax: 'NON', alcohol: true }] })).body.errors[0]).toMatchObject({ field: 'items[0].tax' });
    for (const wrong of ['oui', null]) expect((await menu('PUT', `/${beer.id}`, { alcohol: wrong })).status).toBe(400);
    expect(alcohol(await menu('PUT', `/${beer.id}`, { alcohol: false, tax: 'NON' }))[1]).toEqual(['Bière blonde', 'NON', false]);

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal' }).format(new Date());
    const kept = (await menu('GET', `/history?on=${today}`)).body.items.filter((i: any) => i.itemId === wine.id);
    expect(kept.map((i: any) => [i.unitPriceCents, i.alcohol])).toEqual([[900, false], [900, true], [1000, true]]);
    const csv = Buffer.from(await (await h.raw('GET', `/menu/history/export?from=${today}&to=${today}`, b.admin.token)).arrayBuffer()).toString('utf8');
    expect(csv.split('\r\n').filter((l) => l.includes(';Vin maison;')).map((l) => l.split(';').pop())).toEqual(['TPS et TVQ', 'TPS et TVQ, taxe spécifique comprise', 'TPS et TVQ, taxe spécifique comprise']);
  });
});
