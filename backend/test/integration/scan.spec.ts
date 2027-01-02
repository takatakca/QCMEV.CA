/** A customer comes back with their invoice: its QR code finds the document (src/transactions/sales.ts, scanned), against the whole API and PostgreSQL. */
import { Harness, hex, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(60_000);

/** What a code reader types when it believes that the keyboard is American, and the register has a French-Canadian one. */
const onFrenchKeyboard = (text: string) => text.replace(/[/?'"`\\[\]{}<>]/g, (c) => ({ '/': 'é', '?': 'É', "'": 'è', '"': 'È', '`': '#', '\\': '<', '[': '^', ']': '¸', '{': '^', '}': '¨', '<': "'", '>': '.' })[c] ?? c);

suite('the QR code of an invoice (database + local simulator)', () => {
  let h: Harness;
  beforeAll(async () => { h = await Harness.start(); });
  afterAll(async () => { await h?.stop(); });

  const scan = (content: unknown, token: string) => h.api('POST', '/transactions/scanned', { content }, token);
  const linkOf = async (id: string, token: string): Promise<string> => (await h.ok('GET', `/transactions/${id}/receipt`, undefined, token)).qr.content;

  it('opens the document that it is printed on: the sale, its copy, its credit note, an addition; for everyone who works there', async () => {
    const b = await h.business();
    const device = await h.certifiedDevice(b);
    const cashier = await h.staff(b);
    const sale = (await h.sell(cashier.token, device)).body;
    const copy = await h.ok('POST', `/transactions/${sale.id}/reprint`, { mode: 'RPR' }, cashier.token);
    const refund = await h.ok('POST', `/transactions/${sale.id}/credit-note`, { full: true }, b.admin.token);
    const bill = await h.ok('POST', '/transactions', { deviceId: device, items: [{ description: 'Souper', quantity: '1', unitPriceCents: 4000, tax: 'FP' }], documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '4' }, cashier.token);
    const before = await h.prisma.transaction.count({ where: { operatorId: b.operatorId } });
    const ids = [sale, copy, refund, bill].map((d: any) => d.id);
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) {
      const link = await linkOf(id, cashier.token);
      expect(await scan(link, cashier.token)).toEqual({ status: 200, body: { id } });
      expect((await scan(` ${link}\r\n`, cashier.token)).body).toEqual({ id }); // what a reader adds
      const typed = onFrenchKeyboard(link);
      expect(typed).toMatch(/^http:éé/);
      expect((await scan(typed, cashier.token)).body).toEqual({ id });
    }
    expect(await h.prisma.transaction.count({ where: { operatorId: b.operatorId } })).toBe(before); // it finds, and issues nothing
  });

  it('the invoice of another business, or of another register system: it says so, and nothing more', async () => {
    const [b, other] = [await h.business(), await h.business()];
    const sale = (await h.sell(other.admin.token, await h.certifiedDevice(other))).body;
    const link = await linkOf(sale.id, other.admin.token);
    for (const text of [link, onFrenchKeyboard(link), `https://qr.exemple.ca/?f=${hex(60)}`]) {
      const r = await scan(text, b.admin.token);
      expect([r.status, r.body.error]).toEqual([404, 'scan_elsewhere']);
      expect(JSON.stringify(r.body)).not.toContain(sale.id);
    }
    expect((await scan(link, '')).status).toBe(401);
  });

  it('something else than an invoice', async () => {
    const { admin } = await h.business();
    for (const text of ['', 'https://exemple.ca/menu', 'WIFI:S:Le resto;T:WPA;P:motdepasse;;', '0628915040012', `BEGIN:VCARD\n${'x'.repeat(200)}\nEND:VCARD`]) {
      expect([text.slice(0, 20), (await scan(text, admin.token)).body.error]).toEqual([text.slice(0, 20), 'scan_not_invoice']);
    }
    for (const content of [undefined, null, 12, { a: 1 }, 'x'.repeat(4001)]) expect((await scan(content, admin.token)).status).toBe(400);
  });

  it('is read through its index, whatever the number of sales', async () => {
    const plan = await h.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL enable_seqscan = off'); // a small table is read whole otherwise
      return tx.$queryRawUnsafe<Array<Record<string, string>>>(`EXPLAIN SELECT id FROM "Transaction" WHERE "qrContent" IN ('a', 'b')`);
    });
    expect(plan.map((l) => Object.values(l)[0]).join('\n')).toContain('Transaction_qrContent_idx');
  });
});
