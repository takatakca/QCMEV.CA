/**
 * A request sent again because its answer was lost, on PostgreSQL and through the HTTP API: one transaction, signed and sent
 * once. In the browser, with answers that really get lost: tools/demo-video/check-once.mjs.
 */
import * as crypto from 'crypto';
import { TransactionsService } from '../../src/transactions/transactions.service';
import { Answer, Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(120_000);

suite('the same request, sent again (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => {
    h = await Harness.start();
    b = await h.business();
    device = await h.certifiedDevice(b);
  });
  afterAll(async () => {
    await h?.stop();
  });

  const newKey = () => crypto.randomUUID();
  const post = (path: string, body: unknown, key?: string, token = b.admin.token): Promise<Answer> => h.api('POST', `/transactions${path}`, body, token, undefined, key === undefined ? {} : { 'Idempotency-Key': key });
  const poutine = (extra: Record<string, unknown> = {}) => ({ deviceId: device, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 1299, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP', ...extra });
  const count = () => h.prisma.transaction.count({ where: { operatorId: b.operatorId } });
  /** Runs `fn`, and says how many transactions it has added. */
  const added = async (fn: () => Promise<unknown>) => { const before = await count(); await fn(); return (await count()) - before; };

  it('gets the sale that was already issued, with its receipt', async () => {
    const key = newKey();
    const first = await post('', poutine(), key);
    expect(first).toMatchObject({ status: 201, body: { mevStatus: 'ACCEPTED', totalCents: 1494, warnings: [] } });
    const before = await h.prisma.device.findUniqueOrThrow({ where: { id: device } });
    expect(await added(async () => expect(await post('', poutine(), key)).toEqual(first))).toBe(0);
    expect((await h.prisma.device.findUniqueOrThrow({ where: { id: device } })).lastSeq).toBe(before.lastSeq);
    // What is the same does not depend on the order in which it is written.
    expect((await post('', Object.fromEntries(Object.entries(poutine()).reverse()), key)).body.id).toBe(first.body.id);
  });

  it('ten at the same instant: one sale, accepted once, and the next one follows it in the chain', async () => {
    const key = newKey();
    const answers: Answer[] = [];
    expect(await added(async () => { answers.push(...(await Promise.all(Array.from({ length: 10 }, () => post('', poutine(), key))))); })).toBe(1);
    expect([...new Set(answers.map((a) => `${a.status} ${a.body.mevStatus} ${a.body.id} ${a.body.mevTransactionNumber}`))]).toHaveLength(1);
    expect(answers[0]).toMatchObject({ status: 201, body: { mevStatus: 'ACCEPTED' } });
    const next = await post('', poutine(), newKey());
    expect(next.body).toMatchObject({ previousSignature: answers[0].body.signature, deviceSeq: answers[0].body.deviceSeq + 1, mevStatus: 'ACCEPTED' });
  });

  it('something else under the same key: nothing is issued, and the answer says what was', async () => {
    const key = newKey();
    const sale = (await post('', poutine(), key)).body;
    const other = await h.certifiedDevice(b);
    const refused = { status: 409, body: { error: 'already_issued', id: sale.id, noTrans: sale.noTrans, datTrans: sale.datTrans } };
    expect(await added(async () => {
      expect(await post('', poutine({ paymentMode: 'DEB' }), key)).toMatchObject(refused);
      expect(await post('', poutine({ deviceId: other }), key)).toMatchObject(refused);
      expect(await post(`/${sale.id}/cancel`, {}, key)).toMatchObject(refused);
    })).toBe(0);
    // At the same instant, from two devices, which do not wait for each other: one only.
    const twice = newKey();
    const answers: Answer[] = [];
    expect(await added(async () => { answers.push(...(await Promise.all([device, other].map((deviceId) => post('', poutine({ deviceId }), twice))))); })).toBe(1);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
  });

  it('a refused request has issued nothing: corrected, it goes through with the same key', async () => {
    const key = newKey();
    expect((await post('', poutine({ items: [{ description: 'Café offert', quantity: '1', unitPriceCents: 0, tax: 'FP' }] }), key)).status).toBe(422);
    expect(await post('', poutine(), key)).toMatchObject({ status: 201, body: { mevStatus: 'ACCEPTED' } });
  });

  it('while MEV-WEB is down: the same sale, still waiting to be sent', async () => {
    const key = newKey();
    await h.mevDown(true);
    try {
      const first = await post('', poutine(), key);
      expect(first).toMatchObject({ status: 201, body: { mevStatus: 'OFFLINE_PENDING', warnings: ['offline'] } });
      expect(await added(async () => expect(await post('', poutine(), key)).toEqual(first))).toBe(0);
    } finally {
      await h.mevDown(false);
    }
  });

  it('the server stopped after the signature, before the sending: sent again, the sale leaves', async () => {
    const key = newKey();
    const stopped = jest.spyOn(h.app.get(TransactionsService), 'submitDevice').mockRejectedValue(new Error('stopped'));
    expect(await added(async () => {
      expect((await post('', poutine(), key)).status).toBe(500);
      stopped.mockRestore();
      expect(await post('', poutine(), key)).toMatchObject({ status: 201, body: { mevStatus: 'ACCEPTED' } });
    })).toBe(1);
  });

  it('a refund is issued once, whole or in part', async () => {
    const sale = (await post('', poutine())).body;
    const key = newKey();
    const answers: Answer[] = [];
    expect(await added(async () => { answers.push(...(await Promise.all(Array.from({ length: 5 }, () => post(`/${sale.id}/cancel`, {}, key)))), await post(`/${sale.id}/cancel`, {}, key)); })).toBe(1);
    expect([...new Set(answers.map((a) => `${a.status} ${a.body.totalCents} ${a.body.id}`))]).toEqual([`200 -1494 ${answers[0].body.id}`]);
    expect((await post(`/${sale.id}/cancel`, {}, newKey())).status).toBe(400); // a second refund, this time
    expect(await h.prisma.auditLog.count({ where: { entityId: sale.id, eventType: 'TRANSACTION_CREDITED' } })).toBe(1);

    const two = (await post('', poutine({ items: ['Café', 'Tarte'].map((description) => ({ description, quantity: '1', unitPriceCents: 500, tax: 'FP' })) }))).body;
    const [again, coffee] = [newKey(), { itemIds: [two.items[0].id] }];
    expect(await added(async () => expect((await post(`/${two.id}/credit-note`, coffee, again)).body.id).toBe((await post(`/${two.id}/credit-note`, coffee, again)).body.id))).toBe(1);
  });

  it('a copy is issued once; another copy is another request', async () => {
    const sale = (await post('', poutine())).body;
    const key = newKey();
    const copy = { mode: 'RPR', printFormat: 'PAP' };
    expect(await added(async () => expect((await post(`/${sale.id}/reprint`, copy, key)).body.id).toBe((await post(`/${sale.id}/reprint`, copy, key)).body.id))).toBe(1);
    expect(await added(() => post(`/${sale.id}/reprint`, copy, newKey()))).toBe(1);
  });

  it('a bill is closed once, and the same request gets its receipt back instead of a refusal', async () => {
    const bill = (await post('', poutine({ documentKind: 'ADDITION', paymentMode: 'AUC' }))).body;
    const key = newKey();
    const paid = { outcome: 'PAID', paymentMode: 'DEB' };
    const answers: Answer[] = [];
    expect(await added(async () => { answers.push(...(await Promise.all([1, 2, 3].map(() => post(`/${bill.id}/close`, paid, key)))), await post(`/${bill.id}/close`, paid, key)); })).toBe(1);
    expect([...new Set(answers.map((a) => `${a.status} ${a.body.paymentMode} ${a.body.id}`))]).toEqual([`201 DEB ${answers[0].body.id}`]);
    expect(await post(`/${bill.id}/close`, paid, newKey())).toMatchObject({ status: 409, body: { error: 'bill_closed', closedBy: answers[0].body.id } }); // another screen
  });

  it('a bill is revised once, and the same request gets its new version back', async () => {
    const bill = (await post('', poutine({ documentKind: 'ADDITION', paymentMode: 'AUC' }))).body;
    const key = newKey();
    const more = { items: [{ description: 'Poutine double', unitPriceCents: 1899 }] };
    const answers: Answer[] = [];
    expect(await added(async () => { answers.push(...(await Promise.all([1, 2, 3].map(() => post(`/${bill.id}/revise`, more, key)))), await post(`/${bill.id}/revise`, more, key)); })).toBe(1);
    expect([...new Set(answers.map((a) => `${a.status} ${a.body.replaces} ${a.body.id}`))]).toEqual([`201 1 ${answers[0].body.id}`]);
    expect(await post(`/${bill.id}/revise`, more, newKey())).toMatchObject({ status: 409, body: { error: 'bill_replaced', replacedBy: answers[0].body.id } }); // another screen
  });

  it('a sale left unpaid or given up is sent once, and never after the same entry was issued', async () => {
    const entry = { deviceId: device, items: poutine().items };
    const key = newKey();
    const first = await post('/without-payment', { outcome: 'UNPAID', ...entry }, key);
    expect(first).toMatchObject({ status: 201, body: { printMode: 'PSP', mevStatus: 'ACCEPTED' } });
    expect(await added(async () => expect(await post('/without-payment', { outcome: 'UNPAID', ...entry }, key)).toEqual(first))).toBe(0);
    const issued = newKey(); // the answer of the sale was lost: the person gives the entry up, with the key of that entry
    const sale = (await post('', poutine(), issued)).body;
    expect(await added(async () => expect(await post('/without-payment', { outcome: 'ABANDONED', ...entry }, issued)).toMatchObject({ status: 409, body: { error: 'already_issued', id: sale.id } }))).toBe(0);
  });

  it('a key belongs to one business, and has a form; without one, every request is a sale', async () => {
    const other = await h.business();
    const theirs = await h.certifiedDevice(other);
    const key = newKey();
    const mine = (await post('', poutine(), key)).body;
    expect(await post('', poutine({ deviceId: theirs }), key, other.admin.token)).toMatchObject({ status: 201, body: { operatorId: other.operatorId } });
    expect((await post(`/${mine.id}/cancel`, {}, key, other.admin.token)).status).toBe(404);
    for (const bad of ['court', 'x'.repeat(65), 'une clé avec espaces']) expect([bad, (await post('', poutine(), encodeURI(bad))).status]).toEqual([bad, 400]);
    expect(await added(async () => { await post('', poutine()); await post('', poutine()); })).toBe(2);
  });
});
