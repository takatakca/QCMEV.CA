/** Closing a register over a real PostgreSQL: each sale in one closing, who sees what, two people at once, a count corrected. */
import { ClosingsService } from '../../src/closings/closings';
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('closing a register', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  let cashier: Awaited<ReturnType<Harness['staff']>>;
  beforeAll(async () => { h = await Harness.start(); }, 60_000);
  afterAll(() => h.stop());
  beforeEach(async () => {
    b = await h.business();
    cashier = await h.staff(b);
    device = await h.certifiedDevice(b);
  });

  const call = (method: string, path: string, body?: object, token = b.admin.token) => h.api(method, `/closings${path}`, body, token);
  const sell = (unitPriceCents: number, extra: object = {}, token = b.admin.token) => h.ok('POST', '/transactions', { deviceId: device, items: [{ description: 'Poutine', quantity: '1', unitPriceCents, tax: 'FP' }], paymentMode: 'ARG', ...extra }, token);
  const current = async (token?: string) => (await call('GET', `/current?deviceId=${device}`, undefined, token)).body;
  const count = (now: any, body: object = {}) => ({ deviceId: device, from: now.from, upTo: now.upTo, floatCents: now.floatCents, countedCents: 10000, leftCents: 5000, ...body });
  const close = async (body: object = {}, token = b.admin.token) => (await call('POST', '', count(await current(token), body), token)).body;

  it('what should be in the drawer: cash sales to the nearest five cents, minus cash refunds and what was taken out', async () => {
    const first = await sell(1080); // 12,42 $
    await sell(5000, { paymentMode: 'CRE', tipCents: 900 });
    await sell(2000, { documentKind: 'ADDITION', paymentMode: 'AUC' });
    await sell(700, { training: true });
    await h.ok('POST', `/transactions/${first.id}/reprint`, { mode: 'RPR' }, b.admin.token);
    const back = await sell(3000, { paymentMode: 'DEB' });
    await h.ok('POST', `/transactions/${back.id}/credit-note`, { full: true, paymentMode: 'ARG' }, b.admin.token); // 34,49 $
    const now = await current();
    expect(now).toMatchObject({ from: 0, upTo: 7, since: null, floatCents: 0, receipts: 3, creditNotes: 1, openBills: 1, waiting: 0, summary: { cashCents: 1240 - 3450, tipCents: 900, totalCents: 1242 + 5749 } });
    const c = (await call('POST', '', count(now, { floatCents: 20000, paidOutCents: 2500, countedCents: 15300, leftCents: 15000, note: ' Achat de  pain ' }))).body;
    expect(c).toMatchObject({ number: 1, closedBy: 'Ada Essai', expectedCents: 20000 - 2210 - 2500, differenceCents: 10, depositCents: 300, note: 'Achat de pain', canRecount: true, recountedAt: null });
    const text = c.text80mm.join('\n');
    for (const l of ["Ce n'est pas une facture", 'Transactions 1 à 7', 'PAR PERSONNE', 'Ada Essai (3)', 'Note : Achat de pain']) expect(text).toContain(l);
    expect(text).toMatch(/ÉCART +\+0,10 \$/);
  });

  it('each sale is in one closing: the next one starts where it ended, with what was left in the drawer', async () => {
    await sell(1000);
    const shown = await current();
    const late = await sell(2000); // while the money is being counted
    const one = (await call('POST', '', count(shown))).body;
    const now = await current();
    expect(now).toMatchObject({ from: shown.upTo, upTo: late.deviceSeq, floatCents: 5000, receipts: 1, summary: { totalCents: 2300 } });
    expect(new Date(now.since).getTime()).toBe(new Date(one.closedAt).getTime());
    const two = await close({ floatCents: 4000 });
    expect(two).toMatchObject({ number: 2, expectedCents: 4000 + 2300 });
    expect(two.text80mm.join('\n')).toMatch(/laissé la fois précédente +50,00 \$/);
    expect(await close()).toMatchObject({ number: 3, expectedCents: 5000, text80mm: expect.arrayContaining(['Aucune transaction depuis la précédente']) });
  });

  it('the first shift begins at four in the morning, not with every sale ever made', async () => {
    await sell(1000);
    const service = h.app.get(ClosingsService);
    const admin = { sub: b.admin.id, operatorId: b.operatorId, role: 'ADMIN' } as any;
    const { createdAt } = await h.prisma.transaction.findFirstOrThrow({ where: { deviceId: device } });
    expect(await service.current(admin, device, createdAt)).toMatchObject({ from: 0, receipts: 1 });
    const later = new Date(createdAt.getTime() + 48 * 3600_000);
    const next = await service.current(admin, device, later);
    expect(next).toMatchObject({ from: 1, upTo: 1, receipts: 0 });
    await expect(service.close(admin, count({ ...next, from: 0 }) as any, later)).rejects.toMatchObject({ status: 409 }); // nobody chooses where it starts
  });

  it('a cashier counts before knowing, then sees the difference; only their own closings', async () => {
    await sell(1000, {}, cashier.token);
    const now = await current(cashier.token);
    expect(now.summary).toBeUndefined();
    expect(JSON.stringify(now)).not.toMatch(/expected|cashCents|1150/);
    const hers = (await call('POST', '', count(now, { countedCents: 1100, leftCents: 0 }), cashier.token)).body;
    expect(hers).toMatchObject({ differenceCents: -50, closedBy: cashier.fullName });
    expect(hers.text80mm.join('\n')).not.toContain('PAR PERSONNE');
    const boss = await close();
    expect((await call('GET', '', undefined, cashier.token)).body).toMatchObject({ total: 1, items: [{ id: hers.id, number: 1, register: 'Caisse', differenceCents: -50, closedBy: cashier.fullName }] });
    expect((await call('GET', `/${boss.id}`, undefined, cashier.token)).status).toBe(404);
    expect((await call('GET', `?deviceId=${device}`)).body).toMatchObject({ total: 2, items: [{ number: 2 }, { number: 1 }] });
    expect((await call('GET', `/${hers.id}`)).body.text80mm.join('\n')).toContain('PAR PERSONNE');
  });

  it('two people close the same register at once: one closing', async () => {
    await sell(1000);
    const now = await current();
    const answers = await Promise.all([call('POST', '', count(now)), call('POST', '', count(now), cashier.token)]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
    expect(answers.find((a) => a.status === 409)!.body.error).toBe('closed_meanwhile');
    expect(await h.prisma.registerClosing.count({ where: { deviceId: device } })).toBe(1);
  });

  it('a typing mistake: the last closing is counted again, by its author or a manager; the page and the log keep the first count', async () => {
    await sell(1000);
    const c = await close({ countedCents: 11500, leftCents: 0 }, cashier.token);
    const fixed = { floatCents: 0, countedCents: 1150, leftCents: 1000 };
    const other = (await h.staff(b)).token;
    expect((await call('PUT', `/${c.id}`, fixed, other)).status).toBe(404);
    expect((await call('PUT', `/${c.id}`, fixed, cashier.token)).body).toMatchObject({ id: c.id, number: 1, countedCents: 1150, differenceCents: 0, depositCents: 150, recountedAt: expect.any(String) });
    expect((await current()).floatCents).toBe(1000);
    const twice = await call('PUT', `/${c.id}`, { ...fixed, countedCents: 1100 });
    expect(twice.body.text80mm.join('\n')).toMatch(/Recomptée le .+\n {2}premier compte +115,00 \$/);
    await close();
    expect(await call('PUT', `/${c.id}`, fixed)).toMatchObject({ status: 409, body: { error: 'not_last' } });
    const log = await h.prisma.auditLog.findMany({ where: { operatorId: b.operatorId, entityType: 'RegisterClosing' }, orderBy: { createdAt: 'asc' }, select: { description: true, userId: true } });
    expect(log).toEqual([
      { userId: cashier.id, description: 'closing 1: counted 115.00, expected 11.50' },
      { userId: cashier.id, description: 'closing 1: counted 11.50, expected 11.50; before: counted 115.00, expected 11.50' },
      { userId: b.admin.id, description: 'closing 1: counted 11.00, expected 11.50; before: counted 11.50, expected 11.50' },
      { userId: b.admin.id, description: 'closing 2: counted 100.00, expected 10.00' },
    ]);
  });

  it('a corrected receipt leaves in the drawer what the customer paid in the end', async () => {
    const wrong = await sell(13540, { tipCents: 500 });
    await h.ok('POST', `/transactions/${wrong.id}/correct`, { items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 1849, tax: 'FP' }], paymentMode: 'ARG', tipCents: 300 }, b.admin.token);
    expect((await current()).summary).toMatchObject({ cashCents: 2425, tipCents: 300, totalCents: 2125 });
  });

  describe('what MEV-WEB refused (transactions/refused.ts): its money moved once', () => {
    const refused = async (work: () => Promise<any>) => {
      await h.ok('POST', '/mev-simulator/_control', { refuseNext: 1 });
      const tx = await work();
      expect(tx.mevStatus).toBe('REJECTED');
      return tx;
    };
    const redo = (id: string) => h.ok('POST', `/transactions/${id}/redo`, {}, b.admin.token);
    const settle = (id: string, how: string) => h.ok('POST', `/transactions/${id}/settle`, { how }, b.admin.token);
    const drawer = async () => (({ receipts, creditNotes, cashCents }) => ({ receipts, creditNotes, cashCents }))((await current()).summary);

    it('done again in the same shift: one sale, of the person who made it', async () => {
      const sale = await refused(() => sell(1000, {}, cashier.token));
      expect(await drawer()).toEqual({ receipts: 1, creditNotes: 0, cashCents: 1150 });
      await redo(sale.id);
      expect(await drawer()).toEqual({ receipts: 1, creditNotes: 0, cashCents: 1150 });
      expect((await current()).summary.people).toEqual([expect.objectContaining({ userId: cashier.id, receipts: 1 })]);
    });

    it('done again the next day, even twice: nothing more in the drawer of that day', async () => {
      const sale = await refused(() => sell(1000));
      expect(await close()).toMatchObject({ expectedCents: 1150 });
      const again = await refused(() => redo(sale.id));
      await close();
      await redo(again.id);
      await sell(2000);
      expect(await drawer()).toEqual({ receipts: 1, creditNotes: 0, cashCents: 2300 });
    });

    it('done again while the drawer is being counted: in this closing, and not in the next one', async () => {
      const sale = await refused(() => sell(1000));
      const shown = await current();
      await redo(sale.id);
      expect((await call('POST', '', count(shown, { floatCents: 0 }))).body).toMatchObject({ expectedCents: 1150 });
      expect(await drawer()).toEqual({ receipts: 0, creditNotes: 0, cashCents: 0 });
    });

    it('done again by hand, on the same bill: linked too; nothing to send: nothing in the drawer', async () => {
      const bill = await sell(1000, { documentKind: 'ADDITION', paymentMode: 'AUC' });
      const closing = (paymentMode: string) => h.ok('POST', `/transactions/${bill.id}/close`, { outcome: 'PAID', paymentMode }, b.admin.token);
      await refused(() => closing('ARG'));
      await close();
      await closing('ARG');
      expect(await drawer()).toEqual({ receipts: 0, creditNotes: 0, cashCents: 0 });
      const trial = await refused(() => sell(500));
      expect(await current()).toMatchObject({ refused: 1 }); // the page says it: what is expected depends on it
      await settle(trial.id, 'NOTHING_TO_SEND');
      expect(await drawer()).toEqual({ receipts: 0, creditNotes: 0, cashCents: 0 });
      expect(await current()).toMatchObject({ refused: 0 });
    });

    it('left without paying in the end: the receipt that was refused brought nothing', async () => {
      const bill = await sell(1000, { documentKind: 'ADDITION', paymentMode: 'AUC' });
      const close1 = (body: object) => h.ok('POST', `/transactions/${bill.id}/close`, body, b.admin.token);
      await refused(() => close1({ outcome: 'PAID', paymentMode: 'ARG' }));
      await close1({ outcome: 'UNPAID' });
      expect(await drawer()).toEqual({ receipts: 0, creditNotes: 0, cashCents: 0 });
      const other = await sell(1000, { documentKind: 'ADDITION', paymentMode: 'AUC' });
      const close2 = (body: object) => h.ok('POST', `/transactions/${other.id}/close`, body, b.admin.token);
      await refused(() => close2({ outcome: 'UNPAID' }));
      await close2({ outcome: 'PAID', paymentMode: 'ARG' }); // found, and paid: this money is new
      expect(await drawer()).toEqual({ receipts: 1, creditNotes: 0, cashCents: 1150 });
    });

    it('a refund counts the same way', async () => {
      const sale = await sell(1000);
      await close();
      const note = await refused(() => h.ok('POST', `/transactions/${sale.id}/credit-note`, { full: true }, b.admin.token));
      expect(await drawer()).toEqual({ receipts: 0, creditNotes: 1, cashCents: -1150 });
      await redo(note.id);
      expect(await drawer()).toEqual({ receipts: 0, creditNotes: 1, cashCents: -1150 });
      await close();
      expect(await drawer()).toEqual({ receipts: 0, creditNotes: 0, cashCents: 0 });
    });
  });

  it('what is not a count is refused, and another business has none of it', async () => {
    const now = await current();
    const bad = [{ countedCents: -1 }, { countedCents: 1.5 }, { countedCents: undefined }, { leftCents: 10001 }, { paidOutCents: -5 }, { floatCents: null }, { upTo: now.upTo + 1 }, { from: -1 }, { deviceId: 'x' }, { note: 'x'.repeat(301) }];
    for (const body of bad) expect([body, (await call('POST', '', count(now, body))).status]).toEqual([body, 400]);
    const mine = await close();
    const other = (await h.business()).admin.token;
    expect((await call('GET', `/current?deviceId=${device}`, undefined, other)).status).toBe(404);
    expect((await call('POST', '', count(now), other)).status).toBe(404);
    expect((await call('GET', `/${mine.id}`, undefined, other)).status).toBe(404);
    expect((await call('PUT', `/${mine.id}`, count(now), other)).status).toBe(404);
    expect((await call('GET', '', undefined, other)).body).toMatchObject({ total: 0, items: [] });
    expect((await call('GET', '', undefined, '')).status).toBe(401);
  });
});
