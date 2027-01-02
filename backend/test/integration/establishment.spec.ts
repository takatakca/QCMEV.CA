/** The trade name and the address of the establishment, from the settings to the invoice, on PostgreSQL and through the API. */
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(120_000);

suite('the establishment on an invoice (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => {
    h = await Harness.start();
  });
  beforeEach(async () => {
    b = await h.business('Chez Ada');
    device = await h.certifiedDevice(b);
  });
  afterAll(async () => {
    await h?.stop();
  });

  const sell = async (on = device) => (await h.sell(b.admin.token, on)).body;
  /** The lines above the first dashed one. */
  const top = (receipt: any): string[] => receipt.text80mm.slice(0, receipt.text80mm.findIndex((l: string) => l.startsWith('---'))).map((l: string) => l.trim());
  const receipt = (id: string) => h.ok('GET', `/transactions/${id}/receipt`, undefined, b.admin.token);
  const settings = (body: object, token = b.admin.token) => h.api('PUT', '/operators/me', body, token);
  const place = (establishment: object, on = device, token = b.admin.token) => h.api('PUT', `/devices/${on}`, { establishment }, token);
  const todo = async () => (await h.ok('GET', '/operators/mev-status', undefined, b.admin.token)).attention.map((a: any) => a.code);

  it('is on every invoice; a move changes the next ones only, never the copies of the others', async () => {
    const sale = await sell();
    expect(top(sale.receipt)).toEqual(['Chez Ada', '1 rue Exemple', 'Montréal (Québec) H2X 1Y4']);

    const moved = await settings({ name: ' Ada  et fils ', address: '200 boulevard Nouveau', city: 'Laval', postalCode: 'h7a1a1' });
    expect(moved).toMatchObject({ status: 200, body: { name: 'Ada et fils', postalCode: 'H7A 1A1', addressComplete: true, invoiceHeader: ['Ada et fils', '200 boulevard Nouveau', 'Laval (Québec) H7A 1A1'] } });
    expect(top((await sell()).receipt)).toEqual(moved.body.invoiceHeader);

    expect(top(await receipt(sale.id))).toEqual(top(sale.receipt));
    for (const mode of ['RPR', 'DUP']) expect([mode, top((await h.ok('POST', `/transactions/${sale.id}/reprint`, { mode }, b.admin.token)).receipt)]).toEqual([mode, top(sale.receipt)]);
    // A credit note is a new document: it says where the business is now.
    expect(top((await h.ok('POST', `/transactions/${sale.id}/cancel`, {}, b.admin.token)).receipt)).toEqual(moved.body.invoiceHeader);
  });

  it('a device may be in another establishment, or in a food truck', async () => {
    const other = await h.certifiedDevice(b);
    const laval = await place({ place: 'OWN', name: 'Ada à Laval', address: '2 rue Autre', city: 'Laval', postalCode: 'H7A 1A1' }, other);
    expect(laval).toMatchObject({ status: 200, body: { establishment: { place: 'OWN', name: 'Ada à Laval', addressComplete: true, invoiceHeader: ['Ada à Laval', '2 rue Autre', 'Laval (Québec) H7A 1A1'] } } });
    expect(top((await sell(other)).receipt)).toEqual(laval.body.establishment.invoiceHeader);
    expect(top((await sell()).receipt)[1]).toBe('1 rue Exemple'); // the first device has not moved
    const report = await h.ok('POST', '/reports/user-report', { year: new Date().getFullYear(), deviceId: other }, b.admin.token);
    expect(JSON.stringify(report)).toContain('2, rue Autre, Laval, H7A 1A1');

    expect(top(((await place({ place: 'TRUCK' }, other)), await sell(other)).receipt)).toEqual(['Chez Ada']);
    await place({ place: 'BUSINESS' }, other);
    expect(top((await sell(other)).receipt)).toEqual(['Chez Ada', '1 rue Exemple', 'Montréal (Québec) H2X 1Y4']);
    const listed = await h.ok('GET', '/devices', undefined, b.admin.token);
    expect(listed.map((d: any) => d.establishment.place)).toEqual(['BUSINESS', 'BUSINESS']);
    expect(JSON.stringify(listed)).not.toContain('operator');
  });

  it('goes with every transaction, as the document says it: its name, its number and its postal code', async () => {
    const sent = async (id: string) => { const t = await h.prisma.transaction.findUniqueOrThrow({ where: { id } }); const { nomMandt, docAdr } = t.requestJson as any; return [t.mevStatus, nomMandt, docAdr]; };
    const sale = await sell();
    expect(await sent(sale.id)).toEqual(['ACCEPTED', 'Chez Ada', { docNoCiviq: '1', docCp: 'H2X1Y4' }]);
    await settings({ address: '200 boulevard Nouveau', city: 'Laval', postalCode: 'H7A 1A1' });
    const copy = await h.ok('POST', `/transactions/${sale.id}/reprint`, { mode: 'RPR' }, b.admin.token);
    expect(await sent(copy.id)).toEqual(await sent(sale.id));
    expect(await sent((await sell()).id)).toEqual(['ACCEPTED', 'Chez Ada', { docNoCiviq: '200', docCp: 'H7A1A1' }]);
    await place({ place: 'TRUCK' });
    expect(await sent((await sell()).id)).toEqual(['ACCEPTED', 'Chez Ada', undefined]);
  });

  it('an incomplete address is on the list of what to settle, until every device has one or is a food truck', async () => {
    expect(await todo()).not.toContain('addressMissing');
    expect(await settings({ postalCode: '' })).toMatchObject({ status: 200, body: { postalCode: null, addressComplete: false } });
    expect(await todo()).toContain('addressMissing');
    await place({ place: 'TRUCK' });
    expect(await todo()).not.toContain('addressMissing');
    await place({ place: 'BUSINESS' });
    await settings({ postalCode: 'H2X 1Y4' });
    expect(await todo()).not.toContain('addressMissing');
  });

  it('what is wrong is refused, and nothing changes', async () => {
    const before = await h.ok('GET', '/operators/me', undefined, b.admin.token);
    for (const body of [{ postalCode: '90210' }, { name: ' ' }, { address: 'x'.repeat(301) }, { email: 'pas un courriel' }]) expect([body, (await settings(body)).status]).toEqual([body, 400]);
    for (const e of [{ place: 'OWN', address: '2 rue Autre' }, { place: 'AILLEURS' }, {}]) expect([e, (await place(e)).status]).toEqual([e, 400]);
    const { token: cashier } = await h.staff(b);
    expect([(await settings({ city: 'Laval' }, cashier)).status, (await place({ place: 'TRUCK' }, device, cashier)).status]).toEqual([403, 403]);
    const stranger = await h.business();
    expect((await place({ place: 'TRUCK' }, device, stranger.admin.token)).status).toBe(404);
    expect(await h.ok('GET', '/operators/me', undefined, b.admin.token)).toEqual(before);
    expect((await h.ok('GET', `/devices/${device}`, undefined, b.admin.token)).establishment.place).toBe('BUSINESS');
  });

  it('a document issued before its establishment was kept shows the present one', async () => {
    const sale = await sell();
    await h.prisma.$executeRaw`UPDATE "Transaction" SET "establishment" = NULL WHERE id = ${sale.id}`;
    await settings({ city: 'Laval' });
    expect(top(await receipt(sale.id))[2]).toBe('Laval (Québec) H2X 1Y4');
  });
});
