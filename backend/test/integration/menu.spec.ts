/** The menu of the restaurant, over a real PostgreSQL: who changes it, a whole list at once, and the sales that it never touches. */
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('the menu', () => {
  let h: Harness;
  let b: Business;
  let cashier: string;
  beforeAll(async () => { h = await Harness.start(); }, 60_000);
  afterAll(() => h.stop());
  beforeEach(async () => {
    b = await h.business();
    cashier = (await h.staff(b)).token;
  });

  const POUTINE = { name: 'Poutine', unitPriceCents: 1299, category: 'Plats' };
  const LIST = [{ name: 'Soupe du jour', unitPriceCents: 695, category: 'Entrées' }, POUTINE, { name: 'Café filtre', unitPriceCents: 275, category: 'Boissons' }, { name: 'Pain', unitPriceCents: 400, tax: 'NON' }];
  const call = (method: string, path = '', body?: object, token = b.admin.token) => h.api(method, `/menu${path}`, body, token);
  const add = async (items: object[] = LIST, token?: string) => (await call('POST', '', { items }, token)).body;
  const names = (menu: any) => menu.items.map((i: any) => i.name);
  const log = () => h.prisma.auditLog.findMany({ where: { operatorId: b.operatorId, metadata: { path: ['action'], equals: 'menuChanged' } }, orderBy: { createdAt: 'asc' } });

  it('a whole list at once, in its order; the same list again changes nothing', async () => {
    const menu = await add();
    expect(menu).toMatchObject({ added: 4, updated: 0 });
    expect(menu.items).toEqual([
      { id: expect.any(String), name: 'Soupe du jour', contents: null, drinks: 0, category: 'Entrées', unitPriceCents: 695, tax: 'FP', alcohol: false, notCovered: false, available: true },
      { id: expect.any(String), name: 'Poutine', contents: null, drinks: 0, category: 'Plats', unitPriceCents: 1299, tax: 'FP', alcohol: false, notCovered: false, available: true },
      { id: expect.any(String), name: 'Café filtre', contents: null, drinks: 0, category: 'Boissons', unitPriceCents: 275, tax: 'FP', alcohol: false, notCovered: false, available: true },
      { id: expect.any(String), name: 'Pain', contents: null, drinks: 0, category: null, unitPriceCents: 400, tax: 'NON', alcohol: false, notCovered: false, available: true },
    ]);
    expect((await call('GET', '', undefined, cashier)).body).toEqual({ items: menu.items });
    expect(await add()).toMatchObject({ added: 0, updated: 0, items: menu.items });
    expect((await log()).map((e) => e.description)).toEqual(['4 added, 0 changed']);
  });

  it('an item that is already there is known by its name: its price changes, what is left out does not', async () => {
    const before = await add();
    const after = await add([{ name: '  POUTINE ', unitPriceCents: 1399 }, { name: 'Jus', unitPriceCents: 300 }]);
    expect(after).toMatchObject({ added: 1, updated: 1 });
    expect(after.items[1]).toEqual({ ...before.items[1], name: 'POUTINE', unitPriceCents: 1399 });
    expect(names(after)).toEqual(['Soupe du jour', 'POUTINE', 'Café filtre', 'Pain', 'Jus']);
  });

  it('one item: changed, renamed, sold out, removed', async () => {
    const [soup, poutine] = (await add()).items;
    expect((await call('PUT', `/${poutine.id}`, { unitPriceCents: 1399, category: '' })).body.items[1]).toEqual({ ...poutine, unitPriceCents: 1399, category: null });
    expect((await call('PUT', `/${poutine.id}`, { name: 'Poutine  classique', tax: 'F' })).body.items[1]).toMatchObject({ name: 'Poutine classique', unitPriceCents: 1399, tax: 'F' });
    expect(await call('PUT', `/${poutine.id}`, { name: 'soupe DU jour' })).toMatchObject({ status: 409, body: { error: 'item_taken' } });
    expect((await call('PUT', `/${soup.id}/available`, { available: false }, cashier)).body.items[0]).toEqual({ ...soup, available: false });
    expect(names((await call('DELETE', `/${soup.id}`)).body)).toEqual(['Poutine classique', 'Café filtre', 'Pain']);
    expect((await call('DELETE', `/${soup.id}`)).status).toBe(404);
    expect((await log()).map((e) => e.description)).toEqual(['4 added, 0 changed', 'Poutine: changed, 12.99 → 13.99', 'Poutine → Poutine classique: changed', 'Soupe du jour: removed, 6.95']);
    expect((await log()).every((e) => e.userId === b.admin.id)).toBe(true);
  });

  it('another order: every item once, or nothing moves', async () => {
    const ids = (await add()).items.map((i: any) => i.id).reverse();
    expect(names((await call('PUT', '/order', { ids })).body)).toEqual(['Pain', 'Café filtre', 'Poutine', 'Soupe du jour']);
    expect((await add([{ name: 'Jus', unitPriceCents: 300 }])).items[4].name).toBe('Jus'); // still at the end
    expect(await call('PUT', '/order', { ids })).toMatchObject({ status: 409, body: { error: 'menu_changed' } }); // « Jus » came meanwhile
    expect((await call('PUT', '/order', { ids: [...ids, ids[0]] })).status).toBe(400);
  });

  it('a sale keeps what it was sold as, whatever becomes of the menu', async () => {
    const device = await h.certifiedDevice(b);
    const [, poutine] = (await add()).items;
    const sale = await h.ok('POST', '/transactions', { deviceId: device, items: [{ description: poutine.name, quantity: '1', unitPriceCents: poutine.unitPriceCents, tax: poutine.tax }], paymentMode: 'ARG' }, b.admin.token);
    await call('PUT', `/${poutine.id}`, { name: 'Poutine géante', unitPriceCents: 1999 });
    await call('DELETE', `/${poutine.id}`);
    expect((await h.ok('GET', `/transactions/${sale.id}`, undefined, b.admin.token)).items).toMatchObject([{ description: 'Poutine', unitPriceCents: 1299 }]);
  });

  it('a cashier reads it and says what is sold out, and nothing else; another business sees none of it', async () => {
    const { items } = await add();
    const other = (await h.business()).admin.token;
    const changes: Array<[string, string, object?]> = [['POST', '', { items: LIST }], ['PUT', `/${items[0].id}`, { unitPriceCents: 1 }], ['DELETE', `/${items[0].id}`], ['PUT', '/order', { ids: items.map((i: any) => i.id) }]];
    for (const [method, path, body] of changes) expect((await call(method, path, body, cashier)).status).toBe(403);
    expect((await call('GET', '', undefined, other)).body).toEqual({ items: [] });
    for (const [method, path, body] of changes.slice(1, 3)) expect((await call(method, path, body, other)).status).toBe(404);
    expect((await call('PUT', `/${items[0].id}/available`, { available: false }, other)).status).toBe(404);
    expect((await call('PUT', '/order', { ids: items.map((i: any) => i.id) }, other)).status).toBe(409);
    expect((await call('GET', '', undefined, '')).status).toBe(401);
    expect((await call('GET')).body.items).toEqual(items);
  });

  it('what is not an item is refused, and nothing of the list is kept', async () => {
    const bad = [{ name: '', unitPriceCents: 1 }, { name: ' ', unitPriceCents: 1 }, { name: 'x'.repeat(101), unitPriceCents: 1 }, { name: 'Jus' }, { name: 'Jus', unitPriceCents: -1 }, { name: 'Jus', unitPriceCents: 1.5 }, { name: 'Jus', unitPriceCents: 1e9 }, { name: 'Jus', unitPriceCents: 1, tax: 'XX' }, { name: 'Jus', unitPriceCents: 1, category: 'x'.repeat(41) }];
    for (const item of bad) expect((await call('POST', '', { items: [POUTINE, item] })).status).toBe(400);
    for (const body of [{}, { items: [] }, { items: [POUTINE, { ...POUTINE, name: 'POUTINE' }] }]) expect((await call('POST', '', body)).status).toBe(400);
    expect((await call('GET')).body.items).toEqual([]);
    const [poutine] = (await add([POUTINE])).items;
    for (const body of [{ name: null }, { name: '' }, { unitPriceCents: null }, { tax: null }]) expect((await call('PUT', `/${poutine.id}`, body)).status).toBe(400);
  });

  it('two managers paste the same list at the same moment: each item once; and a menu has an end', async () => {
    const both = await Promise.all([add(), add()]);
    expect(both.map((m) => m.added).sort()).toEqual([0, 4]);
    expect(names((await call('GET')).body)).toHaveLength(4);
    const many = Array.from({ length: 997 }, (_, i) => ({ name: `Article ${i}`, unitPriceCents: 100, category: 'Tout le reste' }));
    expect(await call('POST', '', { items: many })).toMatchObject({ status: 409, body: { error: 'menu_full' } });
    expect((await add(many.slice(1))).items).toHaveLength(1000);
  });
});
