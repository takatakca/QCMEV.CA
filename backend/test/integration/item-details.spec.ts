/**
 * A contract, the drinks that an item includes, and details, over a real PostgreSQL: what is asked for, sent, printed, and what
 * every document that follows keeps of it. The wording: test/item-details.spec.ts.
 */
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('what an invoice says under an item', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  let cashier: Awaited<ReturnType<Harness['staff']>>;
  beforeAll(async () => {
    h = await Harness.start();
    b = await h.business();
    cashier = await h.staff(b);
    device = await h.certifiedDevice(b);
  }, 60_000);
  afterAll(() => h.stop());

  const day = (from = 0) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);
  const CONTRACT = { reference: ' 2027-014 ', about: 'Service de traiteur', suppliedOn: day(-3), people: 40, payableOn: day(30) };
  const CATERING = { description: 'Contrat', unitPriceCents: 140000, tax: 'FP', contract: CONTRACT };
  const DOOR = { description: "Droit d'entrée", quantity: '2', unitPriceCents: 2000, tax: 'FP', drinks: 1, details: ' Bière en fût\n\nVerre de vin  maison' };
  const BURGER = { description: 'Burger', unitPriceCents: 1500, tax: 'FP', details: 'Sans oignon' };
  const TERMS = [`+ Date de la fourniture : ${CONTRACT.suppliedOn}`, '+ Nombre de personnes : 40', `+ Payable le ${CONTRACT.payableOn}`];
  const post = (p: string, body: object, token = b.admin.token) => h.api('POST', `/transactions${p}`, body, token);
  const sell = (items: object[], extra: object = {}) => h.ok('POST', '/transactions', { deviceId: device, items, paymentMode: 'CRE', ...extra }, cashier.token);
  const order = (items: object[], tableNumber = '4') => sell(items, { documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber, printFormat: 'NON' });
  const read = (id: string) => h.ok('GET', `/transactions/${id}`, undefined, b.admin.token);
  const sent = async (id: string) => (await read(id)).requestJson.items.map((i: any) => `${i.qte} ${i.descr} ${i.prix}`);
  const printed = async (id: string): Promise<string[]> => (await h.ok('GET', `/transactions/${id}/receipt`, undefined, b.admin.token)).text80mm.map((l: string) => l.trim().replace(/\s+/g, ' '));

  it('a contract, from the addition to the receipt: all that Revenu Québec asks for is sent and printed, on each document', async () => {
    const bill = await sell([CATERING], { documentKind: 'ADDITION', paymentMode: 'AUC' });
    expect(bill.items).toMatchObject([{ description: 'Contrat 2027-014 : Service de traiteur', quantity: '1', totalCents: 140000, contract: { ...CONTRACT, reference: '2027-014' } }]);
    const said = ['1 Contrat 2027-014 : Service de traiteur 1400.00', ...TERMS.map((t) => `1 ${t} 0.00`)];
    const receipt = (await post(`/${bill.id}/close`, { outcome: 'PAID', paymentMode: 'CHQ', printFormat: 'PAP' })).body;
    const copy = (await post(`/${receipt.id}/reprint`, { mode: 'RPR' })).body;
    for (const t of [bill, receipt, copy]) {
      expect(t.mevStatus).toBe('ACCEPTED');
      expect(await sent(t.id)).toEqual(said);
      expect(await printed(t.id)).toEqual(expect.arrayContaining(TERMS));
    }
    const back = (await post(`/${receipt.id}/credit-note`, { full: true })).body;
    expect(await sent(back.id)).toEqual(['1 Contrat 2027-014 : Service de traiteur -1400.00', ...TERMS.map((t) => `1 ${t} 0.00`)]);
  });

  it('a term that is missing, or that cannot be: nothing is issued', async () => {
    const before = await h.prisma.transaction.count({ where: { deviceId: device } });
    const status = async (item: object) => (await post('', { deviceId: device, items: [item], paymentMode: 'CRE' })).status;
    for (const key of ['reference', 'about', 'suppliedOn', 'people']) expect([key, await status({ ...CATERING, contract: { ...CONTRACT, [key]: undefined } })]).toEqual([key, 400]);
    for (const wrong of [{ people: 0 }, { people: 2.5 }, { reference: ' ' }, { reference: 'x'.repeat(40) }, { suppliedOn: '15/01/2027' }, { payableOn: '' }, { about: 'x'.repeat(46) }, { verbal: 'oui' }]) expect(await status({ ...CATERING, contract: { ...CONTRACT, ...wrong } })).toBe(400);
    for (const wrong of [{ suppliedOn: '2027-02-30' }, { payableOn: '0027-01-01' }, { about: 'Services divers' }]) expect(await status({ ...CATERING, contract: { ...CONTRACT, ...wrong } })).toBe(422);
    expect(await status({ ...CATERING, quantity: '2' })).toBe(422);
    expect(await status({ description: 'Contrat de traiteur', unitPriceCents: 140000 })).toBe(422);
    expect(await status({ ...DOOR, details: ' \n ' })).toBe(422);
    expect(await status({ ...BURGER, details: 'x'.repeat(91) })).toBe(422);
    for (const drinks of [-1, 51, 1.5]) expect(await status({ ...DOOR, drinks })).toBe(400);
    expect(await h.prisma.transaction.count({ where: { deviceId: device } })).toBe(before);
  });

  it('a verbal agreement, all paid on its day: the name of the customer, and no day for a last instalment', async () => {
    const { payableOn: _none, ...paid } = { ...CONTRACT, verbal: true, reference: ' Marie  Tremblay ' };
    const sale = await sell([{ ...CATERING, contract: paid }]);
    expect(sale.items[0]).toMatchObject({ description: 'Contrat avec Marie Tremblay : Service de traiteur', contract: { verbal: true, reference: 'Marie Tremblay' } });
    expect(await sent(sale.id)).toEqual(['1 Contrat avec Marie Tremblay : Service de traiteur 1400.00', ...TERMS.slice(0, 2).map((t) => `1 ${t} 0.00`)]);
    expect((await printed(sale.id)).some((l) => l.includes('Payable'))).toBe(false);
  });

  it('a door fee with a drink: how many on this invoice, and what they are; one given back, one drink less', async () => {
    const sale = await sell([DOOR]);
    expect(await sent(sale.id)).toEqual(["2 Droit d'entrée 40.00", '1 + Comprend 2 boissons 0.00', '1 + Bière en fût 0.00', '1 + Verre de vin maison 0.00']);
    const one = (await post(`/${sale.id}/credit-note`, { items: [{ id: sale.items[0].id, quantity: '1' }] })).body;
    expect(await sent(one.id)).toEqual(["1 Droit d'entrée -20.00", '1 + Comprend 1 boisson 0.00', '1 + Bière en fût 0.00', '1 + Verre de vin maison 0.00']);
    const other = await sell([DOOR]);
    const right = (await post(`/${other.id}/correct`, { items: [{ ...DOOR, quantity: '3' }], paymentMode: 'CRE' })).body;
    expect((await sent(right.id))[1]).toBe('1 + Comprend 3 boissons 0.00');
  });

  it('details at a table: kept when the bill changes, is split, takes in another one; done again after a refusal; sent with an entry given up', async () => {
    const PLAIN = { ...BURGER, details: undefined };
    const first = await order([BURGER, PLAIN]);
    const bill = (await post(`/${first.id}/revise`, { items: [BURGER, PLAIN, DOOR] })).body;
    expect(bill.items.map((i: any) => [i.description, i.details, i.drinks])).toEqual([['Burger', 'Sans oignon', null], ['Burger', null, null], ["Droit d'entrée", 'Bière en fût\nVerre de vin maison', 1]]);
    const split = (await post(`/${bill.id}/split`, { customers: 2, items: [{ id: bill.items[0].id, to: [[1, 2]] }, { id: bill.items[1].id, to: [[1]] }, { id: bill.items[2].id, to: [[1], [2]] }] })).body;
    const { split: bills } = await h.ok('GET', `/transactions/${split.id}/settlement`, undefined, b.admin.token);
    const [one, two] = await Promise.all(bills.map((x: any) => read(x.id)));
    expect(two.items.map((i: any) => [i.description, i.quantity, i.details, i.drinks])).toEqual([['Burger (1/2)', '1', 'Sans oignon', null], ["Droit d'entrée", '1', 'Bière en fût\nVerre de vin maison', 1]]);
    const whole = (await post(`/${one.id}/group`, { with: [two.id] })).body;
    expect(whole.items.map((i: any) => [i.description, i.quantity, i.totalCents, i.details])).toEqual([['Burger', '1', 1500, 'Sans oignon'], ['Burger', '1', 1500, null], ["Droit d'entrée", '2', 4000, 'Bière en fût\nVerre de vin maison']]);

    await h.ok('POST', '/mev-simulator/_control', { refuseNext: 1 });
    const refused = await sell([CATERING, BURGER]);
    expect(refused.mevStatus).toBe('REJECTED');
    const again = (await post(`/${refused.id}/redo`, {})).body;
    expect([again.mevStatus, await sent(again.id)]).toEqual(['ACCEPTED', await sent(refused.id)]);
    expect(again.items[0].contract).toEqual(refused.items[0].contract);
    const given = (await post('/without-payment', { outcome: 'ABANDONED', deviceId: device, items: [BURGER] })).body;
    expect(await sent(given.id)).toEqual(['1 Burger 15.00', '1 + Sans oignon 0.00']);
  });

  it('the menu brings the drinks with the item, and describes them; what it said is kept with its dates', async () => {
    const menu = (method: string, p: string, body?: object) => h.api(method, `/menu${p}`, body, b.admin.token);
    const DOOR_FEE = { name: "Droit d'entrée", unitPriceCents: 2000, drinks: 1 };
    expect((await menu('POST', '', { items: [DOOR_FEE] })).body.errors[0]).toMatchObject({ field: 'items[0].details' });
    expect((await menu('POST', '', { items: [{ name: 'Contrat', unitPriceCents: 1 }] })).status).toBe(422);
    const { items } = (await menu('POST', '', { items: [{ ...DOOR_FEE, contents: 'Bière en fût' }, { name: 'Vestiaire', unitPriceCents: 300 }] })).body;
    expect(items.map((i: any) => i.drinks)).toEqual([1, 0]);
    const id = items[0].id;
    expect((await menu('PUT', `/${id}`, { contents: '' })).status).toBe(422); // the drink is still included
    expect((await menu('POST', '', { items: [{ name: "DROIT D'ENTRÉE", unitPriceCents: 2000, contents: null }] })).status).toBe(422);
    expect((await menu('PUT', `/${id}`, { contents: 'x'.repeat(91) })).status).toBe(422);
    expect((await menu('PUT', `/${id}`, { drinks: 2 })).status).toBe(200);
    expect((await menu('PUT', `/${id}`, { drinks: 0, contents: '' })).body.items[0]).toMatchObject({ drinks: 0, contents: null });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal' }).format(new Date());
    const kept = (await menu('GET', `/history?on=${today}`)).body.items.filter((i: any) => i.itemId === id);
    expect(kept.map((i: any) => [i.drinks, i.contents])).toEqual([[1, 'Bière en fût'], [2, 'Bière en fût'], [0, null]]);
    const csv = Buffer.from(await (await h.raw('GET', `/menu/history/export?from=${today}&to=${today}`, b.admin.token)).arrayBuffer()).toString('utf8');
    expect(csv.split('\r\n')[0]).toBe('\uFEFFDu;Au;Article;Comprend;Boissons;Catégorie;Prix avant taxes;Taxe');
    expect(csv).toContain(";Droit d'entrée;Bière en fût;2;;20,00;TPS et TVQ");
  });
});
