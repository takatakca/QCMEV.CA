/**
 * The people of an operator, against the whole API, a real PostgreSQL and the local simulator: temporary passwords,
 * sessions, roles, access removed and given back, MEV-WEB registration (UTL), tenant isolation, simultaneous admins.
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
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';
import { giveTemporaryPassword } from '../../src/cli/temporary-password';
import { loadConfig } from '../../src/config/app-config';
import { TeamService } from '../../src/operators/team';
import { PrismaService } from '../../src/prisma/prisma.service';

const RUN = process.env.QCMEV_DB_TESTS === '1' && !!process.env.DATABASE_URL;
const suite = RUN ? describe : describe.skip;
jest.setTimeout(120_000);

const hex = (n: number) => crypto.randomBytes(n).toString('hex');

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
suite('Équipe: people, passwords and access (database + local simulator)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let base = '';
  let stateDir = '';
  let admin = '';
  let neighbour = '';
  let adminId = '';
  let operatorId = '';
  let device = '';
  /** Every password used here: none may ever be stored in the clear or returned. */
  const secrets: string[] = [];
  const secret = (prefix: string) => {
    secrets.push(`${prefix}-${hex(10)}`);
    return secrets[secrets.length - 1];
  };
  const answers: string[] = [];

  async function api(method: string, p: string, body?: unknown, token = admin, ip?: string): Promise<{ status: number; body: any }> {
    const r = await fetch(`${base}/api${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(ip ? { 'X-Forwarded-For': ip } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    answers.push(text);
    return { status: r.status, body: text ? JSON.parse(text) : null };
  }
  async function ok(method: string, p: string, body?: unknown, token = admin): Promise<any> {
    const r = await api(method, p, body, token);
    if (r.status >= 300) throw new Error(`${method} ${p} → ${r.status}: ${JSON.stringify(r.body).slice(0, 400)}`);
    return r.body;
  }
  // Sign-in and password change are limited to 10 a minute per address: each call here comes from its own.
  const address = () => `198.51.${crypto.randomInt(0, 256)}.${crypto.randomInt(1, 255)}`;
  const signIn = (username: string, password: string) => api('POST', '/auth/login', { username, password }, '', address());
  const choose = (token: string, currentPassword: string, newPassword: string) => api('PUT', '/auth/password', { currentPassword, newPassword }, token, address());
  const person = async (id: string) => (await ok('GET', '/operators/users')).find((u: any) => u.id === id);
  const simulator = (body: unknown) => ok('POST', '/mev-simulator/_control', body, '');
  const sell = (token: string, deviceId = device) => api('POST', '/transactions', { deviceId, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 1299, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP' }, token);
  const utlSent = () => prisma.mevRequestLog.count({ where: { operatorId, requestType: 'UTL' } });

  /** Someone added by the admin, who has already chosen their own password. */
  async function hire(role: 'ADMIN' | 'MANAGER' | 'CASHIER') {
    const username = `${role.toLowerCase()}-${hex(3)}`;
    const temporary = secret('Tmp');
    const password = secret('Own');
    const created = await ok('POST', '/operators/users', { username, password: temporary, firstName: `Prénom-${hex(2)}`, lastName: 'Essai', role });
    const first = await signIn(username, temporary);
    const chosen = await choose(first.body.accessToken, temporary, password);
    expect([first.status, chosen.status]).toEqual([200, 200]);
    return { id: created.id as string, username, temporary, password, token: chosen.body.accessToken as string };
  }

  async function certify(): Promise<string> {
    const id = (await ok('POST', '/devices', { serialNumber: `TEAM-${hex(3)}`, fileNumber: 'ER0000', authorizationCode: 'XXXX-XXXX' })).id;
    await ok('POST', `/devices/${id}/certificate`, {});
    return id;
  }

  beforeAll(async () => {
    const port = await freePort();
    stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qcmev-team-'));
    const cfg = loadConfig({
      ...process.env,
      PORT: String(port),
      MEV_ENVIRONMENT: 'SIMULATOR',
      SIMULATOR_URL: '',
      MEV_QR_BASE_URL: '',
      MEV_SIMULATOR_STATE_DIR: stateDir,
      MEV_OFFLINE_FLUSH_SECONDS: '0',
      QCMEV_FOODHUB_ENABLED: 'false',
      QCMEV_PUBLIC_REGISTRATION: 'true',
      QCMEV_RATE_LIMIT_PER_SECOND: '1000',
      QCMEV_RATE_LIMIT_PER_MINUTE: '100000',
      JWT_SECRET: hex(32),
      PRIVATE_KEY_ENCRYPTION_KEY: hex(32),
      LOG_LEVEL: 'warn',
    });
    app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(cfg), { rawBody: true, logger: ['error'] });
    configureApp(app, cfg);
    await app.listen(port, '127.0.0.1');
    prisma = app.get(PrismaService);
    base = `http://127.0.0.1:${port}`;

    const open = async () => {
      const username = `patron-${hex(3)}`;
      const password = secret('Adm');
      const neq = String(1_000_000_000 + crypto.randomInt(0, 999_999_999));
      await ok('POST', '/operators/register', { name: `Restaurant ${username} (données fictives)`, neq, noTPS: '000000000RT0001', noTVQ: '0000000000TQ0001', adminUsername: username, adminPassword: password, adminFirstName: 'Patron', adminLastName: username }, '');
      return (await signIn(username, password)).body;
    };
    const mine = await open();
    admin = mine.accessToken;
    adminId = mine.user.id;
    operatorId = mine.user.operatorId;
    expect(mine.user).toMatchObject({ role: 'ADMIN', mustChangePassword: false }); // they chose it themselves at sign-up
    neighbour = (await open()).accessToken;
  });

  afterAll(async () => {
    await app?.close();
    if (stateDir) fs.rmSync(stateDir, { recursive: true, force: true });
  });

  it('a new person signs in with the temporary password, and must choose their own before anything else', async () => {
    const username = `caisse-${hex(3)}`;
    const temporary = secret('Tmp');
    const own = secret('Own');
    const created = await ok('POST', '/operators/users', { username, password: temporary, firstName: 'Jean', lastName: 'Tremblay' });
    expect(created).toMatchObject({ username, role: 'CASHIER', mevUserName: 'Jean Tremblay', registration: { status: 'not_registered' } });
    expect(await person(created.id)).toMatchObject({ isActive: true, mustChangePassword: true, mevRegisteredAt: null, mevRemovalDue: false, lastLoginAt: null });

    const first = (await signIn(username, temporary)).body;
    expect(first.user).toMatchObject({ username, firstName: 'Jean', role: 'CASHIER', mustChangePassword: true });
    for (const [m, p] of [['GET', '/transactions'], ['GET', '/devices'], ['GET', '/operators/me'], ['POST', '/transactions']] as const) {
      expect([p, (await api(m, p, m === 'POST' ? {} : undefined, first.accessToken))]).toEqual([p, { status: 403, body: expect.objectContaining({ error: 'password_change_required' }) }]);
    }
    expect((await ok('GET', '/auth/me', undefined, first.accessToken))).toMatchObject({ id: created.id, mustChangePassword: true });

    expect(await choose(first.accessToken, 'pas-le-bon-mot-de-passe', own)).toMatchObject({ status: 403, body: { error: 'wrong_password' } });
    expect(await choose(first.accessToken, temporary, temporary)).toMatchObject({ status: 400, body: { error: 'same_password' } });
    expect((await choose(first.accessToken, temporary, 'trop-court')).status).toBe(400);
    const chosen = await choose(first.accessToken, temporary, own);
    expect(chosen).toMatchObject({ status: 200, body: { user: { mustChangePassword: false } } });
    expect((await api('GET', '/transactions', undefined, chosen.body.accessToken)).status).toBe(200);
    expect((await api('GET', '/auth/me', undefined, first.accessToken)).status).toBe(401); // the session of the temporary password is over
    expect((await signIn(username, temporary)).status).toBe(401);
    expect((await signIn(username, own)).body.user.mustChangePassword).toBe(false);
    expect((await person(created.id)).mustChangePassword).toBe(false);
  });

  it('a lost password: the admin gives a temporary one, every open session of that person ends', async () => {
    const p = await hire('CASHIER');
    const elsewhere = (await signIn(p.username, p.password)).body.accessToken;
    const temporary = secret('Tmp');
    expect(await ok('PUT', `/operators/users/${p.id}/password`, { password: temporary })).toMatchObject({ id: p.id, mustChangePassword: true });
    for (const t of [p.token, elsewhere]) expect((await api('GET', '/transactions', undefined, t)).status).toBe(401);
    expect((await signIn(p.username, p.password)).status).toBe(401);
    expect((await signIn(p.username, temporary)).body.user.mustChangePassword).toBe(true);
    expect((await api('PUT', `/operators/users/${p.id}/password`, { password: 'trop-court' })).status).toBe(400);
  });

  it('the only admin has lost theirs: the command run on the server', async () => {
    const p = await hire('MANAGER');
    const temporary = await giveTemporaryPassword(prisma, p.username);
    secrets.push(temporary);
    expect(temporary).toMatch(/^([a-z2-9]{4}-){3}[a-z2-9]{4}$/);
    expect((await api('GET', '/auth/me', undefined, p.token)).status).toBe(401);
    expect((await signIn(p.username, temporary)).body.user.mustChangePassword).toBe(true);
    await expect(giveTemporaryPassword(prisma, `inconnu-${hex(3)}`)).rejects.toThrow('no user');
  });

  it('roles: an admin acts, a manager reads, a cashier does neither; a new role counts at once', async () => {
    const cashier = await hire('CASHIER');
    const manager = await hire('MANAGER');
    const acts: Array<[string, string, unknown]> = [
      ['PUT', `/operators/users/${cashier.id}/role`, { role: 'ADMIN' }],
      ['PUT', `/operators/users/${cashier.id}/password`, { password: secret('Tmp') }],
      ['POST', `/operators/users/${cashier.id}/remove-access`, undefined],
      ['POST', `/operators/users/${cashier.id}/give-access`, undefined],
      ['POST', `/operators/users/${cashier.id}/register`, { modif: 'SUP' }],
      ['POST', '/operators/users', { username: `x-${hex(3)}`, password: secret('Tmp'), firstName: 'X' }],
    ];
    for (const [m, p, body] of acts) for (const t of [manager.token, cashier.token]) expect([p, (await api(m, p, body, t)).status]).toEqual([p, 403]);
    expect((await api('GET', '/operators/users', undefined, manager.token)).status).toBe(200);
    expect((await api('GET', '/operators/users', undefined, cashier.token)).status).toBe(403);

    expect(await ok('PUT', `/operators/users/${cashier.id}/role`, { role: 'MANAGER' })).toMatchObject({ id: cashier.id, role: 'MANAGER' });
    expect((await api('GET', '/operators/users', undefined, cashier.token)).status).toBe(200); // same session
    expect((await ok('GET', '/auth/me', undefined, cashier.token)).role).toBe('MANAGER');
    expect((await api('PUT', `/operators/users/${cashier.id}/role`, { role: 'SYSTEM' })).status).toBe(400);
  });

  it('nobody touches their own access, a system account, or another business', async () => {
    const own: Array<[string, string, unknown]> = [['PUT', 'role', { role: 'CASHIER' }], ['PUT', 'password', { password: secret('Tmp') }], ['POST', 'remove-access', undefined], ['POST', 'register', { modif: 'SUP' }]];
    for (const [m, action, body] of own) expect([action, await api(m, `/operators/users/${adminId}/${action}`, body)]).toEqual([action, { status: 409, body: expect.objectContaining({ error: 'own_account' }) }]);

    const system = await prisma.sEVUser.create({ data: { operatorId, username: `foodhub-auto.${hex(4)}`, passwordHash: null, firstName: 'Food Hub', lastName: 'auto', role: 'SYSTEM', mevUserName: `AUTO-${hex(2)}` } });
    for (const [m, action, body] of own) expect([action, await api(m, `/operators/users/${system.id}/${action}`, body)]).toEqual([action, { status: 409, body: expect.objectContaining({ error: 'system_account' }) }]);
    await expect(giveTemporaryPassword(prisma, system.username)).rejects.toThrow('system account');

    const p = await hire('CASHIER');
    for (const [m, action, body] of [...own, ['POST', 'give-access', undefined] as [string, string, unknown]]) {
      expect([action, (await api(m, `/operators/users/${p.id}/${action}`, body, neighbour)).status]).toEqual([action, 404]);
    }
    expect((await ok('GET', '/operators/users', undefined, neighbour)).some((u: any) => u.id === p.id)).toBe(false);
    expect((await api('PUT', '/operators/users/nope/role', { role: 'ADMIN' })).status).toBe(400);
    expect((await api('GET', '/transactions', undefined, p.token)).status).toBe(200); // untouched
  });

  it('two admins who remove each other at the same moment: one of them stays', async () => {
    for (let round = 0; round < 6; round++) {
      const a = await hire('ADMIN');
      const b = await hire('ADMIN');
      const both = await Promise.all([
        api('POST', `/operators/users/${b.id}/remove-access`, undefined, a.token),
        round % 2 ? api('PUT', `/operators/users/${a.id}/role`, { role: 'CASHIER' }, b.token) : api('POST', `/operators/users/${a.id}/remove-access`, undefined, b.token),
      ]);
      const statuses = both.map((r) => r.status);
      expect(statuses.filter((s) => s === 200)).toHaveLength(1);
      expect([401, 403]).toContain(statuses.find((s) => s !== 200));
      const left = await prisma.sEVUser.count({ where: { id: { in: [a.id, b.id] }, role: 'ADMIN', isActive: true } });
      expect(left).toBe(1);
    }
  });

  it('access removed before any certificate: closed here, nothing to tell MEV-WEB', async () => {
    const p = await hire('CASHIER');
    expect(await ok('POST', `/operators/users/${p.id}/remove-access`)).toMatchObject({ isActive: false, mevRemovalDue: false, mevWeb: { status: 'none' } });
    expect((await api('GET', '/auth/me', undefined, p.token)).status).toBe(401);
    expect((await signIn(p.username, p.password)).status).toBe(401);
    expect(await api('PUT', `/operators/users/${p.id}/password`, { password: secret('Tmp') })).toMatchObject({ status: 409, body: { error: 'no_access' } });
    await expect(giveTemporaryPassword(prisma, p.username)).rejects.toThrow('removed');
    expect(await ok('POST', `/operators/users/${p.id}/give-access`)).toMatchObject({ isActive: true, mevRegisteredAt: null });
    expect((await signIn(p.username, p.password)).status).toBe(200);
  });

  it('with a certified device: removed from MEV-WEB (UTL SUP), registered again when the access is given back', async () => {
    device = await certify();
    const p = await hire('CASHIER');
    expect((await person(p.id)).mevRegisteredAt).not.toBeNull();
    expect((await sell(p.token)).body).toMatchObject({ mevStatus: 'ACCEPTED' });

    const before = await utlSent();
    expect(await ok('POST', `/operators/users/${p.id}/remove-access`)).toMatchObject({ isActive: false, mevRegisteredAt: null, mevRemovalDue: false, mevWeb: { status: 'removed' } });
    expect(await utlSent()).toBe(before + 1);
    expect((await api('POST', `/operators/users/${p.id}/register`, { modif: 'VAL' })).status).toBe(422); // MEV-WEB no longer knows the name
    expect((await ok('POST', `/operators/users/${p.id}/remove-access`)).mevWeb).toEqual({ status: 'none' }); // twice: nothing more is sent
    expect((await sell(p.token)).status).toBe(401);

    const back = await ok('POST', `/operators/users/${p.id}/give-access`);
    expect(back).toMatchObject({ isActive: true, mevRemovalDue: false });
    expect(back.mevRegisteredAt).not.toBeNull();
    const again = (await signIn(p.username, p.password)).body.accessToken;
    expect((await sell(again)).body).toMatchObject({ mevStatus: 'ACCEPTED' });
  });

  it('a sale still waiting to be sent: the access closes now, MEV-WEB is told after the sale, and accepts it', async () => {
    const p = await hire('CASHIER');
    await simulator({ mevDown: true });
    let queued: any;
    try {
      queued = (await sell(p.token)).body;
      expect(queued.mevStatus).toBe('OFFLINE_PENDING');
    } finally {
      await simulator({ mevDown: false });
    }
    const before = await utlSent();
    expect(await ok('POST', `/operators/users/${p.id}/remove-access`)).toMatchObject({ isActive: false, mevRemovalDue: true, mevWeb: { status: 'waiting', reason: 'sales_waiting' } });
    expect((await api('GET', '/auth/me', undefined, p.token)).status).toBe(401);
    expect(await ok('POST', '/operators/users/sync-mev', {})).toEqual({ registered: [], failed: [] }); // still waiting
    expect(await utlSent()).toBe(before);

    expect(await ok('POST', `/devices/${device}/flush-queue`, {})).toMatchObject({ accepted: 1, pendingCount: 0 });
    expect((await ok('GET', `/transactions/${queued.id}`)).mevStatus).toBe('ACCEPTED');
    expect(await ok('POST', '/operators/users/sync-mev', {})).toEqual({ registered: [], failed: [], removed: [p.username] });
    expect(await person(p.id)).toMatchObject({ isActive: false, mevRegisteredAt: null, mevRemovalDue: false });
    expect(await ok('POST', '/operators/users/sync-mev', {})).toEqual({ registered: [], failed: [] });
  });

  it('MEV-WEB unreachable: the access closes all the same, and the nightly job finishes', async () => {
    const p = await hire('CASHIER');
    await simulator({ mevDown: true });
    try {
      expect(await ok('POST', `/operators/users/${p.id}/remove-access`)).toMatchObject({ isActive: false, mevRemovalDue: true, mevWeb: { status: 'waiting', reason: 'unreachable' } });
      expect((await api('GET', '/auth/me', undefined, p.token)).status).toBe(401);
      expect(await app.get(TeamService).finishRemovals()).not.toContain(p.username);
    } finally {
      await simulator({ mevDown: false });
    }
    expect(await app.get(TeamService).finishRemovals()).toContain(p.username);
    expect(await person(p.id)).toMatchObject({ isActive: false, mevRemovalDue: false });
  });

  it('removed by mistake during an outage, and given back: registered again once MEV-WEB answers', async () => {
    const p = await hire('CASHIER');
    await simulator({ mevDown: true });
    try {
      expect(await ok('POST', `/operators/users/${p.id}/remove-access`)).toMatchObject({ mevRegisteredAt: null, mevRemovalDue: true });
      expect(await ok('POST', `/operators/users/${p.id}/give-access`)).toMatchObject({ isActive: true, mevRegisteredAt: null, mevRemovalDue: false });
      const t = (await signIn(p.username, p.password)).body.accessToken;
      expect(await sell(t)).toMatchObject({ status: 423, body: { error: 'location_not_ready', field: 'usersReady' } });
    } finally {
      await simulator({ mevDown: false });
    }
    expect(await ok('POST', '/operators/users/sync-mev', {})).toEqual({ registered: [p.username], failed: [] });
    const t = (await signIn(p.username, p.password)).body.accessToken;
    expect((await sell(t)).body).toMatchObject({ mevStatus: 'ACCEPTED' });
  });

  it('one device of two with an expired certificate: removed from the other now, from this one after its renewal', async () => {
    const second = await certify();
    const p = await hire('CASHIER');
    const cert = await prisma.certificate.findFirstOrThrow({ where: { deviceId: second, type: 'SEV', isActive: true } });
    await prisma.certificate.update({ where: { id: cert.id }, data: { validUntil: new Date(Date.now() - 60_000) } });
    try {
      expect(await ok('POST', `/operators/users/${p.id}/remove-access`)).toMatchObject({ mevRegisteredAt: null, mevRemovalDue: true, mevWeb: { status: 'waiting', reason: 'certificate_expired' } });
      // Given back in between: registered again on the device that had removed them, so they can sell there at once.
      expect((await ok('POST', `/operators/users/${p.id}/give-access`)).mevRegisteredAt).not.toBeNull();
      const again = (await signIn(p.username, p.password)).body.accessToken;
      expect((await sell(again)).body).toMatchObject({ mevStatus: 'ACCEPTED' });
      expect((await ok('POST', `/operators/users/${p.id}/remove-access`)).mevRemovalDue).toBe(true);
    } finally {
      await prisma.certificate.update({ where: { id: cert.id }, data: { validUntil: cert.validUntil } });
    }
    expect((await ok('POST', '/operators/users/sync-mev', {})).removed).toEqual([p.username]);
    expect((await person(p.id)).mevRemovalDue).toBe(false);
  });

  it('two people with the same name: the second goes by their username at MEV-WEB, and can sell after the first has left', async () => {
    const add = (username: string, extra: Record<string, unknown> = {}) => api('POST', '/operators/users', { username, password: secret('Tmp'), firstName: 'Marie', lastName: 'Gagnon', ...extra });
    const [one, two] = [`marie-${hex(3)}`, `marie-${hex(3)}`];
    const first = (await add(one)).body;
    const second = (await add(two)).body;
    expect([first.mevUserName, second.mevUserName]).toEqual(['Marie Gagnon', two]);
    expect(await add(`marie-${hex(3)}`, { mevUserName: 'MARIE GAGNON' })).toMatchObject({ status: 409, body: { error: 'name_taken' } });
    expect((await ok('POST', `/operators/users/${first.id}/remove-access`)).mevWeb).toEqual({ status: 'removed' });
    expect((await api('POST', `/operators/users/${second.id}/register`, { modif: 'VAL' })).status).toBe(200);
  });

  it('the sign-in does not say which usernames exist: same answer, in about the same time', async () => {
    const p = await hire('CASHIER');
    const time = async (username: string) => {
      const spent: number[] = [];
      let last: any;
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        last = await signIn(username, `pas-le-bon-${hex(4)}`);
        spent.push(performance.now() - t0);
      }
      return { answer: [last.status, last.body.message], ms: spent.sort((a, b) => a - b)[1] };
    };
    const known = await time(p.username);
    const unknown = await time(`inconnu-${hex(4)}`);
    await ok('POST', `/operators/users/${p.id}/remove-access`);
    const removed = await time(p.username);
    expect([unknown.answer, removed.answer]).toEqual([known.answer, known.answer]);
    for (const other of [unknown, removed]) expect(other.ms).toBeGreaterThan(known.ms / 3); // one bcrypt comparison either way
  });

  it('ten tries a minute on the current password for each person: the next ones are refused (429), and a colleague at the same address goes on', async () => {
    const [p, colleague] = [await hire('CASHIER'), await hire('CASHIER')];
    const from = address();
    const guess = async (token: string) => (await api('PUT', '/auth/password', { currentPassword: `essai-${hex(4)}-au-hasard`, newPassword: secret('New') }, token, from)).status;
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push(await guess(p.token));
    expect(codes).toEqual([...Array(9).fill(403), 429, 429]); // the first of the ten: choosing their own, when they were hired
    expect(await guess(colleague.token)).toBe(403);
  });

  it('who did what is in the audit trail; no password or hash is, nor in any answer or MEV-WEB log', async () => {
    const p = await hire('CASHIER');
    await ok('PUT', `/operators/users/${p.id}/role`, { role: 'MANAGER' });
    await ok('PUT', `/operators/users/${p.id}/password`, { password: secret('Tmp') });
    await ok('POST', `/operators/users/${p.id}/remove-access`);
    await ok('POST', `/operators/users/${p.id}/give-access`);
    const trail = await prisma.auditLog.findMany({ where: { operatorId, entityId: p.id }, orderBy: { createdAt: 'asc' } });
    expect(trail.map((a) => [a.userId === adminId ? 'admin' : 'self', a.description])).toEqual([
      ['admin', 'account created (CASHIER)'],
      ['self', 'password changed by its user; older sessions ended'],
      ['admin', 'role changed: CASHIER → MANAGER'],
      ['admin', 'temporary password given; sessions ended'],
      ['admin', 'access removed; sessions ended'],
      ['admin', 'access given back'],
    ]);
    const stored = JSON.stringify([await prisma.auditLog.findMany({ where: { operatorId } }), await prisma.mevRequestLog.findMany({ where: { operatorId } }), await prisma.sEVUser.findMany({ where: { operatorId } })]);
    const returned = answers.join('\n');
    expect(secrets.length).toBeGreaterThan(20);
    for (const s of secrets) expect([stored.includes(s), returned.includes(s)]).toEqual([false, false]);
    expect(returned).not.toMatch(/passwordHash|\$2[aby]\$/);
  });
});
