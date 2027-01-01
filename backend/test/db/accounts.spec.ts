/**
 * Life cycle of the accounts, on PostgreSQL and through the HTTP API: cutting, passwords and sessions, closure of a staff
 * account and of a business, the audit trail, retention. Each « was: » names the defect reproduced before the fix.
 */
import { RetentionPolicy, applyRetention, erasedUsername, monthsBefore, planRetention } from '../../src/retention/retention';
import { StaffAccountsService } from '../../src/operators/staff-accounts';
import { Business, Harness, RUN_DB, hex } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(120_000);

suite('accounts (database)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await Harness.start();
  });
  afterAll(async () => {
    await h?.stop();
  });
  const user = (id: string) => h.prisma.sEVUser.findUniqueOrThrow({ where: { id } });
  const cut = (b: Business, id: string, token = b.admin.token) => h.api('POST', `/operators/users/${id}/deactivate`, {}, token);

  describe('cutting an account', () => {
    it('works with no certified device, ends the open session at once, and is reversible (was: 422, the employee kept access)', async () => {
      const b = await h.business();
      const c = await h.staff(b);
      expect((await h.api('GET', '/operators/me', undefined, c.token)).status).toBe(200);
      const r = await cut(b, c.id);
      expect(r).toMatchObject({ status: 200, body: { id: c.id, state: 'inactive', isActive: false, mevRemoval: 'none' } });
      expect((await h.api('GET', '/operators/me', undefined, c.token)).status).toBe(401);
      expect((await h.login(c.username, c.password)).status).toBe(401);
      expect((await cut(b, c.id)).status).toBe(409); // already inactive

      const back = await h.ok('POST', `/operators/users/${c.id}/reactivate`, {}, b.admin.token);
      expect(back).toMatchObject({ state: 'active', deactivatedAt: null });
      expect((await h.api('GET', '/operators/me', undefined, c.token)).status).toBe(401); // the old session stays dead
      expect((await h.login(c.username, c.password)).status).toBe(200);
    });

    it('works while the certificate is expired: cut here, the removal waits, then goes out (was: 423, still active)', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      const c = await h.staff(b);
      expect((await h.sell(c.token, device)).status).toBe(201);
      await h.whileExpired(device, async () => {
        expect((await cut(b, c.id)).body).toMatchObject({ state: 'inactive', mevRemoval: 'waiting', mevRemovalPendingAt: expect.any(String) });
        expect((await h.login(c.username, c.password)).status).toBe(401);
        expect(await h.ok('POST', '/operators/users/sync-mev', {}, b.admin.token)).toEqual({ registered: [], failed: [], removalsWaiting: [c.username] });
      });
      expect(await h.ok('POST', '/operators/users/sync-mev', {}, b.admin.token)).toEqual({ registered: [], failed: [], removed: [c.username] });
      expect(await user(c.id)).toMatchObject({ isActive: false, mevRegisteredAt: null, mevRemovalPendingAt: null, mevUserId: null });
      expect((await h.api('POST', `/operators/users/${c.id}/register`, { modif: 'VAL' }, b.admin.token)).status).toBe(422); // MEV-WEB no longer knows the user
      expect(await h.ok('POST', '/operators/users/sync-mev', {}, b.admin.token)).toEqual({ registered: [], failed: [] }); // nothing left
    });

    it('works during a MEV-WEB outage; the nightly job sends the removal once MEV-WEB is back', async () => {
      const b = await h.business();
      await h.certifiedDevice(b);
      const c = await h.staff(b);
      await h.mevDown(true);
      try {
        expect((await cut(b, c.id)).body).toMatchObject({ state: 'inactive', mevRemoval: 'waiting' });
        expect((await h.api('GET', '/operators/me', undefined, c.token)).status).toBe(401);
        await h.app.get(StaffAccountsService).retryRemovals();
        expect((await user(c.id)).mevRemovalPendingAt).not.toBeNull();
      } finally {
        await h.mevDown(false);
      }
      expect((await h.app.get(StaffAccountsService).retryRemovals()).removed).toBeGreaterThanOrEqual(1);
      expect((await user(c.id)).mevRemovalPendingAt).toBeNull();
    });

    it('a renewal of the certificate sends the removals still waiting', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      const c = await h.staff(b);
      await h.mevDown(true);
      try {
        await cut(b, c.id);
      } finally {
        await h.mevDown(false);
      }
      await h.ok('POST', `/devices/${device}/certificate`, {}, b.admin.token);
      expect(await user(c.id)).toMatchObject({ isActive: false, mevRemovalPendingAt: null, mevUserId: null });
    });

    it('two devices, one expired: removed from the valid one, and no sale in that name until every device knows it again', async () => {
      const b = await h.business();
      const d1 = await h.certifiedDevice(b);
      const d2 = await h.certifiedDevice(b);
      const c = await h.staff(b);
      await h.whileExpired(d2, async () => {
        expect((await cut(b, c.id)).body).toMatchObject({ mevRemoval: 'waiting' });
        expect(await user(c.id)).toMatchObject({ mevRegisteredAt: null, mevUserId: c.fullName }); // d2 still knows the name
        await h.mevDown(true);
        try {
          await h.ok('POST', `/operators/users/${c.id}/reactivate`, {}, b.admin.token);
        } finally {
          await h.mevDown(false);
        }
        const s = await h.login(c.username, c.password);
        expect((await h.sell(s.body.accessToken, d1)).body).toMatchObject({ error: 'location_not_ready', field: 'usersReady' });
      });
      expect(await h.ok('POST', '/operators/users/sync-mev', {}, b.admin.token)).toEqual({ registered: [c.username], failed: [] });
      const s = await h.login(c.username, c.password);
      expect((await h.sell(s.body.accessToken, d1)).status).toBe(201);
      expect((await h.sell(s.body.accessToken, d2)).status).toBe(201);
    });

    it('a reactivated employee is registered with MEV-WEB again and can sell (was: registered there, locked out here)', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      const c = await h.staff(b);
      expect((await cut(b, c.id)).body).toMatchObject({ mevRemoval: 'removed' });
      const refused = await h.api('POST', `/operators/users/${c.id}/register`, { modif: 'AJO' }, b.admin.token);
      expect(refused.status).toBe(409); // never registered there while cut here
      expect((await user(c.id)).mevRegisteredAt).toBeNull();
      expect(await h.ok('POST', `/operators/users/${c.id}/reactivate`, {}, b.admin.token)).toMatchObject({ state: 'active', mevRegisteredAt: expect.any(String) });
      const s = await h.login(c.username, c.password);
      expect((await h.sell(s.body.accessToken, device)).status).toBe(201);
    });
  });

  describe('who can do it', () => {
    it('admins only, in their own business only, never on themselves nor on a system account', async () => {
      const [b, other] = [await h.business(), await h.business()];
      const manager = await h.staff(b, 'MANAGER');
      const cashier = await h.staff(b);
      const auto = await h.prisma.sEVUser.create({ data: { operatorId: b.operatorId, username: `foodhub-auto.${hex(4)}`, firstName: 'Food Hub', lastName: 'auto', role: 'SYSTEM', mevUserName: 'FOODHUB-AUTO' } });
      for (const verb of ['deactivate', 'reactivate', 'close']) {
        expect((await h.api('POST', `/operators/users/${cashier.id}/${verb}`, {}, manager.token)).status).toBe(403);
        expect((await h.api('POST', `/operators/users/${cashier.id}/${verb}`, {}, cashier.token)).status).toBe(403);
        expect((await h.api('POST', `/operators/users/${cashier.id}/${verb}`, {}, other.admin.token)).status).toBe(404);
        expect((await h.api('POST', `/operators/users/${cashier.id}/${verb}`, {})).status).toBe(401);
        expect((await h.api('POST', `/operators/users/${b.admin.id}/${verb}`, {}, b.admin.token)).status).toBe(409);
        expect((await h.api('POST', `/operators/users/${auto.id}/${verb}`, {}, b.admin.token)).status).toBe(409);
      }
      expect((await h.api('PUT', `/operators/users/${cashier.id}/password`, { password: 'x'.repeat(14) }, manager.token)).status).toBe(403);
      expect((await h.api('PUT', `/operators/users/${cashier.id}/password`, { password: 'x'.repeat(14) }, other.admin.token)).status).toBe(404);
      expect(await user(cashier.id)).toMatchObject({ isActive: true, sessionVersion: 0 });
      expect(await user(auto.id)).toMatchObject({ isActive: true });
    });

    it('the last admin cannot remove itself through MEV-WEB either (was: 200, nobody could sign in any more)', async () => {
      const b = await h.business();
      await h.certifiedDevice(b);
      expect((await h.api('POST', `/operators/users/${b.admin.id}/register`, { modif: 'SUP' }, b.admin.token)).status).toBe(409);
      expect((await h.login(b.admin.username, b.admin.password)).status).toBe(200);
    });

    it('two admins cutting each other at the same moment: one wins, an admin always remains', async () => {
      for (let i = 0; i < 8; i++) {
        const b = await h.business();
        const second = await h.staff(b, 'ADMIN');
        const answers = await Promise.all([cut(b, second.id), cut(b, b.admin.id, second.token)]);
        expect(answers.filter((a) => a.status === 200)).toHaveLength(1);
        expect(answers.every((a) => [200, 401, 403].includes(a.status))).toBe(true);
        expect(await h.prisma.sEVUser.count({ where: { operatorId: b.operatorId, role: 'ADMIN', isActive: true } })).toBe(1);
      }
    });
  });

  describe('passwords and sessions', () => {
    it('one changes one\'s own password: the other sessions end, this one goes on (was: no route)', async () => {
      const b = await h.business();
      const c = await h.staff(b);
      const elsewhere = (await h.login(c.username, c.password)).body.accessToken;
      const next = `Nouveau-${hex(8)}`;
      const change = (currentPassword: string, newPassword: string, token = c.token) => h.api('PUT', '/auth/password', { currentPassword, newPassword }, token);

      const wrong = await change('pas-le-bon-mot', next);
      expect(wrong).toMatchObject({ status: 403, body: { error: 'wrong_password' } });
      expect(await h.prisma.auditLog.count({ where: { userId: c.id, eventType: 'AUTH_LOGIN_FAILED' } })).toBe(1);
      expect((await change(c.password, c.password)).status).toBe(400);
      expect((await change(c.password, 'court')).status).toBe(400);
      expect((await change(c.password, 'é'.repeat(37))).status).toBe(400); // 74 bytes: bcrypt would ignore the end
      expect((await h.api('PUT', '/auth/password', { currentPassword: c.password, newPassword: next })).status).toBe(401);

      const done = await change(c.password, next);
      expect(done).toMatchObject({ status: 200, body: { user: { id: c.id, mustChangePassword: false } } });
      expect((await h.api('GET', '/operators/me', undefined, done.body.accessToken)).status).toBe(200);
      for (const old of [c.token, elsewhere]) expect((await h.api('GET', '/operators/me', undefined, old)).status).toBe(401);
      expect((await h.login(c.username, c.password)).status).toBe(401);
      expect((await h.login(c.username, next)).status).toBe(200);
      expect(JSON.stringify(done.body)).not.toContain('$2');
    });

    it('two changes at the same moment: one wins, the other is told', async () => {
      const b = await h.business();
      const c = await h.staff(b);
      const answers = await Promise.all(['A', 'B'].map((x) => h.api('PUT', '/auth/password', { currentPassword: c.password, newPassword: `Choix-${x}-${hex(6)}` }, c.token)));
      expect(answers.map((a) => a.status).filter((s) => s === 200)).toHaveLength(1);
      expect(answers.every((a) => [200, 401, 403, 409].includes(a.status))).toBe(true);
      expect((await user(c.id)).sessionVersion).toBe(1);
    });

    it('an admin sets a temporary password: the sessions end, and nothing works until the person chooses their own', async () => {
      const b = await h.business();
      const c = await h.staff(b, 'MANAGER');
      const temporary = `Temp-${hex(8)}`;
      expect((await h.api('PUT', `/operators/users/${c.id}/password`, { password: 'court' }, b.admin.token)).status).toBe(400);
      const reset = await h.ok('PUT', `/operators/users/${c.id}/password`, { password: temporary }, b.admin.token);
      expect(reset).toMatchObject({ id: c.id, mustChangePassword: true });
      expect(JSON.stringify(reset)).not.toMatch(/passwordHash|sessionVersion|\$2/);
      expect((await h.api('GET', '/operators/me', undefined, c.token)).status).toBe(401);

      const s = await h.login(c.username, temporary);
      expect(s).toMatchObject({ status: 200, body: { user: { mustChangePassword: true } } });
      const t = s.body.accessToken;
      for (const [m, p] of [['GET', '/operators/me'], ['GET', '/transactions'], ['GET', '/operators/users'], ['GET', '/operators/audit'], ['POST', '/transactions']] as const) {
        expect(await h.api(m, p, m === 'POST' ? {} : undefined, t)).toMatchObject({ status: 403, body: { error: 'password_change_required' } });
      }
      const own = await h.ok('PUT', '/auth/password', { currentPassword: temporary, newPassword: `Mien-${hex(8)}` }, t);
      expect((await h.api('GET', '/operators/users', undefined, own.accessToken)).status).toBe(200);
      expect((await h.login(c.username, temporary)).status).toBe(401);
    });

    it('a new account can start with a temporary password', async () => {
      const b = await h.business();
      const who = { username: `neuf-${hex(4)}`, password: `Temp-${hex(8)}` };
      await h.ok('POST', '/operators/users', { ...who, firstName: 'Léa', role: 'CASHIER', temporaryPassword: true }, b.admin.token);
      expect((await h.login(who.username, who.password)).body.user.mustChangePassword).toBe(true);
      expect((await h.api('POST', '/operators/users', { username: `x-${hex(4)}`, password: 'é'.repeat(40), firstName: 'X' }, b.admin.token)).status).toBe(400);
    });

    it('a token issued before this release (no `ver`) works until the first cut or password change', async () => {
      const b = await h.business();
      const c = await h.staff(b);
      const { JwtService } = await import('@nestjs/jwt');
      const old = h.app.get(JwtService).sign({ sub: c.id, operatorId: b.operatorId, role: 'CASHIER' });
      expect((await h.api('GET', '/operators/me', undefined, old)).status).toBe(200);
      await h.ok('PUT', `/operators/users/${c.id}/password`, { password: `Temp-${hex(8)}` }, b.admin.token);
      expect((await h.api('GET', '/operators/me', undefined, old)).status).toBe(401);
    });

    it('typing the current password is limited to 10 attempts a minute per address', async () => {
      const b = await h.business();
      const codes: number[] = [];
      for (let i = 0; i < 11; i++) codes.push((await h.api('PUT', '/auth/password', { currentPassword: `faux-${i}`, newPassword: `Nouveau-${hex(6)}` }, b.admin.token, '198.51.100.7')).status);
      expect(codes).toEqual([...Array(10).fill(403), 429]);
    });
  });

  describe('closing a staff account', () => {
    it('cuts the access, starts the retention period, deletes nothing, and can be undone', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      const c = await h.staff(b);
      const sale = await h.sell(c.token, device);
      const closed = await h.ok('POST', `/operators/users/${c.id}/close`, {}, b.admin.token);
      expect(closed).toMatchObject({ state: 'closed', closedAt: expect.any(String), deactivatedAt: expect.any(String), mevRemoval: 'removed', firstName: 'Jean' });
      expect((await h.login(c.username, c.password)).status).toBe(401);
      expect((await h.api('POST', `/operators/users/${c.id}/close`, {}, b.admin.token)).status).toBe(409);
      expect((await h.api('PUT', `/operators/users/${c.id}/password`, { password: 'x'.repeat(14) }, b.admin.token)).status).toBe(409);
      expect((await h.ok('GET', `/transactions/${sale.body.id}`, undefined, b.admin.token)).mevStatus).toBe('ACCEPTED');
      expect(await h.ok('POST', `/operators/users/${c.id}/reactivate`, {}, b.admin.token)).toMatchObject({ state: 'active', closedAt: null });
      expect((await h.login(c.username, c.password)).status).toBe(200);
    });

    it('from inactive: the date of the cut is kept', async () => {
      const b = await h.business();
      const c = await h.staff(b);
      const first = (await cut(b, c.id)).body.deactivatedAt;
      const closed = await h.ok('POST', `/operators/users/${c.id}/close`, {}, b.admin.token);
      expect(closed).toMatchObject({ state: 'closed', deactivatedAt: first });
    });
  });

  describe('audit trail', () => {
    it('can be read by the managers, names people from their account, page by page (was: written, readable nowhere)', async () => {
      const [b, other] = [await h.business(), await h.business()];
      const c = await h.staff(b);
      const manager = await h.staff(b, 'MANAGER');
      await h.login(c.username, 'mauvais-mot-de-passe');
      await cut(b, c.id);
      const trail = await h.ok('GET', `/operators/audit?userId=${c.id}`, undefined, manager.token);
      expect(trail.next).toBeNull();
      expect(trail.entries[0]).toMatchObject({ eventType: 'SETTINGS_CHANGED', severity: 'WARNING', by: { id: b.admin.id, name: 'Ada Essai' }, about: { id: c.id, name: c.fullName, state: 'inactive' } });
      expect(trail.entries.map((e: any) => [e.eventType, e.action, e.by.id === b.admin.id ? 'admin' : 'self'])).toEqual([
        ['SETTINGS_CHANGED', 'deactivated', 'admin'], ['AUTH_LOGIN_FAILED', null, 'self'], ['AUTH_LOGIN', null, 'self'], ['USER_REGISTERED', 'created', 'admin'],
      ]);
      expect(trail.entries[0]).not.toHaveProperty('metadata');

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
      await h.whileExpired(device, () => cut(b, c.id));
      await h.ok('POST', '/operators/users/sync-mev', {}, b.admin.token);
      await h.ok('POST', `/operators/users/${c.id}/reactivate`, {}, b.admin.token);
      await h.ok('PUT', `/operators/users/${c.id}/password`, { password: `Temp-${hex(8)}` }, b.admin.token);
      await h.ok('POST', `/operators/users/${c.id}/close`, {}, b.admin.token);
      const rows = await h.prisma.auditLog.findMany({ where: { operatorId: b.operatorId } });
      expect(rows.length).toBeGreaterThan(10);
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
        ['POST', `/devices/${device}/certificate`, {}], ['POST', '/transactions', { deviceId: device, items: [], paymentMode: 'ARG' }], ['POST', `/operators/users/${c.id}/deactivate`, {}], ['POST', '/certificates/renew', {}],
      ];
      for (const [m, p, body] of writes) expect(await h.api(m, p, body, b.admin.token)).toMatchObject({ status: 403, body: { error: 'operator_closed' } });

      // The others are out: the open session at once, and the sign-in says why (the password is right).
      expect((await h.api('GET', '/operators/me', undefined, c.token)).status).toBe(401);
      expect(await h.login(c.username, c.password)).toMatchObject({ status: 403, body: { error: 'operator_closed' } });
      expect((await h.login(c.username, 'mauvais-mot-de-passe')).status).toBe(401);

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
      await cut(b, out.id);
      expect((await close(b)).status).toBe(200);
      expect(await h.ok('POST', '/operators/me/reopen', { password: b.admin.password }, b.admin.token)).toMatchObject({ closed: false, closedAt: null });
      expect((await h.login(c.username, c.password)).status).toBe(200);
      expect((await h.login(out.username, out.password)).status).toBe(401); // cut before the closure: still cut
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
      await h.ok('POST', `/operators/users/${c.id}/close`, {}, b.admin.token);
      await closedSince(c.id, 20_000);
      const p = await plan({});
      expect(p.due).toEqual({ staffAccounts: null, businessContacts: null, accessLogEntries: null });
      expect(p.inventory.closedStaffAccounts).toBeGreaterThanOrEqual(1);
      await expect(applyRetention(prisma(), {})).rejects.toThrow('no duration given');
      expect((await user(c.id)).firstName).toBe('Jean');
      await h.ok('POST', `/operators/users/${c.id}/reactivate`, {}, b.admin.token);
    });

    it('erases what is due and only that; the sales keep the name sent to Revenu Québec and stay verifiable', async () => {
      const b = await h.business();
      const device = await h.certifiedDevice(b);
      const [sold, never, recent, active, reopened] = [await h.staff(b), await h.staff(b), await h.staff(b), await h.staff(b), await h.staff(b)];
      const sale = (await h.sell(sold.token, device)).body;
      const stored = await h.prisma.transaction.findUniqueOrThrow({ where: { id: sale.id } });
      for (const u of [sold, never, recent, reopened]) await h.ok('POST', `/operators/users/${u.id}/close`, {}, b.admin.token);
      for (const u of [sold, never, reopened]) await closedSince(u.id, 400);
      await closedSince(recent.id, 200);
      await h.ok('POST', `/operators/users/${reopened.id}/reactivate`, {}, b.admin.token);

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
      for (const verb of ['reactivate', 'close', 'deactivate']) expect((await h.api('POST', `/operators/users/${sold.id}/${verb}`, {}, b.admin.token)).status).toBe(409);
      const list = await h.ok('GET', '/operators/users', undefined, b.admin.token);
      expect(list.find((u: any) => u.id === never.id)).toMatchObject({ state: 'erased', firstName: '' });
      const trail = JSON.stringify(await h.ok('GET', `/operators/audit?userId=${never.id}`, undefined, b.admin.token));
      expect(trail).toContain('"state":"erased"');
      for (const name of [never.username, never.fullName]) expect(trail).not.toContain(name);

      // Again: nothing left to do, and the username is free.
      expect(await applyRetention(prisma(), { closedAccountMonths: 12 })).toMatchObject({ staffAccountsErased: 0 });
      expect((await h.api('POST', '/operators/users', { username: never.username, password: `Pwd-${hex(8)}`, firstName: 'Neuf' }, b.admin.token)).status).toBe(201);
    });

    it('an identity still needed to tell MEV-WEB that the user is gone waits for it', async () => {
      const b = await h.business();
      await h.certifiedDevice(b);
      const c = await h.staff(b);
      await h.mevDown(true);
      try {
        await h.ok('POST', `/operators/users/${c.id}/close`, {}, b.admin.token);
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
      await cut(b, c.id);
      await h.ok('PUT', '/operators/me', { city: 'Laval' }, b.admin.token);
      const mine = { operatorId: b.operatorId };
      await h.prisma.auditLog.updateMany({ where: mine, data: { createdAt: monthsBefore(new Date(), 30) } });
      await h.login(b.admin.username, b.admin.password); // a recent one
      const count = (where: object) => h.prisma.auditLog.count({ where: { ...mine, ...where } });
      const records = await count({ eventType: { notIn: ['AUTH_LOGIN', 'AUTH_LOGIN_FAILED'] }, OR: [{ entityType: null }, { entityType: { not: 'StaffAccount' } }] });
      const old = await count({ createdAt: { lt: monthsBefore(new Date(), 24) }, OR: [{ eventType: 'AUTH_LOGIN' }, { entityType: 'StaffAccount' }] });
      expect(old).toBe(3); // two sign-ins and the cut
      const done = await applyRetention(prisma(), { accessLogMonths: 24 });
      expect(done).toMatchObject({ staffAccountsErased: 0, accessLogEntriesDeleted: old });
      expect(await count({ eventType: 'AUTH_LOGIN' })).toBe(1);
      expect(await count({ entityType: 'StaffAccount' })).toBe(0);
      expect(await count({ eventType: { notIn: ['AUTH_LOGIN', 'AUTH_LOGIN_FAILED'] } })).toBe(records);
      expect(await count({ description: 'operator settings changed: city' })).toBe(1);
      expect(await h.prisma.auditLog.findFirst({ where: { entityType: 'Retention' }, orderBy: { createdAt: 'desc' } })).toMatchObject({ description: 'retention applied', metadata: expect.objectContaining({ accessLogMonths: 24, accessLogEntriesDeleted: old }) });
    });
  });
});
