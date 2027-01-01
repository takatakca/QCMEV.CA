/**
 * Closing accounts, on PostgreSQL and through the HTTP API: a staff account, the business account, the activity trail, the
 * deactivation of a certificate, retention. Each « was: » names a defect reproduced before the fix.
 * Passwords, sessions, roles and access: team.spec.ts.
 */
import { RetentionPolicy, applyRetention, erasedUsername, monthsBefore, planRetention } from '../../src/retention/retention';
import { Business, Harness, RUN_DB, hex } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(120_000);

suite('closing accounts (database + local simulator)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start();
  });
  afterAll(async () => {
    await h?.stop();
  });
  const user = (id: string) => h.prisma.sEVUser.findUniqueOrThrow({ where: { id } });
  const removeAccess = (b: Business, id: string) => h.ok('POST', `/operators/users/${id}/remove-access`, {}, b.admin.token);
  const giveAccess = (b: Business, id: string) => h.ok('POST', `/operators/users/${id}/give-access`, {}, b.admin.token);
  const closeStaff = (b: Business, id: string, token = b.admin.token) => h.api('POST', `/operators/users/${id}/close`, {}, token);

  describe('closing a staff account', () => {
    it('removes the access, starts the retention period, deletes nothing; giving the access back reopens it', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      const c = await h.staff(b);
      const sale = await h.sell(c.token, device);
      const closed = await closeStaff(b, c.id);
      expect(closed).toMatchObject({ status: 200, body: { id: c.id, isActive: false, closedAt: expect.any(String), erasedAt: null, firstName: 'Jean', mevWeb: { status: 'removed' } } });
      expect((await h.api('GET', '/operators/me', undefined, c.token)).status).toBe(401); // the open session ends at once
      expect((await h.login(c.username, c.password)).status).toBe(401);
      expect(await closeStaff(b, c.id)).toMatchObject({ status: 409, body: { error: 'already_closed' } });
      expect((await h.ok('GET', `/transactions/${sale.body.id}`, undefined, b.admin.token)).mevStatus).toBe('ACCEPTED');

      expect(await giveAccess(b, c.id)).toMatchObject({ isActive: true, closedAt: null, mevRegisteredAt: expect.any(String) });
      const again = await h.login(c.username, c.password);
      expect((await h.sell(again.body.accessToken, device)).status).toBe(201);
    });

    it('works for someone whose access is already removed, and while MEV-WEB is unreachable', async () => {
      const b = await h.business();
      await h.certifiedDevice(b);
      const [left, leaving] = [await h.staff(b), await h.staff(b)];
      await removeAccess(b, left.id);
      expect((await closeStaff(b, left.id)).body).toMatchObject({ isActive: false, closedAt: expect.any(String) });
      await h.mevDown(true);
      try {
        expect((await closeStaff(b, leaving.id)).body).toMatchObject({ isActive: false, closedAt: expect.any(String), mevRemovalDue: true, mevWeb: { status: 'waiting' } });
        expect((await h.login(leaving.username, leaving.password)).status).toBe(401);
      } finally {
        await h.mevDown(false);
      }
      expect(await h.ok('POST', '/operators/users/sync-mev', {}, b.admin.token)).toMatchObject({ removed: [leaving.username] });
    });

    it('admins only, in their own business, never their own account nor a system account; an admin always remains', async () => {
      const [b, other] = [await h.business(), await h.business()];
      const manager = await h.staff(b, 'MANAGER');
      const c = await h.staff(b);
      const auto = await h.prisma.sEVUser.create({ data: { operatorId: b.operatorId, username: `foodhub-auto.${hex(4)}`, firstName: 'Food Hub', lastName: 'auto', role: 'SYSTEM', mevUserName: 'FOODHUB-AUTO' } });
      expect((await closeStaff(b, c.id, manager.token)).status).toBe(403);
      expect((await closeStaff(b, c.id, c.token)).status).toBe(403);
      expect((await closeStaff(b, c.id, other.admin.token)).status).toBe(404);
      expect((await closeStaff(b, c.id, '')).status).toBe(401);
      expect((await closeStaff(b, 'pas-un-id')).status).toBe(400);
      expect((await closeStaff(b, b.admin.id)).status).toBe(409);
      expect((await closeStaff(b, auto.id)).status).toBe(409);
      expect(await user(c.id)).toMatchObject({ isActive: true, closedAt: null });
      for (let i = 0; i < 5; i++) {
        const two = await h.business();
        const second = await h.staff(two, 'ADMIN');
        const answers = await Promise.all([closeStaff(two, second.id), closeStaff(two, two.admin.id, second.token)]);
        expect(answers.filter((a) => a.status === 200)).toHaveLength(1);
        expect(await h.prisma.sEVUser.count({ where: { operatorId: two.operatorId, role: 'ADMIN', isActive: true, closedAt: null } })).toBe(1);
      }
    });

    it('access given back at the same moment: never an account that is both active and closed', async () => {
      const b = await h.business();
      const second = await h.staff(b, 'ADMIN');
      const c = await h.staff(b);
      for (let i = 0; i < 6; i++) {
        const [closed, given] = await Promise.all([closeStaff(b, c.id), h.api('POST', `/operators/users/${c.id}/give-access`, {}, second.token)]);
        expect([200, 409]).toContain(closed.status);
        expect(given.status).toBe(200);
        const now = await user(c.id);
        expect(now.isActive && !!now.closedAt).toBe(false);
        if (!now.isActive) await giveAccess(b, c.id);
      }
    });
  });

  describe('activity trail', () => {
    it('can be read by the managers, names people from their account, page by page (was: written, readable nowhere)', async () => {
      const [b, other] = [await h.business(), await h.business()];
      const c = await h.staff(b);
      const manager = await h.staff(b, 'MANAGER');
      await h.login(c.username, 'mauvais-mot-de-passe');
      await removeAccess(b, c.id);
      await giveAccess(b, c.id);
      await closeStaff(b, c.id);
      const trail = await h.ok('GET', `/operators/audit?userId=${c.id}`, undefined, manager.token);
      expect(trail.next).toBeNull();
      expect(trail.entries[0]).toMatchObject({ eventType: 'SETTINGS_CHANGED', severity: 'WARNING', by: { id: b.admin.id, name: 'Ada Essai' }, about: { id: c.id, name: c.fullName, state: 'closed' } });
      expect(trail.entries.map((e: any) => [e.eventType, e.action, e.by.id === b.admin.id ? 'admin' : 'self'])).toEqual([
        ['SETTINGS_CHANGED', 'closed', 'admin'], ['SETTINGS_CHANGED', 'accessRemoved', 'admin'], ['SETTINGS_CHANGED', 'accessGivenBack', 'admin'], ['SETTINGS_CHANGED', 'accessRemoved', 'admin'],
        ['AUTH_LOGIN_FAILED', null, 'self'], ['SETTINGS_CHANGED', 'passwordChanged', 'self'], ['AUTH_LOGIN', null, 'self'], ['USER_REGISTERED', 'created', 'admin'],
      ]);
      expect(trail.entries[0]).not.toHaveProperty('metadata');

      // What MEV-WEB was told about someone is about them, and nobody did it by hand.
      const certified = await h.business();
      await h.certifiedDevice(certified);
      const d = await h.staff(certified);
      await closeStaff(certified, d.id);
      const mev = (await h.ok('GET', `/operators/audit?userId=${d.id}&type=USER_REGISTERED`, undefined, certified.admin.token)).entries;
      expect(mev.map((e: any) => [e.action, e.by?.id ?? null, e.about?.id])).toEqual([['mevRemoved', null, d.id], ['mevRegistered', null, d.id], ['created', certified.admin.id, d.id]]);

      const all = await h.ok('GET', '/operators/audit?take=200', undefined, b.admin.token);
      const paged: any[] = [];
      let before = '';
      do {
        const page = await h.ok('GET', `/operators/audit?take=2${before && `&before=${before}`}`, undefined, b.admin.token);
        paged.push(...page.entries);
        before = page.next ?? '';
      } while (before);
      expect(paged.map((e) => e.id)).toEqual(all.entries.map((e: any) => e.id));
      const failed = await h.ok('GET', '/operators/audit?type=AUTH_LOGIN_FAILED', undefined, b.admin.token);
      expect(failed.entries.map((e: any) => e.by.id)).toEqual([c.id]);

      expect((await h.ok('GET', '/operators/audit?take=200', undefined, other.admin.token)).entries.map((e: any) => e.id).filter((id: string) => all.entries.some((e: any) => e.id === id))).toEqual([]);
      expect((await h.ok('GET', `/operators/audit?userId=${c.id}`, undefined, other.admin.token)).entries).toEqual([]);
      expect((await h.api('GET', `/operators/audit?before=${all.entries[0].id}`, undefined, other.admin.token)).status).toBe(400);
      for (const bad of ['take=0', 'take=500', 'take=abc', 'type=NOPE', 'userId=1', 'before=1']) expect((await h.api('GET', `/operators/audit?${bad}`, undefined, b.admin.token)).status).toBe(400);
      const cashier = await h.staff(b);
      expect((await h.api('GET', '/operators/audit', undefined, cashier.token)).status).toBe(403);
      expect((await h.api('GET', '/operators/audit')).status).toBe(401);
    });

    it('never stores a name or a username (was: « SEV user csh-3a2fd1 created », « UTL AJO for Jean … »)', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      const c = await h.staff(b);
      await h.sell(c.token, device);
      await h.whileExpired(device, () => removeAccess(b, c.id));
      await h.ok('POST', '/operators/users/sync-mev', {}, b.admin.token);
      await giveAccess(b, c.id);
      await h.ok('PUT', `/operators/users/${c.id}/role`, { role: 'MANAGER' }, b.admin.token);
      await h.ok('PUT', `/operators/users/${c.id}/password`, { password: `Temp-${hex(8)}` }, b.admin.token);
      await closeStaff(b, c.id);
      const rows = await h.prisma.auditLog.findMany({ where: { operatorId: b.operatorId } });
      expect(rows.length).toBeGreaterThan(12);
      const text = JSON.stringify(rows);
      for (const name of [c.username, c.fullName, 'Jean', b.admin.username, 'Ada Essai']) expect(text).not.toContain(name);
    });
  });

  describe('deactivating a certificate', () => {
    it('is refused while signed sales still wait for MEV-WEB; forced, the sales stay stored and waiting', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      await h.mevDown(true);
      let sale: any;
      try {
        sale = (await h.sell(b.admin.token, device)).body;
      } finally {
        await h.mevDown(false);
      }
      expect(sale.mevStatus).toBe('OFFLINE_PENDING');
      const cert = (await h.ok('GET', '/certificates/active', undefined, b.admin.token))[0];
      const refused = await h.api('POST', `/certificates/${cert.id}/revoke`, {}, b.admin.token);
      expect(refused).toMatchObject({ status: 409, body: { error: 'waiting_transactions', waitingTransactions: 1 } });
      expect((await h.ok('GET', '/certificates/active', undefined, b.admin.token))).toHaveLength(1);
      expect((await h.api('POST', `/certificates/${cert.id}/revoke`, { force: 'yes' }, b.admin.token)).status).toBe(400);
      expect(await h.ok('POST', `/certificates/${cert.id}/revoke`, { force: true }, b.admin.token)).toMatchObject({ status: 'revoked' });
      expect((await h.ok('GET', `/transactions/${sale.id}`, undefined, b.admin.token)).mevStatus).toBe('OFFLINE_PENDING');
      expect((await h.ok('GET', '/operators/me/closure', undefined, b.admin.token)).blockers).toEqual({ waitingTransactions: 1, activeCertificates: [] });
      expect(await h.api('POST', '/operators/me/close', { password: b.admin.password, confirm: b.name }, b.admin.token)).toMatchObject({ status: 409, body: { error: 'closure_blocked' } });
    });

    it('goes through once the queue is empty', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      await h.sell(b.admin.token, device);
      const cert = (await h.ok('GET', '/certificates/active', undefined, b.admin.token))[0];
      expect(await h.ok('POST', `/certificates/${cert.id}/revoke`, {}, b.admin.token)).toMatchObject({ status: 'revoked' });
    });
  });

  describe('closing the business account', () => {
    const close = (b: Business, over: Record<string, string> = {}, token = b.admin.token) => h.api('POST', '/operators/me/close', { password: b.admin.password, confirm: b.name, ...over }, token);

    it('is refused while something is open at Revenu Québec, then makes the account read only, deletes nothing, and can be undone', async () => {
      const b = await h.business(`Chez Ève ${hex(2)}`, { phone: '514-555-0100', email: 'eve@example.test' });
      const device = await h.certifiedDevice(b);
      const c = await h.staff(b);
      await h.mevDown(true);
      let sale: any;
      try {
        sale = (await h.sell(c.token, device)).body;
      } finally {
        await h.mevDown(false);
      }
      const status = await h.ok('GET', '/operators/me/closure', undefined, b.admin.token);
      expect(status).toMatchObject({ closed: false, canClose: false, blockers: { waitingTransactions: 1, activeCertificates: [{ deviceId: device, device: 'Caisse' }] }, activeStaff: 2, kept: { transactions: 1 } });
      expect(await close(b)).toMatchObject({ status: 409, body: { error: 'closure_blocked', blockers: { waitingTransactions: 1 } } });

      await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token);
      expect(await close(b)).toMatchObject({ status: 409, body: { error: 'closure_blocked', blockers: { waitingTransactions: 0, activeCertificates: [expect.anything()] } } });
      await h.ok('POST', `/certificates/${status.blockers.activeCertificates[0].certificateId}/revoke`, {}, b.admin.token);

      expect(await close(b, { password: 'pas-le-bon-mot' })).toMatchObject({ status: 403, body: { error: 'wrong_password' } });
      expect(await close(b, { confirm: 'Autre resto' })).toMatchObject({ status: 409, body: { error: 'confirm_mismatch' } });
      expect((await h.api('POST', '/operators/me/close', { password: b.admin.password }, b.admin.token)).status).toBe(400);
      expect((await h.ok('GET', '/operators/me/closure', undefined, b.admin.token)).closed).toBe(false);

      const before = { tx: await h.prisma.transaction.count({ where: { operatorId: b.operatorId } }), users: await h.prisma.sEVUser.count({ where: { operatorId: b.operatorId } }) };
      expect(await close(b, { confirm: ` ${b.name.toUpperCase()} ` })).toMatchObject({ status: 200, body: { closed: true, closedAt: expect.any(String) } });
      expect(before).toEqual({ tx: await h.prisma.transaction.count({ where: { operatorId: b.operatorId } }), users: await h.prisma.sEVUser.count({ where: { operatorId: b.operatorId } }) });
      expect((await close(b)).body).toMatchObject({ error: 'operator_closed' });

      // The admin reads, and cannot write.
      for (const p of ['/operators/me', '/operators/users', '/operators/audit', '/transactions', `/transactions/${sale.id}/receipt`, '/reports', '/certificates', '/operators/me/closure']) {
        expect([p, (await h.api('GET', p, undefined, b.admin.token)).status]).toEqual([p, 200]);
      }
      const writes: Array<[string, string, unknown]> = [
        ['PUT', '/operators/me', { phone: '1' }], ['POST', '/operators/users', { username: `z-${hex(4)}`, password: 'x'.repeat(14), firstName: 'Z' }], ['POST', '/devices', { serialNumber: `Z-${hex(4)}` }],
        ['POST', `/devices/${device}/certificate`, {}], ['POST', '/transactions', { deviceId: device, items: [], paymentMode: 'ARG' }], ['POST', `/operators/users/${c.id}/remove-access`, {}], ['POST', `/operators/users/${c.id}/close`, {}], ['POST', '/certificates/renew', {}],
      ];
      for (const [m, p, body] of writes) expect(await h.api(m, p, body, b.admin.token)).toMatchObject({ status: 403, body: { error: 'operator_closed' } });

      // The others are out: the open session at once, and the sign-in says why (the password is right).
      expect((await h.api('GET', '/operators/me', undefined, c.token)).status).toBe(401);
      expect(await h.login(c.username, c.password)).toMatchObject({ status: 403, body: { error: 'operator_closed' } });
      expect((await h.login(c.username, 'mauvais-mot-de-passe')).status).toBe(401);

      // The right to correct one's own information goes on (Loi 25).
      expect(await h.ok('PUT', '/privacy/me', { firstName: 'Adèle' }, b.admin.token)).toMatchObject({ firstName: 'Adèle' });
      expect((await h.ok('GET', '/auth/me', undefined, b.admin.token)).operatorClosed).toBe(true);

      // The admin can still sign in and change their password, and reopen.
      const s = await h.login(b.admin.username, b.admin.password);
      expect(s).toMatchObject({ status: 200, body: { user: { operatorClosed: true } } });
      const changed = await h.ok('PUT', '/auth/password', { currentPassword: b.admin.password, newPassword: `Neuf-${hex(8)}` }, s.body.accessToken);
      expect(changed.user.operatorClosed).toBe(true);
      expect(await h.api('POST', '/operators/me/reopen', { password: 'pas-le-bon-mot' }, changed.accessToken)).toMatchObject({ status: 403, body: { error: 'wrong_password' } });
    });

    it('reopened: everyone is back as before', async () => {
      const b = await h.business();
      const c = await h.staff(b);
      const out = await h.staff(b);
      await removeAccess(b, out.id);
      expect((await close(b)).status).toBe(200);
      expect(await h.ok('POST', '/operators/me/reopen', { password: b.admin.password }, b.admin.token)).toMatchObject({ closed: false, closedAt: null });
      expect((await h.login(c.username, c.password)).status).toBe(200);
      expect((await h.login(out.username, out.password)).status).toBe(401); // their access was removed before the closure: still removed
      expect((await h.api('POST', '/operators/me/reopen', { password: b.admin.password }, b.admin.token)).status).toBe(409);
    });

    it('admins only, and it touches no other business', async () => {
      const [b, other] = [await h.business(), await h.business()];
      const manager = await h.staff(b, 'MANAGER');
      expect((await close(b, { password: manager.password }, manager.token)).status).toBe(403);
      expect((await h.api('GET', '/operators/me/closure', undefined, manager.token)).status).toBe(403);
      await close(b);
      expect((await h.api('PUT', '/operators/me', { city: 'Laval' }, other.admin.token)).status).toBe(200);
    });
  });

  describe('retention', () => {
    const DAY = 86_400_000;
    const prisma = () => h.prisma;
    const closedSince = (id: string, days: number) => h.prisma.sEVUser.update({ where: { id }, data: { closedAt: new Date(Date.now() - days * DAY) } });
    const plan = (p: RetentionPolicy) => planRetention(prisma(), p);

    it('without a duration nothing is ever due, and nothing can be applied', async () => {
      const b = await h.business();
      const c = await h.staff(b);
      await closeStaff(b, c.id);
      await closedSince(c.id, 20_000);
      const p = await plan({});
      expect(p.due).toEqual({ staffAccounts: null, businessContacts: null, accessLogEntries: null });
      expect(p.inventory.closedStaffAccounts).toBeGreaterThanOrEqual(1);
      await expect(applyRetention(prisma(), {})).rejects.toThrow('no duration given');
      expect((await user(c.id)).firstName).toBe('Jean');
      await giveAccess(b, c.id);
    });

    it('erases what is due and only that; the sales keep the name sent to Revenu Québec and stay verifiable', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      const [sold, never, recent, active, reopened] = [await h.staff(b), await h.staff(b), await h.staff(b), await h.staff(b), await h.staff(b)];
      const sale = (await h.sell(sold.token, device)).body;
      const stored = await h.prisma.transaction.findUniqueOrThrow({ where: { id: sale.id } });
      for (const u of [sold, never, recent, reopened]) expect((await closeStaff(b, u.id)).status).toBe(200);
      for (const u of [sold, never, reopened]) await closedSince(u.id, 400);
      await closedSince(recent.id, 200);
      await giveAccess(b, reopened.id);

      const before = await plan({ closedAccountMonths: 12 });
      expect(before.due.staffAccounts).toEqual({ erase: 2, waitingForMevRemoval: 0 });
      expect(before.due.accessLogEntries).toBeNull();
      expect((await user(sold.id)).username).toBe(sold.username); // planning changes nothing

      expect(await applyRetention(prisma(), { closedAccountMonths: 12 })).toEqual({ staffAccountsErased: 2, nomUtilKeptForTaxRecords: 1, businessContactsErased: 0, accessLogEntriesDeleted: 0 });
      const erased = { firstName: '', lastName: '', passwordHash: null, externalId: null, lastLoginAt: null, isActive: false, erasedAt: expect.any(Date) };
      expect(await user(sold.id)).toMatchObject({ ...erased, username: erasedUsername(sold.id), mevUserName: sold.fullName });
      expect(await user(never.id)).toMatchObject({ ...erased, username: erasedUsername(never.id), mevUserName: null, mevUserId: null });
      for (const u of [recent, active, reopened]) expect(await user(u.id)).toMatchObject({ username: u.username, firstName: 'Jean', erasedAt: null });

      // The tax record is byte for byte the same, and the receipt is still produced.
      expect(await h.prisma.transaction.findUniqueOrThrow({ where: { id: sale.id } })).toEqual(stored);
      expect((stored.requestJson as any).nomUtil).toBe(sold.fullName);
      expect((await h.ok('GET', `/transactions/${sale.id}/receipt`, undefined, b.admin.token)).text80mm.length).toBeGreaterThan(5);

      // Definitive: no sign-in, no way back, and the trail no longer names the person.
      expect((await h.login(sold.username, sold.password)).status).toBe(401);
      for (const verb of ['give-access', 'remove-access', 'close']) expect((await h.api('POST', `/operators/users/${sold.id}/${verb}`, {}, b.admin.token)).status).toBe(409);
      const list = await h.ok('GET', '/operators/users', undefined, b.admin.token);
      expect(list.find((u: any) => u.id === never.id)).toMatchObject({ erasedAt: expect.any(String), firstName: '', lastName: '', mevUserName: null });
      const trail = JSON.stringify(await h.ok('GET', `/operators/audit?userId=${never.id}`, undefined, b.admin.token));
      expect(trail).toContain('"state":"erased"');
      for (const name of [never.username, never.fullName]) expect(trail).not.toContain(name);

      // Again: nothing left to do, and the username is free.
      expect(await applyRetention(prisma(), { closedAccountMonths: 12 })).toMatchObject({ staffAccountsErased: 0 });
      expect((await h.api('POST', '/operators/users', { username: never.username, password: `Pwd-${hex(8)}`, firstName: 'Neuf' }, b.admin.token)).status).toBe(201);
    });

    it('after that, the name is nowhere in the database but in the tax records: every table is searched', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      const [sold, never] = [await h.staff(b, 'CASHIER', 'Zénobie', `Vendue${hex(3)}`), await h.staff(b, 'CASHIER', 'Zénobie', `Jamais${hex(3)}`)];
      await h.sell(sold.token, device);
      for (const u of [sold, never]) {
        await closeStaff(b, u.id);
        await closedSince(u.id, 400);
      }
      const tables = (await h.prisma.$queryRaw<Array<{ table_name: string }>>`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`).map((t) => t.table_name);
      const holding = async (text: string) => {
        const found: string[] = [];
        for (const t of tables) if ((await h.prisma.$queryRawUnsafe<unknown[]>(`SELECT 1 FROM "${t}" x WHERE x::text ILIKE '%${text}%' LIMIT 1`)).length) found.push(t);
        return found;
      };
      const lastName = (u: { fullName: string }) => u.fullName.split(' ')[1];
      expect(await holding(never.username)).toEqual(['SEVUser']); // never copied anywhere else, even before
      await applyRetention(prisma(), { closedAccountMonths: 12 });
      for (const u of [sold, never]) expect(await holding(u.username)).toEqual([]);
      // The exchanges with MEV-WEB (UTL, TRX) are proof of transmission: they keep the registered name, like the sales.
      expect(await holding(lastName(never))).toEqual(['MevRequestLog']);
      expect(await holding(lastName(sold))).toEqual(['MevRequestLog', 'SEVUser', 'Transaction']);
    });

    it('an identity still needed to tell MEV-WEB that the user is gone waits for it', async () => {
      const b = await h.business();
      await h.certifiedDevice(b);
      const c = await h.staff(b);
      await h.mevDown(true);
      try {
        await closeStaff(b, c.id);
      } finally {
        await h.mevDown(false);
      }
      await closedSince(c.id, 400);
      expect((await plan({ closedAccountMonths: 12 })).due.staffAccounts).toEqual({ erase: 0, waitingForMevRemoval: 1 });
      expect(await applyRetention(prisma(), { closedAccountMonths: 12 })).toMatchObject({ staffAccountsErased: 0 });
      await h.ok('POST', '/operators/users/sync-mev', {}, b.admin.token);
      expect(await applyRetention(prisma(), { closedAccountMonths: 12 })).toMatchObject({ staffAccountsErased: 1 });
      expect((await user(c.id)).mevUserName).toBeNull();
    });

    it('a closed business: contact details and staff identities go, what is on the invoices stays', async () => {
      const b = await h.business(`Fermé ${hex(2)}`, { phone: '514-555-0111', email: 'ferme@example.test', address: '1 rue Exemple' });
      const c = await h.staff(b);
      const auto = await h.prisma.sEVUser.create({ data: { operatorId: b.operatorId, username: `foodhub-auto.${hex(4)}`, firstName: 'Food Hub', lastName: 'auto', role: 'SYSTEM', mevUserName: 'FOODHUB-AUTO' } });
      await h.ok('POST', '/operators/me/close', { password: b.admin.password, confirm: b.name }, b.admin.token);
      await h.prisma.operator.update({ where: { id: b.operatorId }, data: { closedAt: new Date(Date.now() - 400 * DAY) } });
      expect((await plan({ closedAccountMonths: 24 })).due).toMatchObject({ staffAccounts: { erase: 0 }, businessContacts: { erase: 0 } });
      expect(await applyRetention(prisma(), { closedAccountMonths: 12 })).toMatchObject({ staffAccountsErased: 2, businessContactsErased: 1 });
      expect(await h.prisma.operator.findUniqueOrThrow({ where: { id: b.operatorId } })).toMatchObject({ phone: null, email: null, contactErasedAt: expect.any(Date), name: b.name, address: '1 rue Exemple', neq: expect.stringMatching(/^\d{10}$/) });
      for (const id of [c.id, b.admin.id]) expect((await user(id)).erasedAt).not.toBeNull();
      expect(await user(auto.id)).toMatchObject({ erasedAt: null, username: auto.username });
      expect((await h.login(b.admin.username, b.admin.password)).status).toBe(401);
    });

    it('access log: only the entries about sign-ins and accounts, only the old ones; the records of sales stay', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      const c = await h.staff(b);
      await h.sell(c.token, device);
      await removeAccess(b, c.id);
      await h.ok('PUT', '/operators/me', { city: 'Laval' }, b.admin.token);
      const mine = { operatorId: b.operatorId };
      await h.prisma.auditLog.updateMany({ where: mine, data: { createdAt: monthsBefore(new Date(), 30) } });
      await h.login(b.admin.username, b.admin.password); // a recent one
      const count = (where: object) => h.prisma.auditLog.count({ where: { ...mine, ...where } });
      const aboutAccounts = { OR: [{ eventType: 'AUTH_LOGIN' }, { eventType: 'SETTINGS_CHANGED', entityType: 'SEVUser' }] };
      const old = await count({ createdAt: { lt: monthsBefore(new Date(), 24) }, ...aboutAccounts });
      expect(old).toBe(4); // two sign-ins, one password chosen, one access removed
      const records = (await count({})) - old - 1; // the sale, the certificate, the registrations, the business settings
      const done = await applyRetention(prisma(), { accessLogMonths: 24 });
      expect(done).toMatchObject({ staffAccountsErased: 0, accessLogEntriesDeleted: old });
      expect(await count({ eventType: 'AUTH_LOGIN' })).toBe(1);
      expect((await count({})) - 1).toBe(records);
      expect(await count({ eventType: 'USER_REGISTERED' })).toBeGreaterThanOrEqual(2); // who was registered with MEV-WEB stays
      expect(await count({ description: 'operator settings changed: city' })).toBe(1);
      expect(await h.prisma.auditLog.findFirst({ where: { entityType: 'Retention' }, orderBy: { createdAt: 'desc' } })).toMatchObject({ description: 'retention applied', metadata: expect.objectContaining({ accessLogMonths: 24, accessLogEntriesDeleted: old }) });
    });
  });
});
