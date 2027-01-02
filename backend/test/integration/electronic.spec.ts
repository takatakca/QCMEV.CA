/** Handing over an electronic document: the PDF, once, and what the user report says of it, on PostgreSQL and through the API. */
import { Business, hex, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(120_000);

suite('an electronic document (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  let cashier: string;
  beforeAll(async () => {
    h = await Harness.start();
    b = await h.business('Chez Ada');
    device = await h.certifiedDevice(b);
    ({ token: cashier } = await h.staff(b));
  });
  afterAll(async () => {
    await h?.stop();
  });

  const sell = (extra: object = {}) =>
    h.ok('POST', '/transactions', { deviceId: device, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 1299, tax: 'FP' }], paymentMode: 'DEB', printFormat: 'ELE', serviceType: 'CMP', ...extra }, cashier);
  const sent = (id: string, body: object, token = cashier) => h.api('POST', `/transactions/${id}/sent`, body, token);
  const state = async (id: string) => { const t = await h.ok('GET', `/transactions/${id}`, undefined, cashier); return [t.paper, t.electronic, t.sentTo]; };

  it('is a PDF with a name, for the people of the business only', async () => {
    const sale = await sell();
    const r = await h.raw('GET', `/transactions/${sale.id}/receipt.pdf`, cashier);
    expect([r.status, r.headers.get('content-type')]).toEqual([200, 'application/pdf']);
    expect(r.headers.get('content-disposition')).toBe(`inline; filename="facture-${sale.noTrans}-${sale.civilDate.replace(/(....)(..)(..)/, '$1-$2-$3')}.pdf"`);
    const pdf = Buffer.from(await r.arrayBuffer());
    expect([pdf.subarray(0, 8).toString(), pdf.subarray(-6).toString()]).toEqual(['%PDF-1.4', '%%EOF\n']);
    expect((await h.raw('GET', `/transactions/${sale.id}/receipt.pdf`, '')).status).toBe(401);
    expect((await h.raw('GET', `/transactions/${sale.id}/receipt.pdf`, (await h.business()).admin.token)).status).toBe(404);
    const credit = await h.ok('POST', `/transactions/${sale.id}/cancel`, {}, b.admin.token);
    expect((await h.raw('GET', `/transactions/${credit.id}/receipt.pdf`, cashier)).headers.get('content-disposition')).toMatch(/filename="note-de-credit-\d+-/);
  });

  it('is sent once; the next time it is a reproduction', async () => {
    const sale = await sell();
    expect(await state(sale.id)).toEqual(['none', 'ready', null]);
    const answers = await Promise.all(Array.from({ length: 5 }, () => sent(sale.id, { to: 'jean.tremblay@example.test' }))); // five screens at once
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409, 409, 409, 409]);
    expect(answers.find((a) => a.status === 409)!.body.error).toBe('already_sent');
    expect(await state(sale.id)).toEqual(['none', 'sent', 'jean******']);
    const copy = await h.ok('POST', `/transactions/${sale.id}/reprint`, { mode: 'RPR', printFormat: 'ELE' }, cashier);
    expect(copy.receipt.electronic.lines.map((l: string) => l.trim())).toContain('REPRODUCTION');
    expect((await sent(copy.id, { to: '514 555-1234' })).body).toMatchObject({ sentTo: '******1234' });
  });

  it('only the mask of the address is kept, and the user report shows it', async () => {
    const name = `cliente${hex(4)}`;
    const sale = await sell();
    await sent(sale.id, { to: ` ${name}@example.test ` });
    const report = await h.ok('POST', '/reports/user-report', { year: Number(sale.civilDate.slice(0, 4)) }, b.admin.token);
    expect(JSON.stringify(report)).toContain('Destinataire : clie******');
    const everywhere = JSON.stringify([await h.prisma.transaction.findUnique({ where: { id: sale.id } }), await h.prisma.auditLog.findMany({ where: { operatorId: b.operatorId } }), await h.prisma.mevRequestLog.findMany({ where: { operatorId: b.operatorId } })]);
    expect(everywhere).not.toContain(name);
  });

  it('it had not arrived: sent again to the right address, and the activity log says who', async () => {
    const sale = await sell();
    await sent(sale.id, { to: 'jaen@example.test' });
    expect(await sent(sale.id, { to: 'jean@example.test', again: true })).toMatchObject({ status: 200, body: { sentTo: 'jean******' } });
    const [entry] = (await h.ok('GET', '/operators/audit?type=TRANSACTION_REPRINTED', undefined, b.admin.token)).entries;
    expect(entry).toMatchObject({ action: 'sentAgain', severity: 'WARNING', description: expect.stringContaining(`transaction ${sale.noTrans} of`) });
  });

  it('on paper and electronically: each once. On paper only, only recorded, or for nobody: nothing to send', async () => {
    const both = await sell({ printFormat: 'PEL' });
    expect(await state(both.id)).toEqual(['ready', 'ready', null]);
    expect([(await sent(both.id, { to: 'a@b.ca' })).status, (await h.api('POST', `/transactions/${both.id}/printed`, {}, cashier)).status]).toEqual([200, 200]);
    const unpaid = await h.ok('POST', '/transactions/without-payment', { outcome: 'UNPAID', deviceId: device, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 1299, tax: 'FP' }] }, cashier);
    for (const id of [(await sell({ printFormat: 'PAP' })).id, (await sell({ documentKind: 'ADDITION', printFormat: 'NON' })).id, unpaid.id]) {
      expect((await state(id))[1]).toBe('none');
      expect(await sent(id, { to: 'a@b.ca' })).toMatchObject({ status: 409, body: { error: 'not_electronic' } });
      expect((await h.raw('GET', `/transactions/${id}/receipt.pdf`, cashier)).status).toBe(409);
    }
  });

  it('what is not an address is refused, and a stranger finds nothing', async () => {
    const sale = await sell();
    for (const to of ['jean', 'jean@', '555-1234', '', undefined, 'a@b.ca c@d.ca']) expect([to, (await sent(sale.id, { to })).status]).toEqual([to, 400]);
    expect((await sent(sale.id, { to: 'a@b.ca' }, (await h.business()).admin.token)).status).toBe(404);
    for (const to of ['+1 (514) 555-1234', '5145551234', ' jean@example.test']) expect([to, (await sent(sale.id, { to, again: true })).status]).toEqual([to, 200]);
  });
});
