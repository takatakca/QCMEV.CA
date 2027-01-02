/**
 * The dashboard reads the API answers the backend really sends. Regression: the home page's « Environnement » tile read
 * a field GET /api/operators/mev-status never had, so it always showed « – ».
 * This test calls the real services (stubbed database) and checks every field the pages read exists in the answer.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { loadConfig } from '../src/config/app-config';
import { FoodHubLocationsService } from '../src/integrations/foodhub/foodhub-locations';
import { ATTENTION_CODES, DeviceState, MevStatusService } from '../src/operators/mev-status';
import { OperatorsService } from '../src/operators/operators';

/* eslint-disable @typescript-eslint/no-explicit-any */
const cfg = loadConfig({ JWT_SECRET: crypto.randomBytes(32).toString('hex'), PRIVATE_KEY_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex') });
const page = (rel: string) => fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'pages', rel), 'utf8');
/** Every `<name>.field` / `<name>?.field` the page reads (first level only). */
const reads = (src: string, name: string) => [...new Set([...src.matchAll(new RegExp(`\\b${name}\\??\\.([A-Za-z_]\\w*)`, 'g'))].map((m) => m[1]))];

/** The names declared in `export interface <name> { … }` of a page's library. */
const declared = (src: string, name: string) => {
  const body = src.match(new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '';
  return [...body.matchAll(/^ {2}([A-Za-z_]\w*)\??:/gm)].map((m) => m[1]);
};
const library = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'lib', 'mev-status.ts'), 'utf8');

const now = Date.now();
/** One device ready, with a sale that has waited a day and another one refused: every field of the answer is filled. */
const database: any = {
  operator: { findUnique: async () => ({ id: 'op', name: 'Restaurant Démo', sector: 'RBC', address: null, city: 'Montréal', province: 'QC', postalCode: null, addressUtc: '-05:00', phone: null, email: null, environment: 'SIMULATOR', createdAt: new Date(), closedAt: null }) },
  device: {
    findMany: async () => [{ id: 'd', serialNumber: 'S', name: 'Cuisine', deviceType: 'SERVER', isActive: true, fileNumber: 'F', authorizationCodeEnc: 'E', mevDeviceId: 'SIM1', offlineMode: false, offlineSince: null, lastSyncAt: null, certificates: [{ type: 'SEV', validUntil: new Date(now + 500 * 86_400_000) }, { type: 'MEV_WEB', validUntil: null }] }],
  },
  transaction: {
    groupBy: async ({ _min }: any) => [{ deviceId: 'd', _count: { _all: 2 }, ...(_min ? { _min: { createdAt: new Date(now - 30 * 3_600_000) } } : { _max: { createdAt: new Date(now) } }) }],
    findFirst: async () => ({ deviceId: 'd', mevStatus: 'REJECTED' }),
    aggregate: async () => ({ _count: { _all: 1 }, _min: { createdAt: new Date(now - 86_400_000) } }),
  },
  sEVUser: { findMany: async () => [{ id: 'me' }] },
  auditLog: { findFirst: async () => ({ createdAt: new Date(now - 3_600_000) }) },
};

describe('dashboard home and banner (frontend/src/lib/mev-status.ts) ↔ GET /api/operators/mev-status', () => {
  const mevWeb: any = { reachability: () => ({ mevReachable: true, lastOkAt: null, lastFailAt: null }) };
  const status = () => new MevStatusService(cfg, database, mevWeb, {} as any).status('op', 'me', now);

  it('every field the site declares exists in the answer', async () => {
    const answer = await status();
    const missing = (name: string, value: object) => declared(library, name).filter((f) => !(f in value));
    for (const name of ['MevStatus', 'DeviceStatus', 'Attention']) expect(declared(library, name).length).toBeGreaterThan(4);
    expect(missing('MevStatus', answer)).toEqual([]);
    expect(missing('DeviceStatus', answer.devices[0])).toEqual([]);
    const everything = Object.assign({}, ...answer.attention);
    expect(missing('Attention', everything)).toEqual([]);
  });

  it('never the file number nor the authorization code', async () => {
    expect(JSON.stringify(await status())).not.toMatch(/fileNumber|authorizationCode/);
  });

  it('every code of the API has its words (French here; a missing English or Spanish one does not compile)', async () => {
    const words = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'lib', 'i18n-dashboard.ts'), 'utf8').split('export const dashboardEn')[0];
    const has = (key: string) => words.includes(`  '${key}': `);
    const counted = [...(library.match(/COUNTED: AttentionCode\[\] = \[([^\]]*)\]/)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(counted.length).toBeGreaterThan(3);
    for (const code of ATTENTION_CODES) for (const key of counted.includes(code) ? [`todo.${code}.one`, `todo.${code}.many`] : [`todo.${code}`]) expect([key, has(key)]).toEqual([key, true]);
    const states: DeviceState[] = ['inactive', 'incomplete', 'wrongEnvironment', 'noCertificate', 'certificateExpired', 'ready'];
    for (const state of states) expect([state, has(`state.${state}`)]).toEqual([state, true]);
  });

  it('the business card reads GET /operators/me, which never carries an identity number or the authorization code', async () => {
    const me = await new OperatorsService(cfg, database, {} as any, mevWeb, {} as any).me('op');
    const fields = reads(page('index.tsx'), 'operator');
    expect(fields.length).toBeGreaterThan(0);
    expect(fields.filter((f) => !(f in me))).toEqual([]);
    const identity = ['neq', 'authorizationCode', 'authorizationCodeEnc', 'fileNumber', 'noTPS', 'noTVQ'];
    expect(Object.keys(me).filter((k) => identity.includes(k))).toEqual([]);
  });
});

describe('Food Hub kitchens card (frontend/src/components/FoodHubLocations.tsx) ↔ /operators/foodhub-locations', () => {
  it('every field the card reads exists in the list and link answers', async () => {
    const mapping = { id: 'm1', tenantId: 'takatak', locationId: 'KITCHEN_A', operatorId: 'op', deviceId: 'd', isActive: true };
    const prisma: any = {
      device: { findFirst: async () => ({ id: 'd', isActive: true, serialNumber: 'S' }), findUniqueOrThrow: async () => ({ id: 'd', name: 'Cuisine', serialNumber: 'S', mevDeviceId: 'SIM1' }) },
      locationMapping: { findMany: async () => [mapping], findUnique: async () => mapping, update: async () => mapping },
      sEVUser: { findUnique: async () => ({ id: 'auto', isActive: true, mevRegisteredAt: new Date() }) },
    };
    const certificates: any = { readiness: async () => ({ deviceReady: true, certReady: true, certificateValidUntil: null }) };
    const svc = new FoodHubLocationsService(cfg, prisma, certificates, {} as any, { log: async () => undefined } as any);
    const list = await svc.list('op');
    const linked = await svc.link({ sub: 'u', operatorId: 'op', role: 'ADMIN' } as any, { tenantId: 'takatak', locationId: 'KITCHEN_A', deviceId: 'd' });
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'components', 'FoodHubLocations.tsx'), 'utf8');
    expect(src).toMatch(/data\?\.locations/);
    expect(src).toMatch(/data\.foodhubEnabled/);
    expect(Object.keys(list)).toEqual(expect.arrayContaining(['locations', 'foodhubEnabled']));
    const row = reads(src, 'l');
    expect(row.length).toBeGreaterThan(5);
    expect(row.filter((f) => !(f in list.locations[0]))).toEqual([]);
    const afterLink = [...src.matchAll(/\br\.data\??\.([A-Za-z_]\w*)/g)].map((m) => m[1]);
    expect(afterLink.filter((f) => !(f in linked))).toEqual([]);
  });
});
