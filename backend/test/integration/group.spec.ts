/**
 * Additions grouped, and items that go from one to another (src/transactions/group.ts), on PostgreSQL and the local simulator:
 * one register or two, two screens, a request sent twice, and what MEV-WEB refuses.
 */
import { MevWebService } from '../../src/mev-web/mev-web.service';
import { Business, Harness, hex, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(60_000);

suite('additions grouped, items moved (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => {
    h = await Harness.start();
  });
  afterAll(async () => {
    await h?.stop();
  });
  beforeEach(async () => {
    b = await h.business();
    device = await h.certifiedDevice(b);
  });
  afterEach(() => jest.restoreAllMocks());

  const item = (description: string, unitPriceCents: number, quantity = '1') => ({ description, quantity, unitPriceCents, tax: 'FP' });
  const order = (tableNumber: string, items: object[], extra: object = {}) => h.ok('POST', '/transactions', { deviceId: device, items, paymentMode: 'AUC', documentKind: 'ADDITION', printFormat: 'NON', serviceType: 'TBL', tableNumber, numberOfCovers: 2, ...extra }, b.admin.token);
  const post = (path: string, body: object, key?: string, token = b.admin.token) => h.api('POST', `/transactions${path}`, body, token, undefined, key ? { 'Idempotency-Key': key } : {});
  const done = async (path: string, body: object) => {
    const r = await post(path, body);
    expect([path, r.status, r.body?.message]).toEqual([path, 201, undefined]);
    return r.body;
  };
  const settlement = (id: string) => h.ok('GET', `/transactions/${id}/settlement`, undefined, b.admin.token);
  const row = (id: string) => h.prisma.transaction.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
  const lines = async (id: string) => (await row(id)).items.map((i) => [i.quantity, i.description, i.totalCents]);
  const refs = async (id: string) => ((await row(id)).requestJson as any).refs?.map((r: any) => r.noTrans);
  const open = async () => (await h.ok('GET', '/transactions/open', undefined, b.admin.token)).bills.map((x: any) => x.id);
  const count = () => h.prisma.transaction.count({ where: { operatorId: b.operatorId } });
  const text = (r: any) => r.receipt.text80mm.join('\n') as string;
  const logged = async (action: string) => (await h.ok('GET', '/operators/audit?take=100', undefined, b.admin.token)).entries.filter((e: any) => e.action === action).length;
  /** MEV-WEB refuses what its nth call carried; the signature chain goes on, as it does in the simulator. */
  const refuse = (nth: number) => {
    const mev = h.app.get(MevWebService);
    const real = mev.sendTransactions.bind(mev);
    let calls = 0;
    jest.spyOn(mev, 'sendTransactions').mockImplementation(async (op, material, trans) => {
      const refused = ++calls === nth;
      const answer = await real(op, material, trans);
      return refused ? trans.map(() => ({ listErr: [{ id: 'TEST', mess: 'refusé', codRetour: '42' }] })) : answer;
    });
  };

  it('two tables that join: one addition with everything, which refers to both and replaces every version of them', async () => {
    const [five, six] = [await order('5', [item('Poutine', 1295), item('Bière', 750)]), await order('6', [item('Bière', 750, '2')])];
    const more = await done(`/${six.id}/revise`, { items: [item('Bière', 750, '2'), item('Café', 300)] });
    const one = await done(`/${five.id}/group`, { with: [more.id] });
    expect(one).toMatchObject({ mevStatus: 'ACCEPTED', documentKind: 'ADDITION', tableNumber: '5', numberOfCovers: 4, printFormat: 'NON', replaces: 3, subtotalCents: five.subtotalCents + more.subtotalCents });
    expect(await lines(one.id)).toEqual([['1', 'Poutine', 1295], ['3', 'Bière', 2250], ['1', 'Café', 300]]);
    expect(await refs(one.id)).toEqual([five.noTrans, six.noTrans]);
    expect(text(one)).toMatch(new RegExp(`FACTURE RÉVISÉE[\\s\\S]*Remplace 3 factures`));
    expect(text(one)).toMatch(new RegExp(`transaction ${five.noTrans}\\s+du [\\s\\S]*transaction ${six.noTrans}\\s+du `));
    expect(await open()).toEqual([one.id]);
    expect(await settlement(more.id)).toMatchObject({ canClose: false, groupedInto: { id: one.id } });
    expect(await settlement(one.id)).toMatchObject({ canClose: true, groupedInto: null, groups: [{ id: six.id }], revises: { id: five.id } });
    // Nothing more can be done with the one that was taken in.
    for (const [path, body] of [[`/${more.id}/close`, { outcome: 'PAID', paymentMode: 'DEB' }], [`/${more.id}/revise`, { items: [item('Thé', 300)] }], [`/${more.id}/split`, { customers: 2, items: more.items.map((i: any) => ({ id: i.id, to: Array.from({ length: Number(i.quantity) }, () => [1, 2]) })) }], [`/${more.id}/group`, { with: [one.id] }], [`/${one.id}/group`, { with: [more.id] }]] as const) {
      expect(await post(path, body)).toMatchObject({ status: 409, body: { error: 'bill_grouped' } });
    }
    const paid = await done(`/${one.id}/close`, { outcome: 'PAID', paymentMode: 'DEB' });
    expect([await refs(paid.id), paid.totalCents, await open()]).toEqual([[one.noTrans], one.totalCents, []]);
    expect(await logged('billsGrouped')).toBe(1);
  });

  it('grouped again, added to, then split: it keeps referring to each of the first ones', async () => {
    const [a, c, d] = [await order('1', [item('Soupe', 700)]), await order('2', [item('Salade', 900)]), await order('3', [item('Tarte', 800)])];
    const ac = await done(`/${a.id}/group`, { with: [c.id] });
    const all = await done(`/${d.id}/group`, { with: [ac.id], printFormat: 'PAP' });
    expect([await refs(all.id), all.replaces, all.tableNumber, all.printFormat]).toEqual([[d.noTrans, a.noTrans, c.noTrans], 4, '3', 'PAP']);
    const more = await done(`/${all.id}/revise`, { items: [item('Soupe', 700), item('Salade', 900), item('Tarte', 800), item('Café', 300)] });
    expect([await refs(more.id), more.replaces]).toEqual([[d.noTrans, a.noTrans, c.noTrans], 5]);
    const first = await done(`/${more.id}/split`, { customers: 2, items: more.items.map((i: any, n: number) => ({ id: i.id, to: [[1 + (n % 2)]] })) });
    expect([await refs(first.id), first.replaces]).toEqual([[d.noTrans, a.noTrans, c.noTrans], 6]);
    expect([(await settlement(a.id)).groupedInto.id, (await settlement(c.id)).groupedInto.id]).toEqual([all.id, ac.id]);
    expect((await open()).length).toBe(2);
  });

  it('on two registers: the one that is taken in waits for nothing any more, and its chain goes on', async () => {
    const bar = await h.certifiedDevice(b);
    const [drinks, meal] = [await order('bar', [item('Cocktail', 1400, '2')], { deviceId: bar }), await order('7', [item('Souper', 4200)])];
    const one = await done(`/${meal.id}/group`, { with: [drinks.id] });
    expect([one.deviceId, one.tableNumber, await lines(one.id)]).toEqual([device, '7', [['1', 'Souper', 4200], ['2', 'Cocktail', 2800]]]);
    expect(await open()).toEqual([one.id]);
    const next = (await h.sell(b.admin.token, bar)).body;
    expect([next.mevStatus, (await row(next.id)).deviceSeq]).toEqual(['ACCEPTED', 2]);

    const [x, y] = [await order('bar', [item('Cocktail', 1400, '3'), item('Olives', 500)], { deviceId: bar }), await order('8', [item('Souper', 4200)])];
    const left = await done(`/${x.id}/move`, { to: y.id, items: [{ id: x.items[0].id, units: 2 }] });
    expect([left.deviceId, left.mevStatus, await lines(left.id)]).toEqual([bar, 'ACCEPTED', [['1', 'Cocktail', 1400], ['1', 'Olives', 500]]]);
    expect(await row(left.bills[1].id)).toMatchObject({ deviceId: device, mevStatus: 'ACCEPTED', replaces: 1, tableNumber: '8' });
    expect(await lines(left.bills[1].id)).toEqual([['1', 'Souper', 4200], ['2', 'Cocktail', 2800]]);
  });

  it('an addition split by mistake is put back together: the shared dish is the dish again', async () => {
    const meal = await order('9', [item('Nachos', 1600), item('Bière', 750, '3')], { numberOfCovers: 3 });
    const first = await done(`/${meal.id}/split`, { customers: 3, items: [{ id: meal.items[0].id, to: [[1, 2, 3]] }, { id: meal.items[1].id, to: [[1], [2], [3]] }] });
    const parts = (await settlement(first.id)).split.map((x: any) => x.id);
    const again = await done(`/${parts[0]}/group`, { with: parts.slice(1) });
    expect([await lines(again.id), again.totalCents, again.numberOfCovers, again.replaces]).toEqual([[['1', 'Nachos', 1600], ['3', 'Bière', 2250]], meal.totalCents, 3, 4]);
    expect(await refs(again.id)).toEqual([meal.noTrans, ...(await Promise.all(parts.slice(1).map(async (id: string) => (await row(id)).noTrans)))]);
    expect([(await settlement(again.id)).split, await settlement(parts[1])]).toMatchObject([null, { split: null, groupedInto: { id: again.id } }]);
    expect(await open()).toEqual([again.id]);
    // And it can be split again: its table is then the new one. One of them pays with another table: theirs still shows it.
    const twice = await done(`/${again.id}/split`, { customers: 2, items: again.items.map((i: any) => ({ id: i.id, to: Array.from({ length: Number(i.quantity) }, () => [1, 2]) })) });
    const now = (await settlement(twice.id)).split.map((x: any) => x.id);
    expect([now.length, now[0]]).toEqual([2, twice.id]);
    const friends = await order('10', [item('Café', 300)]);
    const paying = await done(`/${friends.id}/group`, { with: [now[1]] });
    expect((await settlement(twice.id)).split.map((x: any) => [x.id, x.groupedInto?.id])).toEqual([[twice.id, undefined], [now[1], paying.id]]);
  });

  it('a dish of the menu that is named like a part stays as it was ordered', async () => {
    const half = (quantity: string) => item('Pizza (1/2)', 900, quantity);
    const one = await done(`/${(await order('5', [half('1')])).id}/group`, { with: [(await order('6', [half('1')])).id] });
    expect(await lines(one.id)).toEqual([['2', 'Pizza (1/2)', 1800]]);
  });

  it('a register that can no longer sign: what is open on it goes to another one, and nothing is issued on it', async () => {
    const bar = await h.certifiedDevice(b);
    const [drinks, meal] = [await order('bar', [item('Cocktail', 1400, '2')], { deviceId: bar }), await order('7', [item('Souper', 4200), item('Pain', 200)])];
    const certificate = (await h.ok('GET', '/certificates', undefined, b.admin.token)).find((c: any) => c.deviceId === bar && c.isActive);
    await h.ok('POST', `/certificates/${certificate.id}/revoke`, {}, b.admin.token);
    const before = await count();
    for (const [path, body] of [[`/${drinks.id}/group`, { with: [meal.id] }], [`/${meal.id}/move`, { to: drinks.id, items: [{ id: meal.items[1].id }] }], [`/${drinks.id}/move`, { to: meal.id, items: [{ id: drinks.items[0].id, units: 1 }] }]] as const) {
      expect([path, (await post(path, body)).status]).toEqual([path, 423]);
    }
    expect([await count(), (await open()).length]).toEqual([before, 2]);
    const one = await done(`/${meal.id}/group`, { with: [drinks.id] });
    expect([await lines(one.id), await open()]).toEqual([[['1', 'Souper', 4200], ['1', 'Pain', 200], ['2', 'Cocktail', 2800]], [one.id]]);
  });

  it('the page is given every open addition, by table, and what it needs to show the totals before', async () => {
    const [ten, two, none, mine] = [await order('10', [item('Poutine', 1295), item('Bière', 750, '2'), { ...item('Timbres', 920), tax: 'NON' }]), await order('2', [item('Café', 300)], { printFormat: 'PAP' }), await order('', [item('Thé', 300)], { tableNumber: undefined }), await order('3', [item('Soupe', 700)])];
    await order('4', [item('Banquet', 90000)], { documentKind: 'ESTIMATE' });
    await order('5', [item('Essai', 100)], { training: true });
    const { bills } = await h.ok('GET', `/transactions/${mine.id}/others`, undefined, b.admin.token);
    expect(bills.map((x: any) => [x.id, x.tableNumber])).toEqual([[two.id, '2'], [ten.id, '10'], [none.id, null]]);
    expect(bills[1]).toEqual({ id: ten.id, noTrans: ten.noTrans, tableNumber: '10', totalCents: ten.totalCents, given: false, byTax: [{ tax: 'FP', activity: 'RES', cents: 2795 }, { tax: 'NON', activity: 'RES', cents: 920 }] });
    const other = await h.business();
    expect((await h.api('GET', `/transactions/${mine.id}/others`, undefined, other.admin.token)).status).toBe(404);
  });

  it('an item on the wrong addition goes to the right one: both are revised, and nothing is lost', async () => {
    const [five, six] = [await order('5', [item('Poutine', 1295), item('Bière', 750, '3')], { printFormat: 'PAP' }), await order('6', [item('Bière', 750)])];
    const left = await done(`/${five.id}/move`, { to: six.id, items: [{ id: five.items[1].id, units: 2 }] });
    const right = await row(left.bills[1].id);
    expect([left.replaces, left.printFormat, await refs(left.id), right.replaces, right.printFormat, await refs(right.id)]).toEqual([1, 'PAP', [five.noTrans], 1, 'NON', [six.noTrans]]);
    expect([await lines(left.id), await lines(right.id)]).toEqual([[['1', 'Poutine', 1295], ['1', 'Bière', 750]], [['3', 'Bière', 2250]]]);
    expect(left.subtotalCents + right.subtotalCents).toBe(five.subtotalCents + six.subtotalCents);
    expect((await open()).sort()).toEqual([left.id, right.id].sort());
    expect([await logged('itemsMoved'), await logged('billReduced')]).toEqual([1, 0]);
  });

  it('a discount stays on what it was given on; the service charge is that of the addition that takes the others in', async () => {
    const coupon = { discount: { percent: '10' }, servicePercent: '15' };
    const [five, six] = [await order('5', [item('Poutine', 1295), item('Bière', 750, '2')], coupon), await order('6', [{ ...item('Vin', 3000), discount: { cents: 500 } }])];
    const { bills } = await h.ok('GET', `/transactions/${six.id}/others`, undefined, b.admin.token);
    expect(bills).toEqual([expect.objectContaining({ id: five.id, byTax: [{ tax: 'FP', activity: 'RES', cents: 2795 }], ...coupon })]);

    const wine = six.items.find((i: any) => !i.kind);
    expect(await post(`/${six.id}/move`, { to: five.id, items: [{ id: six.items.find((i: any) => i.kind).id }] })).toMatchObject({ status: 400 }); // nobody moves a discount
    const beer = five.items.find((i: any) => i.description === 'Bière');
    const less = await done(`/${five.id}/move`, { to: six.id, items: [{ id: beer.id, units: 1 }] });
    expect(await lines(less.id)).toEqual([['1', 'Poutine', 1295], ['1', 'Bière', 750], ['1', 'Rabais 10 %', -205], ['1', 'Frais de service 15 %', 276]]);
    const more = less.bills[1];
    expect(await lines(more.id)).toEqual([['1', 'Vin', 3000], ['1', 'Rabais : Vin', -500], ['1', 'Bière', 750]]);
    expect(wine.totalCents).toBe(3000);

    const one = await done(`/${less.id}/group`, { with: [more.id] });
    expect(await lines(one.id)).toEqual([['1', 'Poutine', 1295], ['1', 'Rabais : Poutine', -130], ['1', 'Bière', 750], ['1', 'Rabais : Bière', -75], ['1', 'Vin', 3000], ['1', 'Rabais : Vin', -500], ['1', 'Bière', 750], ['1', 'Frais de service 15 %', 764]]);
    expect(one).toMatchObject({ mevStatus: 'ACCEPTED', subtotalCents: 5854 });
    expect((await row(one.id)).items.map((i) => i.ofLine)).toEqual([null, 0, null, 2, null, 4, null, null]);
  });

  it('an item that arrives is under the discount and the service charge of the addition that it joins', async () => {
    const [five, six] = [await order('5', [item('Poutine', 1295), item('Bière', 750, '2')], { discount: { percent: '10' }, servicePercent: '15' }), await order('6', [item('Vin', 3000), item('Café', 300)])];
    const { bills } = await done(`/${six.id}/move`, { to: five.id, items: [{ id: six.items[1].id }] });
    expect(await lines(bills[0].id)).toEqual([['1', 'Vin', 3000]]);
    expect(await lines(bills[1].id)).toEqual([['1', 'Poutine', 1295], ['2', 'Bière', 1500], ['1', 'Café', 300], ['1', 'Rabais 10 %', -310], ['1', 'Frais de service 15 %', 418]]);
  });

  it('a discount in dollars cannot be more than what is left: nothing is issued', async () => {
    const [five, six] = [await order('5', [item('Poutine', 1295), item('Café', 300)], { discount: { cents: 500 } }), await order('6', [item('Vin', 3000)])];
    const before = await count();
    expect(await post(`/${five.id}/move`, { to: six.id, items: [{ id: five.items[0].id }] })).toMatchObject({ status: 422, body: { errors: [{ field: 'discount' }] } });
    expect(await count()).toBe(before);
    const one = await done(`/${five.id}/group`, { with: [six.id] });
    expect(await lines(one.id)).toEqual([['1', 'Poutine', 1295], ['1', 'Café', 300], ['1', 'Vin', 3000], ['1', 'Rabais', -500]]);
  });

  it('what cannot be: refused, and nothing is issued', async () => {
    const [five, six] = [await order('5', [item('Poutine', 1295)]), await order('6', [item('Bière', 750)])];
    const estimate = await order('7', [item('Banquet', 90000)], { documentKind: 'ESTIMATE' });
    const training = await order('8', [item('Essai', 100)], { training: true });
    const before = await count();
    const wrong: Array<[string, object]> = [
      [`/${five.id}/group`, { with: [] }],
      [`/${five.id}/group`, { with: [five.id] }],
      [`/${five.id}/group`, { with: [six.id, six.id] }],
      [`/${five.id}/group`, { with: [estimate.id] }],
      [`/${estimate.id}/group`, { with: [five.id] }],
      [`/${five.id}/group`, { with: [training.id] }],
      [`/${five.id}/move`, { to: six.id, items: [{ id: five.items[0].id }] }], // nothing would be left
      [`/${five.id}/move`, { to: five.id, items: [{ id: five.items[0].id }] }],
      [`/${five.id}/move`, { to: six.id, items: [{ id: six.items[0].id }] }],
      [`/${five.id}/move`, { to: six.id, items: [{ id: five.items[0].id, units: 2 }] }],
      [`/${five.id}/move`, { to: training.id, items: [{ id: five.items[0].id }] }],
      [`/${five.id}/move`, { to: six.id }],
    ];
    for (const [path, body] of wrong) expect([path, body, (await post(path, body)).status]).toEqual([path, body, 400]);
    const other = await h.business();
    expect((await post(`/${five.id}/group`, { with: [six.id] }, undefined, other.admin.token)).status).toBe(404);
    const theirs = await h.ok('POST', '/transactions', { deviceId: await h.certifiedDevice(other), items: [item('Autre', 100)], paymentMode: 'AUC', documentKind: 'ADDITION', serviceType: 'TBL' }, other.admin.token);
    expect((await post(`/${five.id}/group`, { with: [theirs.id] })).status).toBe(404);
    expect((await post(`/${five.id}/move`, { to: theirs.id, items: [{ id: five.items[0].id }] })).status).toBe(404);
    expect(await count()).toBe(before);
  });

  it('two screens at the same moment, in both directions: one addition at the end, and never an item twice', async () => {
    const [five, six] = [await order('5', [item('Poutine', 1295), item('Eau', 200)]), await order('6', [item('Bière', 750), item('Eau', 200)])];
    const answers = await Promise.all([post(`/${five.id}/group`, { with: [six.id] }), post(`/${six.id}/group`, { with: [five.id] }), post(`/${five.id}/move`, { to: six.id, items: [{ id: five.items[0].id }] }), post(`/${six.id}/close`, { outcome: 'PAID', paymentMode: 'DEB' })]);
    expect(answers.filter((r) => r.status === 201)).toHaveLength(1);
    expect(answers.filter((r) => r.status !== 201).map((r) => r.status)).toEqual([409, 409, 409]);
  });

  it('the answer is lost and the request is sent again: the same documents, once', async () => {
    const [five, six] = [await order('5', [item('Poutine', 1295), item('Bière', 750)]), await order('6', [item('Café', 300)])];
    const [moveKey, groupKey] = [hex(16), hex(16)];
    const asked = { to: six.id, items: [{ id: five.items[1].id }] };
    const [one, again] = [await post(`/${five.id}/move`, asked, moveKey), await post(`/${five.id}/move`, asked, moveKey)];
    expect([again.status, again.body.id, again.body.bills[1].id]).toEqual([201, one.body.id, one.body.bills[1].id]);
    const body = { with: [one.body.bills[1].id] };
    const [g, g2] = [await post(`/${one.body.id}/group`, body, groupKey), await post(`/${one.body.id}/group`, body, groupKey)];
    expect([g.status, g2.status, g2.body.id]).toEqual([201, 201, g.body.id]);
    expect(await count()).toBe(5);
  });

  it('MEV-WEB refuses the grouped one: both count again; done again in one gesture, or not at all once one of them went on', async () => {
    const [five, six] = [await order('5', [item('Poutine', 1295)]), await order('6', [item('Bière', 750)])];
    refuse(1);
    const refused = await done(`/${five.id}/group`, { with: [six.id] });
    jest.restoreAllMocks();
    expect(refused.mevStatus).toBe('REJECTED');
    expect((await open()).sort()).toEqual([five.id, six.id].sort());
    expect(await settlement(six.id)).toMatchObject({ canClose: true, groupedInto: null });
    const again = await done(`/${refused.id}/redo`, {});
    expect([again.mevStatus, again.replaces, await refs(again.id), await lines(again.id), await open()]).toEqual(['ACCEPTED', 2, [five.noTrans, six.noTrans], await lines(refused.id), [again.id]]);
    expect(await settlement(six.id)).toMatchObject({ canClose: false, groupedInto: { id: again.id } });
    expect((await row(again.id)).splitFromId).toBeNull();
    expect([(await settlement(five.id)).refused, (await settlement(again.id)).refused]).toEqual([null, null]);

    // An item that moved, and MEV-WEB refused the addition that it left: it is still on the one before, whose page says so.
    const [from, to] = [await order('11', [item('Steak', 2900), item('Vin', 1100)]), await order('12', [item('Pâtes', 1900)])];
    refuse(1);
    const left = await done(`/${from.id}/move`, { to: to.id, items: [{ id: from.items[1].id }] });
    jest.restoreAllMocks();
    expect([left.mevStatus, left.bills.map((x: any) => [x.id === from.id, x.refused?.id ?? null])]).toEqual(['REJECTED', [[true, left.id], [false, null]]]);
    expect(await settlement(from.id)).toMatchObject({ canClose: true, refused: { id: left.id } });
    const back = await done(`/${left.id}/redo`, {});
    expect([await lines(back.id), await lines(left.bills[1].id), (await settlement(back.id)).refused]).toEqual([[['1', 'Steak', 2900]], [['1', 'Pâtes', 1900], ['1', 'Vin', 1100]], null]);
    await done(`/${back.id}/close`, { outcome: 'PAID', paymentMode: 'DEB' });
    await done(`/${left.bills[1].id}/close`, { outcome: 'PAID', paymentMode: 'DEB' });

    const [x, y, z] = [await order('1', [item('Soupe', 700)]), await order('2', [item('Salade', 900)]), await order('3', [item('Tarte', 800)])];
    refuse(1);
    const lost = await done(`/${x.id}/group`, { with: [y.id] });
    jest.restoreAllMocks();
    await done(`/${z.id}/group`, { with: [y.id] }); // the salad is now on table 3
    expect(await post(`/${lost.id}/redo`, {})).toMatchObject({ status: 409, body: { error: 'bill_replaced' } });
    refuse(1);
    const lost2 = await done(`/${x.id}/group`, { with: [(await settlement(z.id)).replacedBy.id] });
    jest.restoreAllMocks();
    await done(`/${(await settlement(z.id)).replacedBy.id}/close`, { outcome: 'PAID', paymentMode: 'DEB' });
    expect(await post(`/${lost2.id}/redo`, {})).toMatchObject({ status: 409, body: { error: 'bill_closed' } });
  });

  it('MEV-WEB refuses the grouped one after it was added to: the one made from it bills them all, and nothing counts twice', async () => {
    const [five, six] = [await order('5', [item('Poutine', 1295)]), await order('6', [item('Bière', 750)])];
    await h.mevDown(true);
    const one = await done(`/${five.id}/group`, { with: [six.id] });
    const more = await done(`/${one.id}/revise`, { items: [item('Poutine', 1295), item('Bière', 750), item('Café', 300)] });
    await h.mevDown(false);
    const mev = h.app.get(MevWebService);
    const real = mev.sendTransactions.bind(mev);
    jest.spyOn(mev, 'sendTransactions').mockImplementation(async (op, material, trans) => {
      const answer = await real(op, material, trans);
      return trans.map((t, i) => (t.noTrans === one.noTrans ? { listErr: [{ id: 'TEST', mess: 'refusé', codRetour: '42' }] } : answer[i]));
    });
    await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token);
    jest.restoreAllMocks();
    expect([(await row(one.id)).mevStatus, (await row(one.id)).settledAt !== null, (await row(more.id)).mevStatus]).toEqual(['REJECTED', true, 'ACCEPTED']);
    expect([await open(), (await settlement(six.id)).groupedInto.id]).toEqual([[more.id], more.id]);
    expect(await post(`/${six.id}/close`, { outcome: 'PAID', paymentMode: 'DEB' })).toMatchObject({ status: 409, body: { error: 'bill_grouped' } });

    // Refused again, known this time: what is made from the bill as it was is another document, to settle by itself.
    const [x, y] = [await order('1', [item('Soupe', 700)]), await order('2', [item('Salade', 900)])];
    refuse(1);
    await done(`/${x.id}/group`, { with: [y.id] });
    jest.restoreAllMocks();
    refuse(1);
    const alone = await done(`/${x.id}/revise`, { items: [item('Soupe', 700), item('Pain', 200)] });
    jest.restoreAllMocks();
    expect(await row(alone.id)).toMatchObject({ mevStatus: 'REJECTED', settledAt: null, replaces: 1 });
  });

  it('during an outage: signed on each register, then sent; each one is settled as it was asked', async () => {
    const bar = await h.certifiedDevice(b);
    const [drinks, meal] = [await order('bar', [item('Cocktail', 1400, '2')], { deviceId: bar }), await order('7', [item('Souper', 4200)])];
    await h.mevDown(true);
    let left: any;
    let one: any;
    try {
      left = await done(`/${drinks.id}/move`, { to: meal.id, items: [{ id: drinks.items[0].id, units: 1 }] });
      one = await done(`/${left.bills[1].id}/group`, { with: [left.id] });
      expect([left.mevStatus, left.bills[1].mevStatus, one.mevStatus]).toEqual(['OFFLINE_PENDING', 'OFFLINE_PENDING', 'OFFLINE_PENDING']);
    } finally {
      await h.mevDown(false);
    }
    for (const d of [bar, device]) await h.ok('POST', `/devices/${d}/flush-queue`, {}, b.admin.token);
    expect((await h.prisma.transaction.findMany({ where: { operatorId: b.operatorId } })).every((t) => t.mevStatus === 'ACCEPTED')).toBe(true);
    expect([await lines(one.id), await open()]).toEqual([[['1', 'Souper', 4200], ['2', 'Cocktail', 2800]], [one.id]]);
  });
});
