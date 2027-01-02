/**
 * The slip of the kitchen (src/transactions/kitchen.ts), against the whole API and PostgreSQL: each dish is asked for once, whatever
 * happens to the additions of a table, and whoever prints it.
 */
import { MevWebService } from '../../src/mev-web/mev-web.service';
import { Business, Harness, hex, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(60_000);

suite('the slip of the kitchen (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => { h = await Harness.start(); });
  afterAll(async () => { await h?.stop(); });
  beforeEach(async () => {
    b = await h.business();
    device = await h.certifiedDevice(b);
  });
  afterEach(() => jest.restoreAllMocks());

  const item = (description: string, quantity = '1', more: object = {}) => ({ description, quantity, unitPriceCents: 1200, tax: 'FP', ...more });
  const sale = (items: object[], more: object = {}) => h.ok('POST', '/transactions', { deviceId: device, items, paymentMode: 'DEB', serviceType: 'CMP', ...more }, b.admin.token);
  const order = (tableNumber: string, items: object[], more: object = {}) => sale(items, { paymentMode: 'AUC', documentKind: 'ADDITION', printFormat: 'NON', serviceType: 'TBL', tableNumber, numberOfCovers: 2, ...more });
  const post = (path: string, body: object = {}, token = b.admin.token) => h.api('POST', `/transactions${path}`, body, token);
  const done = async (path: string, body: object) => {
    const r = await post(path, body);
    expect([path, r.status, r.body?.message]).toEqual([path, 201, undefined]);
    return r.body;
  };
  const words = (lines: any[]) => lines.map((l) => [l.quantity, l.name, ...l.details].join(' | '));
  /** What the page of a document says that the kitchen does not have yet, and must not make any more. Null: nothing there is for the kitchen. */
  const toTell = async (id: string) => {
    const { kitchen } = await h.ok('GET', `/transactions/${id}`, undefined, b.admin.token);
    return kitchen && [words(kitchen.add), words(kitchen.cancel)];
  };
  const give = async (id: string) => {
    const r = await post(`/${id}/kitchen`);
    expect([id, r.status]).toEqual([id, 200]);
    return [words(r.body.add), words(r.body.cancel)];
  };
  const NOTHING = [[], []];

  it('an order at a table: everything, then only what changes; what the customer gets is not for the kitchen', async () => {
    const cook = await h.staff(b, 'CASHIER', 'Hélène');
    const first = await order('5', [item('Poutine', '2', { details: 'Sans oignon' }), item('Café', '2')]);
    expect(await toTell(first.id)).toEqual([['2 | Poutine | Sans oignon', '2 | Café'], []]);
    const slip = await post(`/${first.id}/kitchen`, {}, cook.token);
    expect(slip).toMatchObject({ status: 200, body: { by: 'Hélène', more: false, at: expect.any(String), cancel: [] } });
    expect(await toTell(first.id)).toEqual(NOTHING);
    expect((await h.ok('GET', `/transactions/${first.id}`, undefined, b.admin.token)).kitchen.last).toBe(slip.body.at);
    expect((await post(`/${first.id}/kitchen`)).body.error).toBe('kitchen_has_it');
    // Nothing came out of the printer: the same one, by the same person.
    expect((await post(`/${first.id}/kitchen`, { again: true })).body).toEqual(slip.body);

    const more = await done(`/${first.id}/revise`, { items: [item('Poutine', '2', { details: 'Sans oignon' }), item('Café'), item('Gâteau')] });
    expect(await toTell(first.id)).toBeNull(); // replaced: its page leads to the version in force
    expect((await post(`/${first.id}/kitchen`)).body.error).toBe('no_kitchen');
    expect(await toTell(more.id)).toEqual([['1 | Gâteau'], ['1 | Café']]);
    expect((await post(`/${more.id}/kitchen`)).body).toMatchObject({ more: true });
    const given = await done(`/${more.id}/revise`, { printFormat: 'PAP' });
    expect(await toTell(given.id)).toEqual(NOTHING);
    const paid = await done(`/${given.id}/close`, { outcome: 'PAID', paymentMode: 'DEB' });
    expect([await toTell(given.id), await toTell(paid.id)]).toEqual([null, null]);
  });

  it('two screens at once: one slip; and a bill that changes while its slip comes out loses nothing', async () => {
    const one = await order('5', [item('Poutine')]);
    expect((await Promise.all([1, 2, 3].map(() => post(`/${one.id}/kitchen`)))).map((r) => r.body.error ?? r.status).sort()).toEqual([200, 'kitchen_has_it', 'kitchen_has_it']);
    for (let i = 0; i < 4; i++) {
      const bill = await order(`${i}`, [item('Poutine', '2')]);
      const [slip, next] = await Promise.all([post(`/${bill.id}/kitchen`), done(`/${bill.id}/revise`, { items: [item('Poutine', '3')] })]);
      // The slip came first, and there is one more to make; or the new version did, and there are three.
      expect(await toTell(next.id)).toEqual(slip.status === 200 ? [['1 | Poutine'], []] : [['3 | Poutine'], []]);
    }
  });

  it('split, grouped, moved: what was ordered once is made once', async () => {
    const table = await order('5', [item('Nachos'), item('Bière', '2')]);
    await give(table.id);
    const split = await done(`/${table.id}/split`, { customers: 2, items: table.items.map((i: any, at: number) => ({ id: i.id, to: at ? [[1], [2]] : [[1, 2]] })) });
    const parts = (await h.ok('GET', `/transactions/${split.id}/settlement`, undefined, b.admin.token)).split.map((x: any) => x.id);
    expect(await Promise.all(parts.map(toTell))).toEqual([NOTHING, NOTHING]);
    const sweet = await done(`/${parts[1]}/revise`, { items: [item('Nachos (1/2)', '1', { unitPriceCents: 600 }), item('Bière'), item('Gâteau')] });
    expect(await give(sweet.id)).toEqual([['1 | Gâteau'], []]);
    const whole = await done(`/${parts[0]}/group`, { with: [sweet.id] });
    expect(whole.items.map((i: any) => i.description)).toContain('Nachos');
    expect(await toTell(whole.id)).toEqual(NOTHING);

    const other = await order('6', [item('Thé')]); // the kitchen has not heard of it
    const poutine = await done(`/${whole.id}/move`, { to: other.id, items: [{ id: whole.items.find((i: any) => i.description === 'Gâteau').id }] });
    const [left, there] = poutine.bills.map((x: any) => x.id);
    expect([await toTell(left), await toTell(there)]).toEqual([NOTHING, [['1 | Thé'], []]]);
  });

  it('at the counter: the sale of the day, not its copies, its credit note, nor what corrects it; never that of someone else', async () => {
    const counter = await sale([item('Burger', '1', { details: 'Bien cuit' })]);
    expect(await give(counter.id)).toEqual([['1 | Burger | Bien cuit'], []]);
    const copy = await done(`/${counter.id}/reprint`, { mode: 'RPR' });
    const note = await done(`/${counter.id}/credit-note`, { full: true });
    expect([await toTell(copy.id), await toTell(note.id)]).toEqual([null, null]);
    for (const id of [copy.id, note.id]) expect((await post(`/${id}/kitchen`)).body.error).toBe('no_kitchen');
    await h.prisma.transaction.update({ where: { id: counter.id }, data: { createdAt: new Date(Date.now() - 13 * 3_600_000) } });
    expect(await toTell(counter.id)).toBeNull();
    const training = await order('9', [item('Poutine')], { training: true });
    expect(await give(training.id)).toEqual([['1 | Poutine'], []]);
    const stranger = await h.business(`Autre ${hex(2)}`);
    expect((await post(`/${training.id}/kitchen`, {}, stranger.admin.token)).status).toBe(404);
    // What Food Hub sends has its own kitchen.
    const robot = await h.staff(b, 'CASHIER');
    const theirs = await sale([item('Pizza')]);
    await h.prisma.sEVUser.update({ where: { id: robot.id }, data: { role: 'SYSTEM' } });
    await h.prisma.transaction.update({ where: { id: theirs.id }, data: { userId: robot.id } });
    expect(await toTell(theirs.id)).toBeNull();
  });

  it('refused by MEV-WEB after its slip came out, then done again: the kitchen is not asked twice', async () => {
    const mev = h.app.get(MevWebService);
    const real = mev.sendTransactions.bind(mev);
    jest.spyOn(mev, 'sendTransactions').mockImplementationOnce(async (op, material, trans) => {
      await real(op, material, trans);
      return trans.map(() => ({ listErr: [{ id: 'TEST', mess: 'refusé', codRetour: '42' }] })) as any;
    });
    const refused = await sale([item('Burger')]);
    expect(refused.mevStatus).toBe('REJECTED');
    await give(refused.id);
    const again = await done(`/${refused.id}/redo`, {});
    expect([await toTell(refused.id), await toTell(again.id)]).toEqual([null, NOTHING]);
  });
});
