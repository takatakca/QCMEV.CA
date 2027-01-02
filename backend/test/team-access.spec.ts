/**
 * Sessions, temporary passwords and the people of an operator, without a database. The same rules against a real
 * PostgreSQL, the whole API and the simulator: test/integration/team.spec.ts.
 */
import 'reflect-metadata';
import * as crypto from 'crypto';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AllowTemporaryPassword, AuthController, AuthService, JwtAuthGuard, JwtStrategy, passwordStamp } from '../src/auth/auth';
import { UserRoleDto } from '../src/auth/dto/create-user.dto';
import { ChangePasswordDto, TemporaryPasswordDto } from '../src/auth/dto/password.dto';
import { redact } from '../src/common/redact';
import { loadConfig } from '../src/config/app-config';
import { MevUnreachableError } from '../src/mev-web/mev-web.service';
import { OperatorsService } from '../src/operators/operators';
import { LocationNotReadyError } from '../src/transactions/transactions.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
const cfg = loadConfig({ JWT_SECRET: crypto.randomBytes(32).toString('hex'), PRIVATE_KEY_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex') });
const jwt = new JwtService({ secret: cfg.jwtSecret });
const OLD = 'Ancien-mot-de-passe-1';
const NEW = 'Nouveau-mot-de-passe-2';
const hash = (p: string) => bcrypt.hashSync(p, 4); // cost 4: these tests are about rules, not about bcrypt

const user = (over: Record<string, unknown> = {}) => ({
  id: 'u1', operatorId: 'op', username: 'marie', passwordHash: hash(OLD), mustChangePassword: false, firstName: 'Marie', lastName: 'Roy', role: 'CASHIER', isActive: true, pinHash: null, operator: { closedAt: null, _count: { stations: 0 } }, ...over,
});

describe('a session lasts as long as its password', () => {
  const validate = (row: any, payload: any) => new JwtStrategy(cfg, { sEVUser: { findUnique: async () => row } } as any).validate(payload);

  it('accepts the password in force; refuses an older one, a token without fingerprint, a removed access, another operator', async () => {
    const row = user();
    const good = { sub: 'u1', operatorId: 'op', role: 'ADMIN', pwd: passwordStamp(row.passwordHash) };
    expect(await validate(row, good)).toEqual({ sub: 'u1', operatorId: 'op', role: 'CASHIER' }); // the role comes from the database
    await expect(validate(user({ passwordHash: hash(OLD) }), good)).rejects.toMatchObject({ status: 401 }); // same password given again: new salt, new session
    await expect(validate(row, { ...good, pwd: undefined })).rejects.toMatchObject({ status: 401 });
    await expect(validate({ ...row, isActive: false }, good)).rejects.toMatchObject({ status: 401 });
    await expect(validate({ ...row, operatorId: 'other' }, good)).rejects.toMatchObject({ status: 401 });
    await expect(validate({ ...row, passwordHash: null }, good)).rejects.toMatchObject({ status: 401 });
  });

  it('the fingerprint says nothing about the hash', () => {
    const h = hash(OLD);
    expect(passwordStamp(h)).toMatch(/^[\w-]{16}$/);
    expect(h).not.toContain(passwordStamp(h));
    expect(passwordStamp(h)).not.toBe(passwordStamp(hash(OLD)));
  });
});

describe('a temporary password opens two routes only', () => {
  class Routes {
    ordinary() { /* any staff route */ }
    @AllowTemporaryPassword() open() { /* marked */ }
  }
  const call = (handler: unknown, mustChangePassword?: boolean) => {
    const base = Object.getPrototypeOf(JwtAuthGuard.prototype);
    const spy = jest.spyOn(base, 'canActivate').mockResolvedValue(true);
    const ctx = { getHandler: () => handler, getClass: () => Routes, switchToHttp: () => ({ getRequest: () => ({ user: { sub: 'u1', mustChangePassword } }) }) } as unknown as ExecutionContext;
    return new JwtAuthGuard(new Reflector()).canActivate(ctx).finally(() => spy.mockRestore());
  };

  it('403 password_change_required everywhere else', async () => {
    await expect(call(Routes.prototype.ordinary, true)).rejects.toMatchObject({ status: 403, response: { error: 'password_change_required' } });
    expect(await call(Routes.prototype.open, true)).toBe(true);
    expect(await call(Routes.prototype.ordinary)).toBe(true);
  });

  it('the two routes: who am I, and my new password', async () => {
    expect(await call(AuthController.prototype.me, true)).toBe(true);
    expect(await call(AuthController.prototype.changePassword, true)).toBe(true);
  });
});

describe('changing one\'s own password', () => {
  function harness(row: any = user({ mustChangePassword: true }), count = 1) {
    const writes: any[] = [];
    const audits: any[] = [];
    const prisma: any = { sEVUser: { findUnique: async () => row, updateMany: async (a: any) => (writes.push(a), { count }) } };
    return { service: new AuthService(prisma, jwt, { log: async (a: any) => void audits.push(a) } as any, cfg), writes, audits, row };
  }

  it('wrong current password: 403 (the session is still good), audited, nothing written', async () => {
    const h = harness();
    await expect(h.service.changePassword('u1', 'pas-le-bon-mot-de-passe', NEW)).rejects.toMatchObject({ status: 403, response: { error: 'wrong_password' } });
    expect(h.writes).toEqual([]);
    expect(h.audits).toEqual([expect.objectContaining({ eventType: 'AUTH_LOGIN_FAILED', severity: 'WARNING' })]);
  });

  it('the same password is refused: a temporary one cannot be kept', async () => {
    const h = harness();
    await expect(h.service.changePassword('u1', OLD, OLD)).rejects.toMatchObject({ status: 400, response: { error: 'same_password' } });
    expect(h.writes).toEqual([]);
  });

  it('done: no longer temporary, and a token of the new session', async () => {
    const h = harness();
    const r = await h.service.changePassword('u1', OLD, NEW);
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].where).toMatchObject({ id: 'u1', passwordHash: h.row.passwordHash });
    expect(h.writes[0].data.mustChangePassword).toBe(false);
    expect(bcrypt.compareSync(NEW, h.writes[0].data.passwordHash)).toBe(true);
    expect(jwt.verify(r.accessToken)).toMatchObject({ sub: 'u1', pwd: passwordStamp(h.writes[0].data.passwordHash) });
    expect(r.user).toEqual({ id: 'u1', username: 'marie', firstName: 'Marie', lastName: 'Roy', role: 'CASHIER', operatorId: 'op', mustChangePassword: false, hasPin: false, stations: false });
    expect(JSON.stringify([h.audits, r.user])).not.toMatch(new RegExp(`${OLD}|${NEW}|\\$2`));
  });

  it('an admin gave a temporary password meanwhile: 409, theirs stands', async () => {
    await expect(harness(user(), 0).service.changePassword('u1', OLD, NEW)).rejects.toMatchObject({ status: 409, response: { error: 'password_changed_meanwhile' } });
  });

  it('a password longer than what bcrypt reads (72 bytes) is refused, instead of being cut without a word', async () => {
    const longest = 'é'.repeat(6) + 'a'.repeat(60); // 66 characters, 72 bytes
    expect(await bcrypt.compare(longest, await AuthService.hash(longest))).toBe(true);
    expect(() => AuthService.hash(`${longest}b`)).toThrow('72 bytes');
    expect(() => AuthService.hash('trop-court')).toThrow('12 characters');
    const dto = (newPassword: string) => validateSync(plainToInstance(ChangePasswordDto, { currentPassword: OLD, newPassword })).flatMap((e) => Object.values(e.constraints ?? {}));
    expect(dto(longest)).toEqual([]);
    expect(dto(`${longest}b`)).toEqual([expect.stringMatching(/^newPassword: 12 characters or more, and at most 72 bytes/)]);
  });

  it('request bodies: 12 characters or more, known roles only, never logged', () => {
    const problems = (cls: any, body: unknown) => validateSync(plainToInstance(cls, body) as object, { whitelist: true }).map((e) => e.property);
    expect(problems(ChangePasswordDto, { currentPassword: OLD, newPassword: NEW })).toEqual([]);
    expect(problems(ChangePasswordDto, { currentPassword: '', newPassword: 'trop-court' })).toEqual(['currentPassword', 'newPassword']);
    expect(problems(TemporaryPasswordDto, { password: 'trop-court' })).toEqual(['password']);
    expect(problems(UserRoleDto, { role: 'MANAGER' })).toEqual([]);
    expect(problems(UserRoleDto, { role: 'SYSTEM' })).toEqual(['role']);
    expect(JSON.stringify(redact({ currentPassword: OLD, newPassword: NEW, nested: { password: OLD } }))).not.toMatch(new RegExp(`${OLD}|${NEW}`));
  });
});

describe('MEV-WEB is told that someone left (UTL SUP) only when it can be', () => {
  function harness(o: { person?: any; others?: string[]; salesWaiting?: number; expired?: string[]; fail?: unknown; failOn?: string; refused?: boolean } = {}) {
    const person = { id: 'u1', operatorId: 'op', username: 'marie', mevUserName: 'Marie Roy', mevUserId: 'Marie Roy', mevRegisteredAt: new Date(), isActive: false, ...o.person };
    const updates: any[] = [];
    const sent: string[] = [];
    const prisma: any = {
      sEVUser: {
        findFirst: async () => person,
        findMany: async () => (o.others ?? []).map((mevUserName) => ({ mevUserName })),
        update: async (a: any) => (updates.push(a.data), {}),
      },
      transaction: { count: async () => o.salesWaiting ?? 0 },
      operator: { findUniqueOrThrow: async () => ({ id: 'op', noTPS: '000000000RT0001', noTVQ: '0000000000TQ0001' }) },
      device: { findMany: async () => [{ id: 'a', serialNumber: 'A' }, { id: 'b', serialNumber: 'B' }] },
    };
    const certificates: any = { signingMaterial: async (id: string) => ({ deviceId: id, expired: (o.expired ?? []).includes(id) }) };
    const mevWeb: any = {
      userRequest: async (_op: unknown, m: any, modif: string, name: string) => {
        if (o.fail && (!o.failOn || o.failOn === m.deviceId)) throw o.fail;
        sent.push(`${modif} ${name} ${m.deviceId}`);
        return { retourUtil: { listErr: o.refused ? [{ id: 'X', mess: 'refused', codRetour: '92' }] : [] } };
      },
    };
    const ops = new OperatorsService(cfg, prisma, certificates, mevWeb, { log: async () => undefined } as any);
    return { ops, updates, sent };
  }

  it('sent on every device: removed', async () => {
    const h = harness({ others: ['Jean Roy'] });
    expect(await h.ops.removeFromMevWeb('op', 'u1')).toEqual({ status: 'removed' });
    expect(h.sent).toEqual(['SUP Marie Roy a', 'SUP Marie Roy b']);
    expect(h.updates).toEqual([{ mevRegisteredAt: null }, { mevRegisteredAt: null, isActive: false, mevUserId: null }]);
  });

  it('a sale signed under that name still waits to be sent: put off, nothing sent', async () => {
    const h = harness({ salesWaiting: 1 });
    expect(await h.ops.removeFromMevWeb('op', 'u1')).toEqual({ status: 'waiting', reason: 'sales_waiting' });
    expect([h.sent, h.updates]).toEqual([[], []]);
  });

  it('a device with an expired certificate still has the name: the removal stays due', async () => {
    const h = harness({ expired: ['b'] });
    expect(await h.ops.removeFromMevWeb('op', 'u1')).toEqual({ status: 'waiting', reason: 'certificate_expired' });
    expect(h.sent).toEqual(['SUP Marie Roy a']);
    expect(h.updates).toEqual([{ mevRegisteredAt: null }, { mevRegisteredAt: null, isActive: false }]); // mevUserId kept: still due
    expect(await harness({ expired: ['a', 'b'] }).ops.removeFromMevWeb('op', 'u1')).toEqual({ status: 'waiting', reason: 'certificate_expired' });
  });

  it('unreachable, refused, or any other failure: never thrown, still due', async () => {
    for (const [o, reason] of [
      [{ fail: new MevUnreachableError('down') }, 'unreachable'],
      [{ fail: new LocationNotReadyError('certReady', 'expired') }, 'certificate_expired'],
      [{ refused: true }, 'refused'],
      [{ fail: new Error('x') }, 'not_sent'],
    ] as const) {
      const h = harness(o);
      expect(await h.ops.removeFromMevWeb('op', 'u1')).toEqual({ status: 'waiting', reason });
      expect(h.updates).toEqual([{ mevRegisteredAt: null }]); // mevUserId kept: still due
    }
  });

  it('cut off after the first device: no longer « registered », so the access given back registers the name everywhere', async () => {
    const h = harness({ fail: new MevUnreachableError('down'), failOn: 'b' });
    expect(await h.ops.removeFromMevWeb('op', 'u1')).toEqual({ status: 'waiting', reason: 'unreachable' });
    expect(h.sent).toEqual(['SUP Marie Roy a']);
    expect(h.updates).toEqual([{ mevRegisteredAt: null }]);
  });

  it('MEV-WEB unreachable while synchronizing: one attempt, not one timeout per person', async () => {
    let calls = 0;
    const people = ['a', 'b', 'c'].map((id) => ({ id, username: id, operatorId: 'op', mevUserName: id, isActive: true }));
    const h = harness({ fail: new MevUnreachableError('down') });
    const ops: any = h.ops;
    ops.prisma.sEVUser.findMany = async () => people;
    const register = ops.registerSevUser.bind(ops);
    ops.registerSevUser = (...a: unknown[]) => (calls++, register(...a));
    expect(await ops.syncMevUsers('op')).toEqual({ registered: [], failed: ['a', 'b', 'c'] });
    expect(calls).toBe(1);
  });

  it('nothing to send: never registered, back at work, or a name someone else still works under', async () => {
    for (const person of [{ mevUserId: null, mevRegisteredAt: null }, { isActive: true }]) {
      const h = harness({ person });
      expect(await h.ops.removeFromMevWeb('op', 'u1')).toEqual({ status: 'none' });
      expect([h.sent, h.updates]).toEqual([[], []]);
    }
    const h = harness({ others: ['marie roy'] });
    expect(await h.ops.removeFromMevWeb('op', 'u1')).toEqual({ status: 'none' });
    expect(h.sent).toEqual([]);
    expect(h.updates).toEqual([{ mevRegisteredAt: null, mevUserId: null }]);
  });
});
