/**
 * Finding a sale and exporting a period, against the whole API and a real PostgreSQL. Sales are issued through the API
 * (local simulator), then copied to other days directly in the database to make a history.
 *
 * Needs a migrated PostgreSQL (DATABASE_URL) and QCMEV_DB_TESTS=1, like test/sw77 (`npm run test:integration`).
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Transaction } from '@prisma/client';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';
import { civilTime } from '../../src/common/time';
import { loadConfig } from '../../src/config/app-config';
import { PrismaService } from '../../src/prisma/prisma.service';

const RUN = process.env.QCMEV_DB_TESTS === '1' && !!process.env.DATABASE_URL;
const suite = RUN ? describe : describe.skip;
jest.setTimeout(120_000);

const hex = (n: number) => crypto.randomBytes(n).toString('hex');
const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as net.AddressInfo; s.close(() => resolve(port)); });
});
const iso = (civilDate: string) => `${civilDate.slice(0, 4)}-${civilDate.slice(4, 6)}-${civilDate.slice(6, 8)}`;
const today = iso(civilTime().civilDate);

/* eslint-disable @typescript-eslint/no-explicit-any */
suite('Transactions: find a sale, export a period (database + local simulator)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let base = '';
  let stateDir = '';
  let admin = '';
  let cashier = '';
  let neighbour = '';
  let cashierId = '';
  let operatorId = '';
  let device = '';
  let poutine: any;
  const address = () => `198.51.${crypto.randomInt(0, 256)}.${crypto.randomInt(1, 255)}`;

  async function raw(method: string, p: string, body?: unknown, token = admin): Promise<Response> {
    return fetch(`${base}/api${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': address(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  async function ok(method: string, p: string, body?: unknown, token = admin): Promise<any> {
    const r = await raw(method, p, body, token);
    const text = await r.text();
    if (r.status >= 300) throw new Error(`${method} ${p} → ${r.status}: ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : null;
  }
  const search = (filter: Record<string, string | number> = {}, token = admin) => ok('GET', `/transactions/search?${new URLSearchParams(Object.entries(filter).map(([k, v]) => [k, String(v)]))}`, undefined, token);
  const names = (r: any) => r.items.map((t: any) => t.items[0].description);
  const sell = (description: string, unitPriceCents: number, extra: Record<string, unknown> = {}, token = admin) =>
    ok('POST', '/transactions', { deviceId: device, items: [{ description, quantity: '1', unitPriceCents, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP', ...extra }, token);

  /** Copies of a real sale on other days, as if they had been issued then. */
  async function history(source: Transaction, count: number, day: (i: number) => string, over: (i: number) => Partial<Transaction> = () => ({})) {
    const { _max } = await prisma.transaction.aggregate({ where: { deviceId: source.deviceId }, _max: { deviceSeq: true } });
    const rows = Array.from({ length: count }, (_, i) => {
      const civilDate = day(i);
      const n = 1000 + i;
      return { ...source, id: crypto.randomUUID(), transactionNumber: n, noTrans: String(n), civilDate, datTrans: `${civilDate}${String(8 + (i % 12)).padStart(2, '0')}${String(i % 60).padStart(2, '0')}00`, deviceSeq: (_max.deviceSeq ?? 0) + 1 + i, mevTransactionNumber: `HIST${hex(5)}`, ...over(i) };
    });
    await prisma.transaction.createMany({ data: rows as any });
    await prisma.transactionItem.createMany({ data: rows.map((r, i) => ({ transactionId: r.id, description: `Historique ${i}`, quantity: '1', unitPriceCents: r.subtotalCents, totalCents: r.subtotalCents })) });
    // The next sale of this device continues after them.
    await prisma.device.update({ where: { id: source.deviceId }, data: { lastSeq: (_max.deviceSeq ?? 0) + count } });
    return rows;
  }

  beforeAll(async () => {
    const port = await freePort();
    stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qcmev-sales-'));
    const cfg = loadConfig({
      ...process.env, PORT: String(port), MEV_ENVIRONMENT: 'SIMULATOR', SIMULATOR_URL: '', MEV_QR_BASE_URL: '', MEV_SIMULATOR_STATE_DIR: stateDir, MEV_OFFLINE_FLUSH_SECONDS: '0',
      QCMEV_FOODHUB_ENABLED: 'false', QCMEV_PUBLIC_REGISTRATION: 'true', QCMEV_RATE_LIMIT_PER_SECOND: '1000', QCMEV_RATE_LIMIT_PER_MINUTE: '100000',
      JWT_SECRET: hex(32), PRIVATE_KEY_ENCRYPTION_KEY: hex(32), LOG_LEVEL: 'warn',
    });
    app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(cfg), { rawBody: true, logger: ['error'] });
    configureApp(app, cfg);
    await app.listen(port, '127.0.0.1');
    prisma = app.get(PrismaService);
    base = `http://127.0.0.1:${port}`;

    const open = async () => {
      const username = `patron-${hex(3)}`;
      const password = `Adm-${hex(10)}`;
      await ok('POST', '/operators/register', { name: `Restaurant ${username} (données fictives)`, neq: String(1_000_000_000 + crypto.randomInt(0, 999_999_999)), noTPS: '000000000RT0001', noTVQ: '0000000000TQ0001', adminUsername: username, adminPassword: password, adminFirstName: 'Patronne', adminLastName: 'Essai' }, '');
      return ok('POST', '/auth/login', { username, password }, '');
    };
    const mine = await open();
    admin = mine.accessToken;
    operatorId = mine.user.operatorId;
    neighbour = (await open()).accessToken;
    device = (await ok('POST', '/devices', { serialNumber: `VENTES-${hex(3)}`, name: 'Caisse 1', fileNumber: 'ER0000', authorizationCode: 'XXXX-XXXX' })).id;
    await ok('POST', `/devices/${device}/certificate`, {});
    const username = `caisse-${hex(3)}`;
    const temporary = `Tmp-${hex(10)}`;
    cashierId = (await ok('POST', '/operators/users', { username, password: temporary, firstName: 'Hélène', lastName: 'Roy' })).id;
    const first = await ok('POST', '/auth/login', { username, password: temporary }, '');
    cashier = (await ok('PUT', '/auth/password', { currentPassword: temporary, newPassword: `Own-${hex(10)}` }, first.accessToken)).accessToken;

    // Today: two sales (one by the cashier), a refund, an addition, a copy, a training sale.
    poutine = await sell('Poutine régulière', 1299, { tipCents: 200, externalRef: 'UE-4471' });
    await sell('Café glacé 100% arabica', 450, { paymentMode: 'DEB' }, cashier);
    await ok('POST', `/transactions/${poutine.id}/cancel`, {});
    await sell('Table 4', 5000, { documentKind: 'ADDITION', paymentMode: 'AUC' });
    await ok('POST', `/transactions/${poutine.id}/reprint`, { mode: 'DUP' });
    await sell('Essai de formation', 800, { training: true });
  });

  afterAll(async () => {
    await app?.close();
    if (stateDir) fs.rmSync(stateDir, { recursive: true, force: true });
  });

  it('the day, newest first, with only what the page shows', async () => {
    const r = await search();
    expect(r).toMatchObject({ page: 1, pageSize: 50, total: 6 });
    expect(names(r)).toEqual(['Essai de formation', 'Poutine régulière', 'Table 4', 'Poutine régulière', 'Café glacé 100% arabica', 'Poutine régulière']);
    expect(r.items[5]).toMatchObject({ id: poutine.id, documentKind: 'RECEIPT', printMode: 'FAC', transactionMode: 'OPE', paymentMode: 'ARG', mevStatus: 'ACCEPTED', subtotalCents: 1299, tipCents: 200, externalRef: 'UE-4471', counted: true, itemCount: 1, device: 'Caisse 1', soldBy: 'Patronne Essai' });
    expect(r.items[3]).toMatchObject({ documentKind: 'CREDIT_NOTE', counted: true, relatedNoTrans: poutine.noTrans });
    expect(r.items.filter((t: any) => !t.counted).map((t: any) => `${t.documentKind}/${t.printMode}/${t.transactionMode}`)).toEqual(['RECEIPT/FAC/FOR', 'RECEIPT/DUP/OPE', 'ADDITION/FAC/OPE']);
    expect(JSON.stringify(r)).not.toMatch(/signature|hashChain|requestJson|qrContent|000000000RT0001|0000000000TQ0001|password/i);
  });

  it('by item, number, amount, MEV-WEB number or order reference', async () => {
    expect((await search({ q: 'POUTINE' })).total).toBe(3); // the sale, its refund, its copy
    expect((await search({ q: 'café' })).total).toBe(1);
    expect((await search({ q: '100%' })).total).toBe(1); // % is an ordinary character
    expect((await search({ q: 'a_a' })).total).toBe(0); // and so is _
    const total = poutine.totalCents / 100;
    for (const q of [total.toFixed(2), `${total.toFixed(2).replace('.', ',')} $`]) expect([q, (await search({ q, kind: 'SALES' })).items.map((t: any) => t.totalCents)]).toEqual([q, [-poutine.totalCents, poutine.totalCents]]);
    expect((await search({ q: poutine.mevTransactionNumber })).items.map((t: any) => t.id)).toEqual([poutine.id]);
    expect((await search({ q: 'ue-4471' })).items.some((t: any) => t.id === poutine.id)).toBe(true);
    expect((await search({ q: poutine.noTrans })).items.some((t: any) => t.id === poutine.id)).toBe(true);
    expect((await search({ q: 'introuvable' }))).toMatchObject({ total: 0, items: [] });
  });

  it('by kind, and totals that count sales minus refunds, like the daily summary', async () => {
    const count = async (kind: string) => (await search({ kind })).total;
    expect([await count('SALES'), await count('RECEIPT'), await count('CREDIT_NOTE'), await count('UNPAID'), await count('COPY'), await count('TRAINING')]).toEqual([3, 2, 1, 1, 1, 1]);
    const daily = await ok('GET', '/transactions/daily-summary');
    for (const filter of [{}, { from: today, to: today }, { kind: 'SALES' }] as Array<Record<string, string>>) {
      expect((await search(filter)).totals).toEqual({ receipts: 2, creditNotes: 1, salesCents: daily.salesCents, creditNotesCents: daily.creditNotesCents, tpsCents: daily.tpsCents, tvqCents: daily.tvqCents, totalCents: daily.salesCents + daily.creditNotesCents + daily.tpsCents + daily.tvqCents, tipCents: expect.any(Number), discountCents: 0 });
    }
    expect((await search({ kind: 'COPY' })).totals).toMatchObject({ receipts: 0, totalCents: 0 }); // a copy is not a second sale
  });

  it('by MEV-WEB state', async () => {
    await ok('POST', '/mev-simulator/_control', { mevDown: true }, '');
    let waiting: any;
    try {
      waiting = await sell('Vendu pendant la panne', 600);
    } finally {
      await ok('POST', '/mev-simulator/_control', { mevDown: false }, '');
    }
    expect((await search({ state: 'WAITING' })).items.map((t: any) => t.id)).toEqual([waiting.id]);
    expect((await search({ state: 'REJECTED' })).total).toBe(0);
    await ok('POST', `/devices/${device}/flush-queue`, {});
    expect((await search({ state: 'WAITING' })).total).toBe(0);
    expect((await search({ state: 'ACCEPTED', q: 'panne' })).total).toBe(1);
  });

  it('by person: for managers; a cashier finds a sale but sees neither who sold it nor the totals', async () => {
    expect(names(await search({ userId: cashierId }))).toEqual(['Café glacé 100% arabica']);
    expect((await search({ userId: cashierId })).items[0].soldBy).toBe('Hélène Roy');
    const hers = await search({ q: 'poutine', userId: cashierId }, cashier);
    expect(hers).toMatchObject({ total: 3, totals: null }); // the filter by person is ignored too
    expect(JSON.stringify(hers)).not.toContain('soldBy');
    expect((await raw('GET', `/transactions/export?from=${today}&to=${today}`, undefined, cashier)).status).toBe(403);
  });

  it('another business sees nothing of it, whatever it asks', async () => {
    for (const f of [{}, { q: 'poutine' }, { deviceId: device }, { userId: cashierId }] as Array<Record<string, string>>) expect(await search(f, neighbour)).toMatchObject({ total: 0, items: [], totals: { receipts: 0, totalCents: 0 } });
    const file = await (await raw('GET', `/transactions/export?from=${today}&to=${today}`, undefined, neighbour)).text();
    expect(file.trim().split('\r\n')).toHaveLength(1); // the titles only
    expect((await raw('GET', '/transactions/search', undefined, '')).status).toBe(401);
  });

  it('a person whose identity was erased stays nameless, in the list and in the file', async () => {
    const before = await prisma.sEVUser.findUniqueOrThrow({ where: { id: cashierId }, select: { firstName: true, lastName: true, username: true, erasedAt: true } });
    await prisma.sEVUser.update({ where: { id: cashierId }, data: { firstName: '', lastName: '', username: `efface-${hex(6)}`, erasedAt: new Date() } });
    try {
      expect((await search({ q: 'arabica' })).items[0].soldBy).toBe('Identité effacée');
      const file = await (await raw('GET', `/transactions/export?from=${today}&to=${today}&q=arabica`)).text();
      expect([file.includes(';Identité effacée;'), file.includes('efface-'), file.includes('Hélène')]).toEqual([true, false, false]);
    } finally {
      await prisma.sEVUser.update({ where: { id: cashierId }, data: before });
    }
  });

  it('a closed business still finds and exports its sales', async () => {
    const { total } = await search();
    await prisma.operator.update({ where: { id: operatorId }, data: { closedAt: new Date() } });
    try {
      expect((await search()).total).toBe(total);
      expect((await raw('GET', `/transactions/export?from=${today}&to=${today}`)).status).toBe(200);
      expect((await raw('POST', '/transactions', { deviceId: device, items: [{ description: 'Trop tard', quantity: '1', unitPriceCents: 100, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP' })).status).toBe(403);
    } finally {
      await prisma.operator.update({ where: { id: operatorId }, data: { closedAt: null } });
    }
  });

  it('a request that makes no sense is refused (400)', async () => {
    for (const q of ['from=2027-02-29', 'from=01-12-2026', 'from=2026-12-31&to=2026-12-01', 'kind=VENTE', 'page=0', 'pageSize=5000', 'userId=x']) expect([q, (await raw('GET', `/transactions/search?${q}`)).status]).toEqual([q, 400]);
    for (const q of ['', 'from=2026-01-01', 'from=2025-01-01&to=2026-12-31']) expect([q, (await raw('GET', `/transactions/export?${q}`)).status]).toEqual([q, 400]);
  });

  describe('with a history of 1,203 sales in October and November 2025', () => {
    let rows: Array<Transaction & Record<string, unknown>>;
    beforeAll(async () => {
      const source = await prisma.transaction.findUniqueOrThrow({ where: { id: poutine.id } });
      rows = (await history(source, 1203, (i) => (i < 600 ? `202510${String(1 + (i % 31)).padStart(2, '0')}` : `202511${String(1 + (i % 30)).padStart(2, '0')}`), (i) => ({ subtotalCents: 1000 + i, tpsCents: 50, tvqCents: 100, totalCents: 1150 + i, tipCents: null, externalRef: i === 7 ? '=cmd|calc;"x"' : null }))) as never;
    });
    // These copies have no signature chain of their own: none may stay where tools/local-run verifies the chain of every sale.
    afterAll(async () => {
      const transactionId = { in: (rows as Array<{ id: string }>).map((r) => r.id) };
      await prisma.transactionItem.deleteMany({ where: { transactionId } });
      await prisma.transaction.deleteMany({ where: { id: transactionId } });
    });

    it('the first and last day are included, and no other', async () => {
      const inside = (from: string, to: string) => rows.filter((r) => iso(r.civilDate) >= from && iso(r.civilDate) <= to).length;
      for (const [from, to] of [['2025-10-01', '2025-10-31'], ['2025-10-31', '2025-11-01'], ['2025-11-30', '2025-11-30'], ['2025-12-01', '2025-12-31']]) expect([from, (await search({ from, to })).total]).toEqual([from, inside(from, to)]);
      expect((await search({ to: '2025-10-31' })).total).toBe(600);
      expect((await search({ from: '2025-11-01' })).total).toBeGreaterThan(603); // today's too
    });

    it('page after page: every sale once, in order', async () => {
      const seen: any[] = [];
      for (let page = 1; page <= 7; page++) {
        const r = await search({ from: '2025-10-01', to: '2025-11-30', page, pageSize: 200 });
        expect(r.total).toBe(1203);
        seen.push(...r.items);
      }
      expect(new Set(seen.map((t) => t.id)).size).toBe(1203);
      expect(seen.map((t) => t.datTrans)).toEqual([...seen.map((t) => t.datTrans)].sort().reverse());
      expect((await search({ from: '2025-10-01', to: '2025-11-30', page: 8, pageSize: 200 })).items).toEqual([]);
    });

    it('the file: every document of the period once, oldest first, and amounts that add up', async () => {
      const r = await raw('GET', '/transactions/export?from=2025-10-01&to=2025-11-30');
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toBe('text/csv; charset=utf-8');
      expect(r.headers.get('content-disposition')).toBe('attachment; filename="ventes-2025-10-01-au-2025-11-30.csv"');
      expect(r.headers.get('cache-control')).toBe('no-store');
      const bytes = Buffer.from(await r.arrayBuffer());
      expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // accents in Excel
      const lines = bytes.subarray(3).toString('utf8').split('\r\n');
      expect(lines.pop()).toBe('');
      const titles = lines[0].split(';');
      expect(lines).toHaveLength(1 + 1203);
      const at = (title: string) => titles.indexOf(title);
      const cells = lines.slice(1).filter((l) => !l.includes('"')).map((l) => l.split(';'));
      expect(cells).toHaveLength(1202);
      expect(cells.every((c) => c.length === titles.length)).toBe(true);
      expect(cells.map((c) => `${c[at('Date')]} ${c[at('Heure')]}`)).toEqual([...cells.map((c) => `${c[at('Date')]} ${c[at('Heure')]}`)].sort());
      const cents = (s: string) => Number(s.replace(',', ''));
      const totals = (await search({ from: '2025-10-01', to: '2025-11-30' })).totals;
      expect(cells.reduce((s, c) => s + cents(c[at('Total')]), 0) + 1157).toBe(totals.totalCents); // + the quoted line below
      expect(new Set(cells.map((c) => c[at('Numéro')])).size).toBe(1202);
      expect(cells[0][at('Paiement')]).toBe('Argent comptant');
      expect(lines.find((l) => l.includes('cmd'))).toContain(`"'=cmd|calc;""x"""`); // never a formula
      const trail = await prisma.auditLog.findFirstOrThrow({ where: { operatorId, entityType: 'SalesExport' }, orderBy: { createdAt: 'desc' } });
      expect(trail.description).toBe('sales exported (CSV): 2025-10-01 → 2025-11-30, 1203 document(s)');
      const shown = (await ok('GET', '/operators/audit?type=SETTINGS_CHANGED')).entries.find((e: any) => e.id === trail.id);
      expect(shown).toMatchObject({ action: 'salesExported', by: { name: 'Patronne Essai' }, about: null });
    });

    it('the file follows the same filters as the page; six files a minute for each person', async () => {
      await ok('PUT', `/operators/users/${cashierId}/role`, { role: 'MANAGER' }); // the admin has had theirs, in the tests above
      const ask = (q: string) => raw('GET', `/transactions/export?from=${today}&to=${today}${q}`, undefined, cashier);
      const file = async (q: string) => (await (await ask(q)).text()).trim().split('\r\n').slice(1);
      expect(await file('&kind=CREDIT_NOTE')).toHaveLength(1);
      expect((await file('&kind=CREDIT_NOTE'))[0]).toMatch(new RegExp(`;Note de crédit;oui;non;Poutine régulière;-12,99;;-0,65;-1,30;-14,94;.*;${poutine.noTrans} du ${today};`));
      const all = await file('');
      expect(all).toHaveLength((await search({ from: today, to: today })).total);
      expect(all.filter((l) => l.includes(';oui;non;'))).toHaveLength((await search({ from: today, to: today, kind: 'SALES' })).total);
      expect(all.find((l) => l.includes('Essai de formation'))).toContain(';Facture;non;oui;');
      expect(all.find((l) => l.includes('Copie du commerçant'))).toContain(';Copie du commerçant : Facture;non;non;');
      const more = [];
      for (let i = 0; i < 4; i++) more.push((await ask('&kind=CREDIT_NOTE')).status);
      expect(more).toEqual([200, 200, 429, 429]); // one refused above when she was a cashier, three files, two more; each from another address
    });

    it('a long history is read through its index', async () => {
      await prisma.$executeRawUnsafe('ANALYZE "Transaction"');
      const plan = await prisma.$queryRawUnsafe<Array<Record<string, string>>>(`EXPLAIN SELECT id FROM "Transaction" WHERE "operatorId" = '${operatorId}' AND "civilDate" BETWEEN '20251101' AND '20251102' ORDER BY "datTrans" DESC LIMIT 50`);
      expect(plan.map((l) => Object.values(l)[0]).join('\n')).toMatch(/Transaction_(operatorId_civilDate_datTrans|civilDate)_idx/);
    });
  });
});
