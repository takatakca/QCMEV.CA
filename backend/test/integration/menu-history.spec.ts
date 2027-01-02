/** The menus that are kept (src/menu/menu-history.ts), over a real PostgreSQL: what the menu said, at what price, and when. */
import { Business, Harness, RUN_DB } from './harness';
import { civilTime, startOfDay } from '../../src/common/time';
import { changingMenu } from '../../src/menu/menu-history';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('the menus that are kept', () => {
  let h: Harness;
  let b: Business;
  beforeAll(async () => { h = await Harness.start(); }, 60_000);
  afterAll(() => h.stop());
  beforeEach(async () => { b = await h.business(); });

  const call = (method: string, path = '', body?: object, token = b.admin.token) => h.api(method, `/menu${path}`, body, token);
  const day = (ago = 0) => civilTime(new Date(Date.now() - ago * 86_400_000)).iso.slice(0, 10);
  const today = day();
  const on = async (date: string, token?: string) => (await call('GET', `/history?on=${date}`, undefined, token)).body;
  const shown = async (date: string) => (await on(date)).items.map((i: any) => [i.name, i.contents, i.unitPriceCents, i.from !== null, i.until !== null]);
  const versions = () => h.prisma.menuItemVersion.findMany({ where: { operatorId: b.operatorId }, orderBy: [{ from: 'asc' }, { name: 'asc' }] });
  /** As if all that is kept so far had happened some days before. */
  const daysAgo = async (days: number) => {
    await h.prisma.$executeRaw`UPDATE "MenuItemVersion" SET "from" = "from" - make_interval(days => ${days}::int), "until" = "until" - make_interval(days => ${days}::int) WHERE "operatorId" = ${b.operatorId}`;
    await h.prisma.$executeRaw`UPDATE "MenuItem" SET "updatedAt" = "updatedAt" - make_interval(days => ${days}::int) WHERE "operatorId" = ${b.operatorId}`;
  };
  const LUNCH = { name: 'Menu du jour n° 1', unitPriceCents: 1895, category: 'Midi', contents: '  Soupe aux légumes \r\n\n Poulet rôti  ou  saumon\nCafé ' };

  it('what an item includes, kept with its price: the menu of any day is there, whatever became of it since', async () => {
    const { items } = (await call('POST', '', { items: [LUNCH, { name: 'Poutine', unitPriceCents: 1299 }] })).body;
    expect(items[0]).toMatchObject({ name: 'Menu du jour n° 1', contents: 'Soupe aux légumes\nPoulet rôti ou saumon\nCafé' });
    await daysAgo(10);
    await call('PUT', `/${items[0].id}`, { contents: 'Potage\nPâtes\nThé', unitPriceCents: 1995 });
    await daysAgo(5); // ten and five: the first one fifteen days ago
    await call('DELETE', `/${items[0].id}`);
    await call('PUT', `/${items[1].id}`, { name: 'Poutine classique' });

    const first = ['Menu du jour n° 1', 'Soupe aux légumes\nPoulet rôti ou saumon\nCafé', 1895];
    const second = ['Menu du jour n° 1', 'Potage\nPâtes\nThé', 1995];
    expect(await on(day(16))).toEqual({ on: day(16), since: day(15), items: [] });
    expect(await shown(day(15))).toEqual([[...first, true, false], ['Poutine', null, 1299, true, false]]);
    expect(await shown(day(8))).toEqual([[...first, false, false], ['Poutine', null, 1299, false, false]]);
    expect(await shown(day(5))).toEqual([[...first, false, true], [...second, true, false], ['Poutine', null, 1299, false, false]]);
    expect(await shown(day(1))).toEqual([[...second, false, false], ['Poutine', null, 1299, false, false]]);
    expect(await shown(today)).toEqual([[...second, false, true], ['Poutine', null, 1299, false, true], ['Poutine classique', null, 1299, true, false]]);
    expect((await on(today)).items[0].until).toMatch(/^\d\d:\d\d$/);
    expect((await call('GET')).body.items.map((i: any) => i.name)).toEqual(['Poutine classique']);
  });

  it('sold out, or moved: the menu says the same thing, and nothing more is kept; a list pasted again neither', async () => {
    const LIST = [LUNCH, { name: 'Poutine', unitPriceCents: 1299 }];
    const { items } = (await call('POST', '', { items: LIST })).body;
    await call('PUT', `/${items[0].id}/available`, { available: false });
    await call('PUT', '/order', { ids: [items[1].id, items[0].id] });
    await call('POST', '', { items: LIST });
    await call('PUT', `/${items[0].id}`, { unitPriceCents: 1895 });
    expect((await versions()).map((v) => [v.name, v.until])).toEqual([['Menu du jour n° 1', null], ['Poutine', null]]);
    // A list without the column leaves what the item includes as it is; the field emptied by hand says that there is nothing.
    await call('POST', '', { items: [{ name: LUNCH.name, unitPriceCents: 1995 }] });
    expect((await call('GET')).body.items[1]).toMatchObject({ unitPriceCents: 1995, contents: expect.stringContaining('Soupe') });
    expect((await call('PUT', `/${items[0].id}`, { contents: ' \n ' })).body.items[1]).toMatchObject({ contents: null });
    expect((await versions()).filter((v) => v.itemId === items[0].id)).toHaveLength(3);
  });

  it('the previous release, which keeps nothing, changed the menu after a rollback: caught up with, at the time it says', async () => {
    const { items } = (await call('POST', '', { items: [{ name: 'Poutine', unitPriceCents: 1299 }, { name: 'Soupe', unitPriceCents: 695 }, { name: 'Jus', unitPriceCents: 300 }] })).body;
    await daysAgo(3);
    const then = new Date(Date.now() - 2 * 86_400_000);
    await h.prisma.menuItem.update({ where: { id: items[0].id }, data: { unitPriceCents: 1399, updatedAt: then } });
    await h.prisma.menuItem.delete({ where: { id: items[1].id } });
    await h.prisma.menuItem.create({ data: { operatorId: b.operatorId, name: 'Thé', nameKey: 'thé', unitPriceCents: 250, position: 4, updatedAt: then } });
    // Changed again here: what the other release had left is not lost.
    await call('PUT', `/${items[0].id}`, { unitPriceCents: 1499 });
    const kept = (await versions()).map((v) => [v.name, v.unitPriceCents, day(3) === civilTime(v.from).iso.slice(0, 10) ? 'before' : v.from.getTime() === then.getTime() ? 'then' : 'now', v.until && (v.until.getTime() === then.getTime() ? 'then' : 'now')]);
    expect(kept).toEqual([['Jus', 300, 'before', null], ['Poutine', 1299, 'before', 'then'], ['Soupe', 695, 'before', 'now'], ['Poutine', 1399, 'then', 'now'], ['Thé', 250, 'then', null], ['Poutine', 1499, 'now', null]]);
  });

  it('several people at the same moment: one version in force for each item, and no gap between two', async () => {
    const { items: [poutine] } = (await call('POST', '', { items: [{ name: 'Poutine', unitPriceCents: 1000 }] })).body;
    const answers = await Promise.all([1100, 1200, 1300, 1400, 1500].map((unitPriceCents) => call('PUT', `/${poutine.id}`, { unitPriceCents })));
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200, 200]);
    const kept = (await h.prisma.menuItemVersion.findMany({ where: { itemId: poutine.id }, orderBy: [{ until: { sort: 'asc', nulls: 'last' } }] }));
    expect(kept.filter((v) => !v.until).map((v) => v.unitPriceCents)).toEqual([(await call('GET')).body.items[0].unitPriceCents]);
    expect(new Set(kept.map((v) => v.unitPriceCents)).size).toBe(6);
    const starts = kept.map((v) => v.from.getTime()).sort();
    expect(kept.filter((v) => v.until).every((v) => starts.includes(v.until!.getTime()))).toBe(true);
  });

  it('looked at for the first time by two people at the same moment: what the menu says is kept once', async () => {
    await h.prisma.menuItem.create({ data: { operatorId: b.operatorId, name: 'Poutine', nameKey: 'poutine', unitPriceCents: 1299, position: 1 } });
    let second!: Promise<{ body: { items: unknown[] } }>;
    await changingMenu(h.prisma, b.operatorId, async () => {
      second = call('GET', `/history?on=${today}`);
      // Time enough to answer, if it did not wait for the first one to be done.
      await Promise.race([second, new Promise((done) => setTimeout(done, 700))]);
    });
    expect((await second).body.items).toHaveLength(1);
    expect(await versions()).toHaveLength(1);
  });

  it('a file for the accountant or an inspector: every version over a period', async () => {
    const { items } = (await call('POST', '', { items: [LUNCH, { name: '=Formule; "midi"', unitPriceCents: 1000, tax: 'F' }] })).body;
    await daysAgo(4);
    await call('PUT', `/${items[0].id}`, { unitPriceCents: 1995 });
    const r = await h.raw('GET', `/menu/history/export?from=${day(2)}&to=${today}`, b.admin.token);
    expect([r.status, r.headers.get('content-type'), r.headers.get('content-disposition')]).toEqual([200, 'text/csv; charset=utf-8', `attachment; filename="menus-${day(2)}-au-${today}.csv"`]);
    const text = Buffer.from(await r.arrayBuffer()).toString('utf8');
    expect(text.startsWith('\uFEFFDu;Au;Article;Comprend;Boissons;Catégorie;Prix avant taxes;Taxe\r\n')).toBe(true);
    const rows = text.trim().split('\r\n').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows.find((l) => l.includes('18,95'))).toMatch(new RegExp(`^${day(4)} \\d\\d:\\d\\d;${today} \\d\\d:\\d\\d;Menu du jour n° 1;Soupe aux légumes, Poulet rôti ou saumon, Café;;Midi;18,95;TPS et TVQ$`));
    expect(rows.find((l) => l.includes('19,95'))).toMatch(new RegExp(`^${today} \\d\\d:\\d\\d;;Menu du jour n° 1;`));
    expect(rows.find((l) => l.includes('10,00'))).toContain(`;"'=Formule; ""midi""";;;;10,00;TPS seulement`);
    expect((await (await h.raw('GET', `/menu/history/export?from=${day(9)}&to=${day(7)}`, b.admin.token)).text()).trim().split('\r\n')).toHaveLength(1);
  });

  it('for managers, each one their own business; a day that is none is refused', async () => {
    await call('POST', '', { items: [LUNCH] });
    const [cashier, manager] = [(await h.staff(b)).token, (await h.staff(b, 'MANAGER')).token];
    for (const path of [`/history?on=${today}`, `/history/export?from=${today}&to=${today}`]) {
      expect((await call('GET', path, undefined, cashier)).status).toBe(403);
      expect((await call('GET', path, undefined, '')).status).toBe(401);
    }
    expect((await on(today, manager)).items).toHaveLength(1);
    expect(await on(today, (await h.business()).admin.token)).toEqual({ on: today, since: null, items: [] });
    for (const path of ['/history', '/history?on=2026-02-30', '/history?on=hier', `/history?on=${day(-2)}`, `/history/export?from=${today}`, `/history/export?from=${today}&to=${day(1)}`]) expect([path, (await call('GET', path)).status]).toEqual([path, 400]);
    expect((await call('POST', '', { items: [{ ...LUNCH, contents: 'x'.repeat(501) }] })).status).toBe(400);
  });

  it('a day begins at midnight here, in winter, in summer and when the clocks change', () => {
    for (let at = Date.UTC(2026, 0, 1); at < Date.UTC(2027, 11, 31); at += 86_400_000) {
      const date = new Date(at).toISOString().slice(0, 10);
      const start = startOfDay(date);
      expect(civilTime(start).iso.slice(0, 19)).toBe(`${date}T00:00:00`);
      expect(civilTime(new Date(start.getTime() - 1)).iso.slice(0, 10) < date).toBe(true);
    }
  });
});
