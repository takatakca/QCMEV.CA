/**
 * Loi 25 self-service (src/privacy/privacy.ts), checked without a database:
 *  - the export gives a person their own information, in a structured format, and nothing secret;
 *  - a cashier never receives the business, the other staff or the devices; a manager receives those of their own
 *    operator only;
 *  - a rectification changes the first and last name only, never the nomUtil registered with MEV-WEB;
 *  - both are written to the audit trail, without the corrected values;
 *  - the routes require a signed-in user.
 */
import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { JwtAuthGuard } from '../src/auth/auth';
import { PRIVACY_EXPORT_ACTIVITY_LIMIT, PRIVACY_EXPORT_FORMAT, PrivacyController, PrivacyService, RectifyMeDto } from '../src/privacy/privacy';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SECRET_FIELDS = ['passwordHash', 'authorizationCodeEnc', 'encryptedPrivateKey', 'fileNumber', 'neq', 'noTPS', 'noTVQ', 'pemCertificate', 'csrPem'];

/** A fake database that holds secrets on every row, and applies Prisma's `select` like the real client. */
function harness() {
  const pick = (row: any, select?: Record<string, boolean>) => (select ? Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, row[k]])) : row);
  const users = [
    { id: 'u-admin', operatorId: 'op-1', username: 'gerant', firstName: 'Ada', lastName: 'Tremblay', role: 'ADMIN', mevUserName: 'Ada Tremblay', mevRegisteredAt: null, isActive: true, lastLoginAt: null, createdAt: new Date(0), updatedAt: new Date(0), externalId: null, passwordHash: '$2a$12$secret' },
    { id: 'u-cash', operatorId: 'op-1', username: 'caisse', firstName: 'Bo', lastName: 'Roy', role: 'CASHIER', mevUserName: 'Bo Roy', mevRegisteredAt: null, isActive: true, lastLoginAt: null, createdAt: new Date(0), updatedAt: new Date(0), externalId: null, passwordHash: '$2a$12$secret2' },
    { id: 'u-other', operatorId: 'op-2', username: 'ailleurs', firstName: 'Zed', lastName: 'Autre', role: 'ADMIN', mevUserName: 'Zed', mevRegisteredAt: null, isActive: true, lastLoginAt: null, createdAt: new Date(0), updatedAt: new Date(0), externalId: null, passwordHash: '$2a$12$secret3' },
  ];
  const operators = [{ id: 'op-1', name: 'Resto Un', neq: '1111111111', noTPS: '111111111RT0001', noTVQ: '1111111111TQ0001', sector: 'RBC', address: '1 rue A', city: 'Montréal', province: 'QC', postalCode: 'H2X 1Y4', addressUtc: '-05:00', phone: '514', email: 'a@example.test', environment: 'SIMULATOR', createdAt: new Date(0), updatedAt: new Date(0) }];
  const devices = [
    { id: 'd-1', operatorId: 'op-1', name: 'Caisse 1', serialNumber: 'SN-1', deviceType: 'SERVER', model: null, firmwareVersion: null, description: null, isActive: true, createdAt: new Date(0), updatedAt: new Date(0), fileNumber: 'ER0001', authorizationCodeEnc: 'enc' },
    { id: 'd-2', operatorId: 'op-2', name: 'Autre', serialNumber: 'SN-2', deviceType: 'SERVER', model: null, firmwareVersion: null, description: null, isActive: true, createdAt: new Date(0), updatedAt: new Date(0), fileNumber: 'ER0002', authorizationCodeEnc: 'enc2' },
  ];
  const closings = ['u-cash', 'u-admin'].map((userId, i) => ({ userId, operatorId: 'op-1', closedAt: new Date(0), device: { name: 'Caisse 1', serialNumber: 'SN-1' }, number: i + 1, floatCents: 10000, paidOutCents: 0, expectedCents: 15190, countedCents: 15040, leftCents: 10000, note: null, recountedAt: null, firstCountedCents: null, summary: { people: [{ userId: 'u-admin' }] } }));
  const audits: any[] = [];
  const calls: any = { auditTake: undefined as number | undefined, updates: [] as any[] };
  const match = (row: any, where: any) => Object.entries(where ?? {}).every(([k, v]) => row[k] === v);
  const prisma: any = {
    sEVUser: {
      findFirst: async (a: any) => { const r = users.find((u) => match(u, a.where)); return r ? pick(r, a.select) : null; },
      findMany: async (a: any) => users.filter((u) => match(u, a.where)).map((u) => pick(u, a.select)),
      update: async (a: any) => { calls.updates.push(a); const r = users.find((u) => u.id === a.where.id)!; Object.assign(r, a.data); return pick(r, a.select); },
    },
    operator: { findUnique: async (a: any) => { const r = operators.find((o) => match(o, a.where)); return r ? pick(r, a.select) : null; } },
    device: { findMany: async (a: any) => devices.filter((d) => match(d, a.where)).map((d) => pick(d, a.select)) },
    auditLog: { findMany: async (a: any) => { calls.auditTake = a.take; return [{ createdAt: new Date(0), eventType: 'AUTH_LOGIN', severity: 'INFO', description: 'login' }].filter(() => a.where.userId !== 'u-other'); } },
    transaction: { count: async (a: any) => (a.where.userId === 'u-cash' ? 7 : 0) },
    registerClosing: { findMany: async (a: any) => closings.filter((c) => match(c, a.where)).map((c) => pick(c, a.select)) },
  };
  const service = new PrivacyService(prisma, { log: async (e: any) => void audits.push(e) } as any);
  return { service, audits, calls, users };
}

const admin = { sub: 'u-admin', operatorId: 'op-1', role: 'ADMIN' as any };
const cashier = { sub: 'u-cash', operatorId: 'op-1', role: 'CASHIER' as any };

describe('Loi 25: access and portability (GET /api/privacy/export)', () => {
  it('gives a cashier their own account and activity, in a structured format, and nothing about the business or the other staff', async () => {
    const h = harness();
    const out: any = await h.service.export(cashier);
    expect(out).toMatchObject({ format: PRIVACY_EXPORT_FORMAT, version: 1, scope: 'account', policy: '/confidentialite' });
    expect(new Date(out.generatedAt).toISOString()).toBe(out.generatedAt);
    expect(out.legalBasis).toContain('art. 27');
    expect(out.account).toMatchObject({ id: 'u-cash', username: 'caisse', firstName: 'Bo', lastName: 'Roy', role: 'CASHIER' });
    expect(out.activity).toMatchObject({ count: 1, truncatedAt: PRIVACY_EXPORT_ACTIVITY_LIMIT });
    expect(out.sales).toEqual({ recordedUnderThisAccount: 7 });
    expect(out.registerClosings).toMatchObject({ count: 1, entries: [{ number: 1, expectedCents: 15190, countedCents: 15040 }] });
    expect(JSON.stringify(out.registerClosings)).not.toContain('u-admin'); // nothing about the others
    expect(out).not.toHaveProperty('business');
    expect(out).not.toHaveProperty('staff');
    expect(out).not.toHaveProperty('devices');
    expect(JSON.stringify(out)).not.toContain('gerant');
    expect(h.calls.auditTake).toBe(PRIVACY_EXPORT_ACTIVITY_LIMIT);
  });

  it('gives a manager the business contact details, the staff and the devices of their own operator only', async () => {
    const h = harness();
    const out: any = await h.service.export(admin);
    expect(out.scope).toBe('account+business');
    expect(out.business).toMatchObject({ id: 'op-1', name: 'Resto Un', email: 'a@example.test', phone: '514' });
    expect(out.staff.map((u: any) => u.username)).toEqual(['gerant', 'caisse']);
    expect(out.devices.map((d: any) => d.serialNumber)).toEqual(['SN-1']);
    const text = JSON.stringify(out);
    expect(text).not.toContain('ailleurs');
    expect(text).not.toContain('SN-2');
  });

  it('never exports a secret or an identity value, whoever asks', async () => {
    for (const who of [admin, cashier]) {
      const text = JSON.stringify(await harness().service.export(who));
      for (const f of SECRET_FIELDS) expect(text).not.toContain(`"${f}"`);
      for (const v of ['$2a$12$', '1111111111', '111111111RT0001', 'ER0001', '"enc"']) expect(text).not.toContain(v);
    }
  });

  it('says what is not included, so that the person knows what to ask the person in charge for', async () => {
    const out: any = await harness().service.export(cashier);
    expect(out.notIncluded.join(' ')).toMatch(/mot de passe/);
    expect(out.notIncluded.join(' ')).toMatch(/NEQ/);
  });

  it('writes the export to the audit trail', async () => {
    const h = harness();
    await h.service.export(admin);
    expect(h.audits).toEqual([expect.objectContaining({ operatorId: 'op-1', userId: 'u-admin', eventType: 'SETTINGS_CHANGED', entityType: 'PrivacyExport' })]);
  });

  it('refuses a token whose user is not in that operator (404, nothing exported, nothing audited)', async () => {
    const h = harness();
    await expect(h.service.export({ sub: 'u-other', operatorId: 'op-1', role: 'ADMIN' as any })).rejects.toMatchObject({ status: 404 });
    expect(h.audits).toEqual([]);
  });
});

describe('Loi 25: rectification (PUT /api/privacy/me)', () => {
  it('corrects the first and last name of the signed-in person only, trimmed', async () => {
    const h = harness();
    const out: any = await h.service.rectify(cashier, { firstName: '  Béatrice ', lastName: ' Roy-Côté ' });
    expect(out).toMatchObject({ id: 'u-cash', firstName: 'Béatrice', lastName: 'Roy-Côté' });
    expect(h.calls.updates).toHaveLength(1);
    expect(h.calls.updates[0]).toMatchObject({ where: { id: 'u-cash' }, data: { firstName: 'Béatrice', lastName: 'Roy-Côté' } });
    expect(h.users.find((u) => u.id === 'u-admin')).toMatchObject({ firstName: 'Ada' });
    expect(out).not.toHaveProperty('passwordHash');
  });

  it('never changes the nomUtil registered with MEV-WEB, the role or the username', async () => {
    const h = harness();
    await h.service.rectify(cashier, { firstName: 'Béa', mevUserName: 'X', role: 'ADMIN', username: 'root' } as any);
    expect(Object.keys(h.calls.updates[0].data)).toEqual(['firstName']);
    expect(h.users.find((u) => u.id === 'u-cash')).toMatchObject({ mevUserName: 'Bo Roy', role: 'CASHIER', username: 'caisse' });
  });

  it('audits which fields were corrected, never their values', async () => {
    const h = harness();
    await h.service.rectify(cashier, { firstName: 'Béatrice' });
    expect(h.audits).toEqual([expect.objectContaining({ userId: 'u-cash', eventType: 'SETTINGS_CHANGED', entityType: 'PrivacyRectification', description: expect.stringContaining('firstName') })]);
    expect(JSON.stringify(h.audits)).not.toContain('Béatrice');
  });

  it('refuses an empty first name and an empty request (400), and changes nothing', async () => {
    const h = harness();
    await expect(h.service.rectify(cashier, { firstName: '   ' })).rejects.toMatchObject({ status: 400 });
    await expect(h.service.rectify(cashier, {})).rejects.toMatchObject({ status: 400 });
    expect(h.calls.updates).toEqual([]);
    expect(h.audits).toEqual([]);
  });

  it('validates the body: text only, 100 characters at most', () => {
    const errors = (body: unknown) => validateSync(plainToInstance(RectifyMeDto, body), { whitelist: true }).map((e) => e.property);
    expect(errors({ firstName: 'Ada', lastName: 'Tremblay' })).toEqual([]);
    expect(errors({ firstName: 'x'.repeat(101) })).toEqual(['firstName']);
    expect(errors({ lastName: 42 })).toEqual(['lastName']);
  });
});

describe('Loi 25 routes', () => {
  it('require a signed-in user on every route of the controller', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, PrivacyController)).toEqual([JwtAuthGuard]);
  });

  it('the download is named as a JSON file and is never cached', async () => {
    const headers: Record<string, string> = {};
    const controller = new PrivacyController(harness().service);
    const out: any = await controller.export(cashier, { setHeader: (k: string, v: string) => void (headers[k] = v) } as any);
    expect(headers['Content-Disposition']).toBe(`attachment; filename="qcmev-mes-renseignements-${out.generatedAt.slice(0, 10)}.json"`);
    expect(Reflect.getMetadata('__headers__', PrivacyController.prototype.export)).toEqual([{ name: 'Cache-Control', value: 'no-store' }]);
  });
});
