/**
 * Printing a document from the dashboard, on PostgreSQL and through the HTTP API: the original once, copies as transactions
 * of their own with their own support. What the paper looks like is checked in Chromium (tools/demo-video/check-print.mjs).
 */
import { Business, Harness, RUN_DB, hex } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(120_000);

suite('printing (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  let cashier: string;
  let cashierName: string;
  beforeAll(async () => {
    h = await Harness.start();
    b = await h.business();
    device = await h.certifiedDevice(b);
    ({ token: cashier, fullName: cashierName } = await h.staff(b));
  });
  afterAll(async () => {
    await h?.stop();
  });

  const sell = (extra: Record<string, unknown> = {}) =>
    h.ok('POST', '/transactions', { deviceId: device, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 1299, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP', ...extra }, cashier);
  const printed = (id: string, body: unknown = {}, token = cashier) => h.api('POST', `/transactions/${id}/printed`, body, token);
  const trail = async (id: string) => (await h.ok('GET', '/operators/audit?type=TRANSACTION_REPRINTED', undefined, b.admin.token)).entries.filter((e: any) => e.entityType === 'Transaction' && e.description.includes(id));

  it('an invoice is printed once; the next time it is a reproduction', async () => {
    const sale = await sell();
    expect(await h.ok('GET', `/transactions/${sale.id}`, undefined, cashier)).toMatchObject({ printedAt: null, paper: 'ready' });
    const first = await printed(sale.id);
    expect(first).toMatchObject({ status: 200, body: { printedAt: expect.any(String) } });
    expect(await printed(sale.id)).toMatchObject({ status: 409, body: { error: 'already_printed', printedAt: first.body.printedAt } });
    expect(await printed(sale.id, {}, b.admin.token)).toMatchObject({ status: 409 }); // a manager too
    expect(await h.ok('GET', `/transactions/${sale.id}`, undefined, cashier)).toMatchObject({ printedAt: first.body.printedAt, paper: 'printed' });

    const copy = await h.ok('POST', `/transactions/${sale.id}/reprint`, { mode: 'RPR' }, cashier);
    expect(copy).toMatchObject({ printMode: 'RPR', printFormat: 'PAP', relatedTransactionId: sale.id, mevStatus: 'ACCEPTED', printedAt: null });
    expect(copy.receipt.text80mm.map((l: string) => l.trim())).toContain('REPRODUCTION');
    expect((await printed(copy.id)).status).toBe(200); // the copy is a document of its own, printed once too
    expect((await printed(copy.id)).status).toBe(409);
  });

  it('two screens at the same instant: only one prints', async () => {
    const sale = await sell();
    const answers = await Promise.all(Array.from({ length: 6 }, () => printed(sale.id)));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409, 409, 409, 409, 409]);
    expect(answers.filter((a) => a.status === 409).every((a) => a.body.error === 'already_printed')).toBe(true);
  });

  it('nothing came out of the printer: the same document again, and the activity log says who', async () => {
    const sale = await sell();
    const first = (await printed(sale.id)).body.printedAt;
    expect(await printed(sale.id, { again: true })).toMatchObject({ status: 200, body: { printedAt: first } });
    const [entry] = (await h.ok('GET', '/operators/audit?type=TRANSACTION_REPRINTED', undefined, b.admin.token)).entries;
    expect(entry).toMatchObject({ action: 'printedAgain', severity: 'WARNING', by: { name: cashierName }, description: expect.stringContaining(`transaction ${sale.noTrans} of ${sale.civilDate}`) });
    expect(await h.prisma.transaction.count({ where: { relatedTransactionId: sale.id } })).toBe(0); // no new transaction
  });

  it('an electronic invoice, or a receipt the customer did not need, does not go to the printer: a paper copy is a reproduction on paper', async () => {
    const addition = await sell({ documentKind: 'ADDITION' });
    await printed(addition.id);
    const notNeeded = await h.ok('POST', `/transactions/${addition.id}/close`, { outcome: 'PAID', paymentMode: 'DEB', printFormat: 'NON' }, cashier);
    for (const sale of [await sell({ printFormat: 'ELE' }), notNeeded]) {
      expect((await h.ok('GET', `/transactions/${sale.id}`, undefined, cashier)).paper).toBe('none');
      for (const body of [{}, { again: true }]) expect(await printed(sale.id, body)).toMatchObject({ status: 409, body: { error: 'not_on_paper' } });
      const copy = await h.ok('POST', `/transactions/${sale.id}/reprint`, { mode: 'RPR', printFormat: 'PAP' }, cashier);
      expect([copy.printFormat, copy.requestJson.formImpr, copy.mevStatus]).toEqual(['PAP', 'PAP', 'ACCEPTED']); // what MEV-WEB was told
      expect(copy.receipt.electronic).toBeNull();
      expect((await printed(copy.id)).status).toBe(200);
    }
    const both = await sell({ printFormat: 'PEL' });
    expect((await printed(both.id)).status).toBe(200);
    expect((await h.ok('POST', `/transactions/${both.id}/reprint`, { mode: 'DUP' }, cashier)).printFormat).toBe('PEL'); // unchanged when not said
    expect((await h.api('POST', `/transactions/${both.id}/reprint`, { mode: 'RPR', printFormat: 'PDF' }, cashier)).status).toBe(400);
  });

  it('no paper for a customer who left without paying, nor for an abandoned entry', async () => {
    const sale = await sell();
    for (const printMode of ['PSP', 'ANN'] as const) {
      await h.prisma.transaction.update({ where: { id: sale.id }, data: { printMode } });
      expect([printMode, (await printed(sale.id)).body.error]).toEqual([printMode, 'not_on_paper']);
    }
    await h.prisma.transaction.update({ where: { id: sale.id }, data: { printMode: 'FAC' } });
  });

  it('a sale of Food Hub is printed by Food Hub, its refund from the dashboard by the dashboard', async () => {
    const sale = await sell();
    const auto = await h.prisma.sEVUser.create({ data: { operatorId: b.operatorId, username: `foodhub-auto.${hex(4)}`, firstName: 'Food Hub', lastName: 'auto', role: 'SYSTEM', mevUserName: 'FOODHUB-AUTO' } });
    await h.prisma.transaction.update({ where: { id: sale.id }, data: { userId: auto.id } });
    expect((await h.ok('GET', `/transactions/${sale.id}`, undefined, cashier)).paper).toBe('elsewhere');
    for (const body of [{}, { again: true }]) expect(await printed(sale.id, body)).toMatchObject({ status: 409, body: { error: 'printed_elsewhere' } });
    const credit = await h.ok('POST', `/transactions/${sale.id}/cancel`, {}, b.admin.token);
    expect((await printed(credit.id)).status).toBe(200);
  });

  it('a credit note and an addition are printed once as well', async () => {
    const sale = await sell();
    const credit = await h.ok('POST', `/transactions/${sale.id}/cancel`, {}, b.admin.token);
    const addition = await sell({ documentKind: 'ADDITION', paymentMode: 'AUC' });
    for (const id of [credit.id, addition.id]) expect([(await printed(id)).status, (await printed(id)).status]).toEqual([200, 409]);
  });

  it('only for the people of the business, and with a well-formed request', async () => {
    const sale = await sell();
    const other = await h.business();
    expect((await printed(sale.id, {}, other.admin.token)).status).toBe(404);
    expect((await printed(sale.id, {}, '')).status).toBe(401);
    expect((await printed(sale.id, { again: 'oui' })).status).toBe(400);
    expect((await h.ok('GET', `/transactions/${sale.id}`, undefined, cashier)).printedAt).toBeNull();
    expect((await printed(sale.id, { again: true })).status).toBe(200); // « again » before any print: simply the first one
    expect((await trail(`transaction ${sale.noTrans} `))).toHaveLength(0);
  });
});
