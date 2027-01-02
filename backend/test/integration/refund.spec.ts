/** Refunding a sale, whole or in part, over a real PostgreSQL. The amounts themselves: test/refunds.spec.ts. */
import { TransactionsService } from '../../src/transactions/transactions.service';
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('refunds', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => {
    h = await Harness.start();
    b = await h.business();
    device = await h.certifiedDevice(b);
  }, 60_000);
  afterAll(() => h.stop());

  const BEERS = { description: 'Bière', quantity: '3', unitPriceCents: 700, tax: 'FP' };
  const POUTINE = { description: 'Poutine', quantity: '1', unitPriceCents: 1299, tax: 'FP' };
  const sell = (extra: object = {}) => h.ok('POST', '/transactions', { deviceId: device, items: [BEERS, POUTINE], paymentMode: 'CRE', serviceType: 'CMP', ...extra }, b.admin.token);
  const refund = (id: string, body: object, token = b.admin.token) => h.api('POST', `/transactions/${id}/credit-note`, body, token);
  const read = (id: string) => h.ok('GET', `/transactions/${id}`, undefined, b.admin.token);
  const lines = async (id: string): Promise<string[]> => (await h.ok('GET', `/transactions/${id}/receipt`, undefined, b.admin.token)).text80mm.map((l: string) => l.trim().replace(/\s+/g, ' '));

  it('one beer out of three, in cash, for a customer who has a name', async () => {
    const sale = await sell();
    const [beers] = sale.items;
    const r = await refund(sale.id, { items: [{ id: beers.id, quantity: '1' }], paymentMode: 'ARG', printFormat: 'PAP', customerName: '  Marie   Exemple ' });
    expect(r).toMatchObject({ status: 201, body: { subtotalCents: -700, tpsCents: -35, tvqCents: -70, totalCents: -805, paymentMode: 'ARG', creditedTo: 'Marie Exemple', mevStatus: 'ACCEPTED' } });
    expect(r.body.items).toEqual([expect.objectContaining({ description: 'Bière', quantity: '1', unitPriceCents: -700, totalCents: -700, refundsItemId: beers.id })]);
    expect(await lines(r.body.id)).toEqual(expect.arrayContaining(['NOTE DE CRÉDIT', '1 x Bière -7,00 $ FP', 'Paiement : Argent comptant', 'Crédité à : Marie Exemple', `Date de la remise : ${'_'.repeat(22)}`]));
    // What is transmitted does not hold the customer's name.
    expect(JSON.stringify(r.body.requestJson)).not.toContain('Marie');
    expect(await read(sale.id)).toMatchObject({
      status: 'PARTIALLY_CREDITED', related: null, creditNotes: [{ id: r.body.id, noTrans: r.body.noTrans, totalCents: -805 }],
      left: { items: [{ id: beers.id, quantity: '2', totalCents: 1400 }, { quantity: '1', totalCents: 1299 }], totalCents: sale.totalCents - 805 },
    });
    expect(await read(r.body.id)).toMatchObject({ related: { id: sale.id, noTrans: sale.noTrans }, creditNotes: [], left: null });
  });

  it('the rest later: exactly what the customer had paid, and nothing more can be given back', async () => {
    const sale = await sell();
    const [beers, poutine] = sale.items;
    await refund(sale.id, { items: [{ id: beers.id, quantity: '2' }] });
    for (const again of [{ items: [{ id: beers.id, quantity: '2' }] }, { full: true }]) expect((await refund(sale.id, again)).status).toBeGreaterThanOrEqual(400);
    const rest = (await refund(sale.id, { itemIds: [beers.id, poutine.id] })).body;
    expect(rest.items.map((i: any) => [i.quantity, i.totalCents])).toEqual([['1', -700], ['1', -1299]]);
    const after = await read(sale.id);
    expect(after).toMatchObject({ status: 'CREDITED', left: { subtotalCents: 0, tpsCents: 0, tvqCents: 0, totalCents: 0 } });
    expect(after.creditNotes.reduce((s: number, n: any) => s + n.totalCents, 0)).toBe(-sale.totalCents);
    expect(await refund(sale.id, { itemIds: [poutine.id] })).toMatchObject({ status: 409, body: { error: 'already_refunded' } });
  });

  it('the same item from two screens at the same instant: once', async () => {
    const sale = await sell();
    const body = { items: [{ id: sale.items[0].id, quantity: '2' }] };
    const answers = await Promise.all([refund(sale.id, body), refund(sale.id, body)]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
    expect(answers.find((a) => a.status === 409)!.body.error).toBe('already_refunded');
    expect((await read(sale.id)).creditNotes).toHaveLength(1);
  });

  it('a request that makes no sense is refused, and so are a cashier and another business', async () => {
    const sale = await sell();
    const [{ id }] = sale.items;
    for (const items of [[], [{ id, quantity: '0' }], [{ id, quantity: '0.000' }], [{ id }, { id }], [{ id: 'x' }], [{ id: sale.id }]]) expect((await refund(sale.id, { items })).status).toBe(400);
    expect((await refund(sale.id, { items: [{ id, quantity: '4' }] })).status).toBe(409);
    expect((await refund(sale.id, { items: [{ id }] }, (await h.staff(b)).token)).status).toBe(403);
    expect((await refund(sale.id, { items: [{ id }] }, (await h.business()).admin.token)).status).toBe(404);
    expect(await read(sale.id)).toMatchObject({ status: 'ISSUED', creditNotes: [] });
  });

  /** MEV-WEB refuses it: it does not know the person who signed. */
  const refusedByMevWeb = async (create: () => Promise<any>) => {
    const signer = { id: b.admin.id };
    const { mevUserName } = await h.prisma.sEVUser.findUniqueOrThrow({ where: signer });
    await h.prisma.sEVUser.update({ where: signer, data: { mevUserName: 'PERSONNE-INCONNUE' } });
    const { body } = await create();
    await h.prisma.sEVUser.update({ where: signer, data: { mevUserName } });
    expect(body.mevStatus).toBe('REJECTED');
    return body;
  };

  it('a credit note refused by MEV-WEB gives nothing back: the sale can be refunded again', async () => {
    const sale = await sell();
    const refused = await refusedByMevWeb(() => refund(sale.id, { full: true }));
    expect(await read(sale.id)).toMatchObject({ status: 'ISSUED', creditNotes: [{ id: refused.id, mevStatus: 'REJECTED' }], left: { totalCents: sale.totalCents } });
    const first = (await refund(sale.id, { items: [{ id: sale.items[1].id }] })).body;
    await refusedByMevWeb(() => refund(sale.id, { items: [{ id: sale.items[0].id }] }));
    expect(await read(sale.id)).toMatchObject({ status: 'PARTIALLY_CREDITED', left: { totalCents: sale.totalCents + first.totalCents } });
    expect((await refund(sale.id, { items: [{ id: sale.items[0].id }] })).status).toBe(201);
    expect((await read(sale.id)).status).toBe('CREDITED');
  });

  it('electronic: no line to fill by hand, the day it is given when it is another day; a copy has the same name', async () => {
    const sale = await sell({ printFormat: 'ELE' });
    const note = (await refund(sale.id, { full: true, customerName: 'Jean-François Œuvré' })).body;
    expect(note.printFormat).toBe('ELE');
    const said = await lines(note.id);
    expect(said).toContain('Crédité à : Jean-François Œuvré');
    expect(said.join('\n')).not.toMatch(/Date de la remise|___/);
    await h.ok('POST', `/transactions/${note.id}/sent`, { to: 'jf@example.test' }, b.admin.token);
    await h.prisma.transaction.update({ where: { id: note.id }, data: { sentAt: new Date('2031-05-06T16:00:00Z') } });
    expect(await lines(note.id)).toContain('Date de la remise : 2031-05-06');
    const copy = await h.ok('POST', `/transactions/${note.id}/reprint`, { mode: 'RPR', printFormat: 'PAP' }, b.admin.token);
    expect(await lines(copy.id)).toEqual(expect.arrayContaining(['REPRODUCTION', 'Crédité à : Jean-François Œuvré']));
    expect(await read(sale.id)).toMatchObject({ creditNotes: [{ id: note.id }] }); // the copy gives nothing back
  });

  it('an item removed or repriced after the invoice is given back once too', async () => {
    const sale = await sell();
    const [beers, poutine] = sale.items;
    await refund(sale.id, { items: [{ id: beers.id, quantity: '1' }] });
    const txs = h.app.get(TransactionsService);
    const { creditNote, replacement } = await txs.modifyPriceAfterInvoice(b.operatorId, sale.id, beers.id, b.admin.id, 500);
    expect([creditNote.subtotalCents, replacement.subtotalCents, replacement.items[0].quantity]).toEqual([-1400, 1000, '2']);
    await txs.removeItemAfterInvoice(b.operatorId, sale.id, poutine.id, b.admin.id);
    await expect(txs.removeItemAfterInvoice(b.operatorId, sale.id, poutine.id, b.admin.id)).rejects.toMatchObject({ status: 409 });
    expect((await read(sale.id)).status).toBe('CREDITED');
  });

  it('an amount refunded by Food Hub is no item of the sale: the rest is refunded there', async () => {
    const sale = await sell();
    await h.app.get(TransactionsService).creditNote({ operatorId: b.operatorId, originalId: sale.id, userId: b.admin.id, full: false, lines: [{ description: 'Geste commercial', quantity: '1', unitPriceCents: 300, totalCents: 300, tax: 'FP', activity: 'RES' }] });
    expect(await read(sale.id)).toMatchObject({ status: 'PARTIALLY_CREDITED', left: null });
    expect(await refund(sale.id, { items: [{ id: sale.items[0].id }] })).toMatchObject({ status: 409, body: { error: 'refunded_elsewhere' } });
  });
});
