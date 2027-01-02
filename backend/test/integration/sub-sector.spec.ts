/** The sub-sector of what is sold, over a real PostgreSQL: from the register and the menu to what each document sends. */
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('the sub-sector of what is sold (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let bar: string;
  beforeAll(async () => {
    h = await Harness.start();
    b = await h.business('Le Comptoir');
    bar = await h.certifiedDevice(b);
  }, 60_000);
  afterAll(() => h.stop());

  const BEER = { description: 'Bière', unitPriceCents: 800, alcohol: true };
  const BURGER = { description: 'Burger', unitPriceCents: 1500 };
  const SHIRT = { description: 'Chandail', unitPriceCents: 2500, activity: 'NON' };
  const place = (establishment: object, on = bar) => h.api('PUT', `/devices/${on}`, { establishment }, b.admin.token);
  const post = async (p: string, body: object) => (await h.api('POST', `/transactions${p}`, body, b.admin.token)).body;
  const sell = (items: object[], extra: object = {}) => h.ok('POST', '/transactions', { deviceId: bar, items, paymentMode: 'CRE', ...extra }, b.admin.token);
  /** What each line of a document was sent as. */
  const sent = async (id: string): Promise<string[]> => { const t = await h.prisma.transaction.findUniqueOrThrow({ where: { id } }); return [t.mevStatus, ...(t.requestJson as any).items.map((i: any) => i.acti)]; };

  it('a bar permit, said once for a register: all that it sells from then on, the meals too; a copy of an older sale does not change', async () => {
    const before = await sell([BURGER, SHIRT]);
    expect(await sent(before.id)).toEqual(['ACCEPTED', 'RES', 'NON']);
    const set = await place({ place: 'BUSINESS', barPermit: true });
    expect(set).toMatchObject({ status: 200, body: { establishment: { place: 'BUSINESS', barPermit: true } } });
    const sale = await sell([BEER, BURGER, SHIRT], { servicePercent: '15', discount: { percent: '10' } });
    expect(await sent(sale.id)).toEqual(['ACCEPTED', 'BAR', 'BAR', 'NON', 'BAR', 'NON', 'BAR']); // the discount of each one, then the service charge
    expect(await sent((await post(`/${before.id}/reprint`, { mode: 'DUP' })).id)).toEqual(['ACCEPTED', 'RES', 'NON']);
    // Another name or another address changes nothing of it; only saying so does.
    expect((await place({ place: 'OWN', address: '2 rue Autre', city: 'Laval', postalCode: 'H7A 1A1' })).body.establishment).toMatchObject({ place: 'OWN', barPermit: true });
    expect((await place({ place: 'BUSINESS', barPermit: 'oui' })).status).toBe(400);
  });

  it('on every document that follows: a bill that changes, is cancelled, is split and put back together; a credit note, a correction; given up', async () => {
    const order = (items: object[]) => sell(items, { documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '4', printFormat: 'NON' });
    const bill = await post(`/${(await order([BEER])).id}/revise`, { items: [BEER, SHIRT, BURGER] });
    expect(await sent(bill.id)).toEqual(['ACCEPTED', 'BAR', 'NON', 'BAR']);
    const split = await post(`/${bill.id}/split`, { customers: 2, items: [{ id: bill.items[0].id, to: [[1]] }, { id: bill.items[1].id, to: [[2]] }, { id: bill.items[2].id, to: [[2]] }] });
    const { split: bills } = await h.ok('GET', `/transactions/${split.id}/settlement`, undefined, b.admin.token);
    expect(await Promise.all(bills.map((x: any) => sent(x.id)))).toEqual([['ACCEPTED', 'BAR'], ['ACCEPTED', 'NON', 'BAR']]);
    const whole = await post(`/${bills[0].id}/group`, { with: [bills[1].id] });
    const receipt = await post(`/${whole.id}/close`, { outcome: 'PAID', paymentMode: 'CRE', printFormat: 'PAP' });
    expect(await sent(receipt.id)).toEqual(['ACCEPTED', 'BAR', 'NON', 'BAR']);
    const right = await post(`/${receipt.id}/correct`, { items: [BEER, SHIRT], paymentMode: 'CRE' });
    expect([await sent(right.creditNote.id), await sent(right.id)]).toEqual([['ACCEPTED', 'BAR', 'NON', 'BAR'], ['ACCEPTED', 'BAR', 'NON']]);
    const added = await post(`/${receipt.id}/items`, { ...BEER });
    expect(await sent(added.id)).toEqual(['ACCEPTED', 'BAR']);

    const wrong = await order([SHIRT, BEER]);
    await post(`/${wrong.id}/close`, { outcome: 'CANCELLED', reason: 'Ouverte par erreur' });
    const cancelled = await h.prisma.transaction.findFirstOrThrow({ where: { relatedTransactionId: wrong.id } });
    expect(await sent(cancelled.id)).toEqual(['ACCEPTED', 'NON', 'BAR', 'BAR']);
    expect(await sent((await post('/without-payment', { outcome: 'ABANDONED', deviceId: bar, items: [BEER] })).id)).toEqual(['ACCEPTED', 'BAR']);
  });

  it('a food truck: a sub-sector of its own, and never a bar', async () => {
    const truck = await h.certifiedDevice(b);
    expect((await place({ place: 'TRUCK', barPermit: true }, truck)).body.establishment).toMatchObject({ place: 'TRUCK', barPermit: false });
    const sale = await h.ok('POST', '/transactions', { deviceId: truck, items: [{ description: 'Taco', unitPriceCents: 600, details: 'Sans oignon' }, SHIRT], paymentMode: 'CRE' }, b.admin.token);
    expect(await sent(sale.id)).toEqual(['ACCEPTED', 'CDR', 'CDR', 'NON']);
    await place({ place: 'BUSINESS' }, truck);
    expect(await sent((await post(`/${sale.id}/reprint`, { mode: 'RPR' })).id)).toEqual(['ACCEPTED', 'CDR', 'CDR', 'NON']);
    expect(await sent((await h.sell(b.admin.token, truck)).body.id)).toEqual(['ACCEPTED', 'RES']);
  });

  it('the menu says what the measures do not cover, and who may change it', async () => {
    const menu = (method: string, p: string, body?: object, token = b.admin.token) => h.api(method, `/menu${p}`, body, token);
    const { items } = (await menu('POST', '', { items: [{ name: 'Chandail', unitPriceCents: 2500, notCovered: true }, { name: 'Burger', unitPriceCents: 1500 }] })).body;
    expect(items.map((i: any) => i.notCovered)).toEqual([true, false]);
    expect((await menu('POST', '', { items: [{ name: 'chandail', unitPriceCents: 2600 }] })).body.items[0]).toMatchObject({ unitPriceCents: 2600, notCovered: true });
    expect((await menu('PUT', `/${items[0].id}`, { notCovered: false })).body.items[0]).toMatchObject({ notCovered: false });
    for (const wrong of ['oui', null]) expect((await menu('PUT', `/${items[0].id}`, { notCovered: wrong })).status).toBe(400);
    const cashier = await h.staff(b);
    expect((await menu('PUT', `/${items[0].id}`, { notCovered: true }, cashier.token)).status).toBe(403);
    expect((await h.api('PUT', `/devices/${bar}`, { establishment: { place: 'BUSINESS', barPermit: false } }, cashier.token)).status).toBe(403);
  });
});
