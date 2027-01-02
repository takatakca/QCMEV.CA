/** A mistake on a paid receipt: a credit note, then « Facture corrigée », over a real PostgreSQL. */
import { randomUUID } from 'crypto';
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('corrected receipts', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => {
    h = await Harness.start();
    b = await h.business();
    device = await h.certifiedDevice(b);
  }, 60_000);
  afterAll(() => h.stop());

  const item = (description: string, unitPriceCents: number, quantity = '1') => ({ description, quantity, unitPriceCents, tax: 'FP' });
  const WRONG = [item('Poutine', 12990), item('Café', 275, '2')]; // 129.90 $ for 12.99 $
  const RIGHT = { items: [item('Poutine', 1299), item('Café', 275, '2')], paymentMode: 'DEB' };
  const sell = (extra: object = {}) => h.ok('POST', '/transactions', { deviceId: device, items: WRONG, paymentMode: 'CRE', serviceType: 'TBL', tableNumber: '4', numberOfCovers: 2, tipCents: 500, ...extra }, b.admin.token);
  const correct = (id: string, body: object = RIGHT, token = b.admin.token, key?: string) => h.api('POST', `/transactions/${id}/correct`, body, token, undefined, key ? { 'Idempotency-Key': key } : {});
  const refund = (id: string, body: object) => h.ok('POST', `/transactions/${id}/credit-note`, body, b.admin.token);
  const read = (id: string) => h.ok('GET', `/transactions/${id}`, undefined, b.admin.token);
  const refsOf = (t: any) => t.requestJson.refs;
  const added = async (fn: () => Promise<unknown>) => { const before = await h.prisma.transaction.count(); await fn(); return (await h.prisma.transaction.count()) - before; };

  it('the wrong receipt is given back, and the right one refers to it', async () => {
    const sale = await sell();
    const r = await correct(sale.id, { ...RIGHT, tipCents: 300, customerName: 'Marie Exemple' });
    expect(r).toMatchObject({ status: 201, body: { documentKind: 'RECEIPT', printMode: 'FAC', paymentMode: 'DEB', subtotalCents: 1849, tipCents: 300, tableNumber: '4', numberOfCovers: 2, relatedTransactionId: sale.id, mevStatus: 'ACCEPTED' } });
    expect(r.body.receipt.mentions).toContain('Facture corrigée');
    const note = await read(r.body.creditNote.id);
    expect(note).toMatchObject({ documentKind: 'CREDIT_NOTE', totalCents: -sale.totalCents, paymentMode: 'CRE', creditedTo: 'Marie Exemple', relatedTransactionId: sale.id, mevStatus: 'ACCEPTED', deviceSeq: r.body.deviceSeq - 1 });
    expect(await read(sale.id)).toMatchObject({ status: 'CREDITED', correctedBy: { id: r.body.id, noTrans: r.body.noTrans }, left: { totalCents: 0 } });
    expect(await read(r.body.id)).toMatchObject({ related: { id: sale.id }, correctedBy: null, left: { totalCents: r.body.totalCents } });
    // It identifies the wrong receipt, and the transaction that reversed it; so does its copy on paper.
    expect(refsOf(r.body)).toEqual([sale, note].map((t) => ({ noTrans: t.noTrans, datTrans: t.datTrans, avantTax: (t.subtotalCents / 100).toFixed(2) })));
    expect(r.body.receipt.text80mm.join(' ').match(/Réf\. : transaction \d+/g)).toEqual([sale, note].map((t) => `Réf. : transaction ${t.noTrans}`));
    expect(refsOf(note)).toMatchObject([{ noTrans: sale.noTrans }]);
  });

  it('only what was left is given back: a part refunded before, or everything', async () => {
    const part = await sell();
    await refund(part.id, { items: [{ id: part.items[1].id, quantity: '1' }] });
    const after = await correct(part.id);
    const notes = (await read(part.id)).creditNotes;
    expect(notes.map((n: any) => n.totalCents).reduce((x: number, y: number) => x + y)).toBe(-part.totalCents);
    expect(after.body.creditNote.id).toBe(notes[1].id);
    expect(refsOf(after.body).map((x: any) => x.noTrans)).toEqual([part.noTrans, notes[1].noTrans]); // the last of the two
    const all = await sell();
    const refunded = await refund(all.id, { full: true });
    expect(await added(async () => {
      const r = await correct(all.id);
      expect(r).toMatchObject({ status: 201, body: { creditNote: null } });
      expect(refsOf(r.body).map((x: any) => x.noTrans)).toEqual([all.noTrans, refunded.noTrans]);
    })).toBe(1);
  });

  it('once: the next mistake is corrected on the corrected receipt', async () => {
    const sale = await sell();
    const first = (await correct(sale.id)).body;
    expect(await correct(sale.id)).toMatchObject({ status: 409, body: { error: 'already_corrected', id: first.id } });
    const second = await correct(first.id, { ...RIGHT, paymentMode: 'ARG' });
    expect(second).toMatchObject({ status: 201, body: { relatedTransactionId: first.id, paymentMode: 'ARG' } });
  });

  it('two screens at the same instant: one correction, one credit note', async () => {
    const sale = await sell();
    const answers = await Promise.all([correct(sale.id), correct(sale.id, { ...RIGHT, paymentMode: 'ARG' })]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
    expect((await read(sale.id)).creditNotes).toHaveLength(1);
    expect(await h.prisma.transaction.count({ where: { relatedTransactionId: sale.id, documentKind: 'RECEIPT' } })).toBe(1);
  });

  it('a correction that cannot be issued credits nothing', async () => {
    const sale = await sell();
    const [free, online] = [{ ...RIGHT, items: [item('Café offert', 0)] }, await sell({ ecommerce: true })];
    expect(await added(async () => {
      expect((await correct(sale.id, free)).status).toBe(422); // 0 $ is « Aucun paiement »
      expect((await correct(online.id, { ...RIGHT, paymentMode: 'ARG' })).status).toBe(422);
      for (const body of [{}, { ...RIGHT, items: [] }, { ...RIGHT, paymentMode: 'XXX' }, { ...RIGHT, items: [item('Café', 275, '0')] }]) expect((await correct(sale.id, body)).status).toBe(400);
    })).toBe(0);
    expect((await correct(sale.id, { ...free, paymentMode: 'AUC' })).status).toBe(201);
  });

  it('sent again after a lost answer: the same receipt; changed in between: told that the first one is issued', async () => {
    const sale = await sell();
    const key = randomUUID();
    const first = (await correct(sale.id, RIGHT, b.admin.token, key)).body;
    expect(await added(async () => {
      expect((await correct(sale.id, RIGHT, b.admin.token, key)).body).toMatchObject({ id: first.id, creditNote: first.creditNote });
      expect(await correct(sale.id, { ...RIGHT, paymentMode: 'ARG' }, b.admin.token, key)).toMatchObject({ status: 409, body: { error: 'already_issued', id: first.id } });
    })).toBe(0);
  });

  it('MEV-WEB refuses the credit note: nothing is corrected, and it can be tried again', async () => {
    const sale = await sell();
    const signer = { id: b.admin.id };
    const { mevUserName } = await h.prisma.sEVUser.findUniqueOrThrow({ where: signer });
    await h.prisma.sEVUser.update({ where: signer, data: { mevUserName: 'PERSONNE-INCONNUE' } });
    expect(await correct(sale.id)).toMatchObject({ status: 409, body: { error: 'credit_note_refused' } });
    await h.prisma.sEVUser.update({ where: signer, data: { mevUserName } });
    expect(await read(sale.id)).toMatchObject({ status: 'ISSUED', correctedBy: null, left: { totalCents: sale.totalCents } });
    expect((await correct(sale.id)).status).toBe(201);
  });

  it('a receipt that the customer did not need on paper: what corrects it is for them', async () => {
    const addition = await sell({ documentKind: 'ADDITION', paymentMode: 'AUC' });
    await h.ok('POST', `/transactions/${addition.id}/printed`, {}, b.admin.token);
    const receipt = await h.ok('POST', `/transactions/${addition.id}/close`, { outcome: 'PAID', paymentMode: 'CRE', printFormat: 'NON' }, b.admin.token);
    expect(await added(async () => expect(await correct(receipt.id, { ...RIGHT, printFormat: 'NON' })).toMatchObject({ status: 422, body: { errors: [{ field: 'printFormat' }] } }))).toBe(0);
    const r = await correct(receipt.id);
    expect(r).toMatchObject({ status: 201, body: { printFormat: 'PAP', relatedTransactionId: receipt.id } });
    expect((await read(r.body.creditNote.id)).printFormat).toBe('PAP');
  });

  it('during an outage both are signed, and both accepted afterwards, in order', async () => {
    const sale = await sell();
    await h.mevDown(true);
    const r = await correct(sale.id);
    expect(r).toMatchObject({ status: 201, body: { mevStatus: 'OFFLINE_PENDING' } });
    await h.mevDown(false);
    expect(await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token)).toMatchObject({ accepted: 2, pendingCount: 0 });
  });

  it('only an original receipt, by a manager of the business', async () => {
    const sale = await sell();
    const addition = await sell({ documentKind: 'ADDITION', paymentMode: 'AUC' });
    const copy = await h.ok('POST', `/transactions/${sale.id}/reprint`, { mode: 'DUP' }, b.admin.token);
    const other = await sell();
    const note = await refund(other.id, { full: true });
    for (const id of [addition.id, copy.id, note.id]) expect((await correct(id)).status).toBe(400);
    expect((await correct(sale.id, RIGHT, (await h.staff(b)).token)).status).toBe(403);
    expect((await correct(sale.id, RIGHT, (await h.business()).admin.token)).status).toBe(404);
    expect((await read(sale.id)).status).toBe('ISSUED');
  });
});
