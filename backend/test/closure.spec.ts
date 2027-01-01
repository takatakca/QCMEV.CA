/** Closing accounts and retention: what needs no database. The rest, through the HTTP API on PostgreSQL, is in test/integration/closure.spec.ts. */
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { AuditEventType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AllowedWhenClosed, AllowTemporaryPassword, AuthService, AuthUser, JwtAuthGuard } from '../src/auth/auth';
import { parseArgs, UsageError } from '../src/cli/retention';
import { staffState } from '../src/operators/closure';
import { AUDIT_CLASS, MAX_MONTHS, applyRetention, assertPolicy, monthsBefore } from '../src/retention/retention';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('JwtAuthGuard: an account that is signed in may still be limited', () => {
  class Routes {
    plain() {}
    @AllowTemporaryPassword()
    @AllowedWhenClosed()
    password() {}
    @AllowedWhenClosed()
    reopen() {}
  }
  const guard = new JwtAuthGuard(new Reflector());
  const signedIn = jest.spyOn(AuthGuard('jwt').prototype as any, 'canActivate').mockResolvedValue(true);
  afterAll(() => signedIn.mockRestore());
  const ask = (user: Partial<AuthUser>, method: string, route: 'plain' | 'password' | 'reopen' = 'plain') =>
    guard.canActivate({ getHandler: () => Routes.prototype[route], getClass: () => Routes, switchToHttp: () => ({ getRequest: () => ({ method, user }) }) } as unknown as ExecutionContext);
  const refusal = (p: Promise<boolean>) => p.then(() => 'allowed', (e: unknown) => (e instanceof ForbiddenException ? (e.getResponse() as { error: string }).error : String(e)));

  it('is open to an ordinary account', async () => {
    for (const m of ['GET', 'POST', 'PUT', 'DELETE']) expect(await ask({}, m)).toBe(true);
  });
  it('a password chosen by an admin opens one route only, reading included', async () => {
    for (const m of ['GET', 'POST', 'PUT']) expect(await refusal(ask({ mustChangePassword: true }, m))).toBe('password_change_required');
    expect(await refusal(ask({ mustChangePassword: true }, 'POST', 'reopen'))).toBe('password_change_required');
    expect(await refusal(ask({ mustChangePassword: true }, 'PUT', 'password'))).toBe('allowed');
  });
  it('a closed business is read only', async () => {
    for (const m of ['GET', 'HEAD']) expect(await refusal(ask({ operatorClosed: true }, m))).toBe('allowed');
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(await refusal(ask({ operatorClosed: true }, m))).toBe('operator_closed');
    expect(await refusal(ask({ operatorClosed: true }, 'POST', 'reopen'))).toBe('allowed');
    expect(await refusal(ask({ operatorClosed: true, mustChangePassword: true }, 'GET'))).toBe('password_change_required');
  });
});

describe('passwords', () => {
  it('from 12 characters to the 72 bytes bcrypt reads, never cut short', async () => {
    await expect(AuthService.hash('onze-lettre')).rejects.toThrow('at least 12');
    await expect(AuthService.hash('a'.repeat(73))).rejects.toThrow('at most 72 bytes');
    await expect(AuthService.hash('é'.repeat(37))).rejects.toThrow('at most 72 bytes');
    await expect(AuthService.hash(undefined as unknown as string)).rejects.toThrow('at least 12');
    const longest = 'a'.repeat(72);
    const hash = await AuthService.hash(longest);
    expect(bcrypt.getRounds(hash)).toBe(12);
    expect(await bcrypt.compare(longest, hash)).toBe(true);
    expect(await bcrypt.compare('a'.repeat(71), hash)).toBe(false);
  });

  it('an unknown or inactive username costs one bcrypt comparison too (the time does not tell who exists)', async () => {
    const audit = { log: jest.fn() };
    const withUser = (user: unknown) => new AuthService({ sEVUser: { findUnique: async () => user } } as any, {} as any, audit as any);
    const passwordHash = await AuthService.hash('le-bon-mot-de-passe');
    for (const user of [null, { id: 'u', operatorId: 'o', isActive: false, passwordHash, operator: { closedAt: null } }, { id: 'u', operatorId: 'o', isActive: true, passwordHash: null, operator: { closedAt: null } }]) {
      const t0 = process.hrtime.bigint();
      await expect(withUser(user).login('quelqu-un', 'le-bon-mot-de-passe')).rejects.toThrow('Invalid credentials');
      expect(Number(process.hrtime.bigint() - t0) / 1e6).toBeGreaterThan(25); // cost 12 is far above; no comparison is under 2 ms
    }
    expect(audit.log).toHaveBeenCalledTimes(2); // nothing to attach an unknown username to
  });
});

describe('state of a staff account', () => {
  const at = new Date();
  it.each([
    [{ isActive: true, closedAt: null, erasedAt: null }, 'active'],
    [{ isActive: false, closedAt: null, erasedAt: null }, 'inactive'],
    [{ isActive: false, closedAt: at, erasedAt: null }, 'closed'],
    [{ isActive: false, closedAt: at, erasedAt: at }, 'erased'],
    [{ isActive: false, closedAt: null, erasedAt: at }, 'erased'], // erased with its closed business
  ])('%j → %s', (u, state) => expect(staffState(u as any)).toBe(state));
});

describe('retention: durations', () => {
  const day = (s: string) => new Date(`${s}T10:20:30.400Z`);
  it('is never early: the same day, or the last day of a shorter month', () => {
    const cases: Array<[string, number, string]> = [
      ['2027-01-01', 1, '2026-12-01'], ['2027-01-01', 12, '2026-01-01'], ['2027-03-31', 1, '2027-02-28'], ['2028-03-31', 1, '2028-02-29'],
      ['2028-02-29', 12, '2027-02-28'], ['2027-08-31', 2, '2027-06-30'], ['2027-01-31', 25, '2024-12-31'], ['2027-12-31', 600, '1977-12-31'],
    ];
    for (const [now, months, expected] of cases) expect([now, months, monthsBefore(day(now), months).toISOString()]).toEqual([now, months, day(expected).toISOString()]);
  });
  it('a later day never gives an earlier limit', () => {
    let previous = 0;
    for (let d = Date.UTC(2026, 11, 1, 12); d < Date.UTC(2029, 2, 2); d += 86_400_000) {
      const limit = monthsBefore(new Date(d), 7).getTime();
      expect(limit).toBeGreaterThanOrEqual(previous);
      previous = limit;
    }
  });
  it('only whole months, from 1 to the maximum', () => {
    for (const bad of [0, -1, 1.5, NaN, Infinity, MAX_MONTHS + 1]) expect(() => assertPolicy({ closedAccountMonths: bad })).toThrow('whole number of months');
    for (const good of [1, MAX_MONTHS, undefined]) expect(() => assertPolicy({ accessLogMonths: good })).not.toThrow();
  });
  it('refuses to apply without a duration, before touching the database', async () => {
    await expect(applyRetention(null as any, {})).rejects.toThrow('no duration given');
  });
  it('classifies every audit event; what documents a sale, a certificate or a transmission is a record', () => {
    expect(Object.keys(AUDIT_CLASS).sort()).toEqual(Object.values(AuditEventType).sort());
    expect(Object.entries(AUDIT_CLASS).filter(([, c]) => c !== 'record').map(([t]) => t).sort()).toEqual(['AUTH_LOGIN', 'AUTH_LOGIN_FAILED', 'SETTINGS_CHANGED']);
  });
});

describe('npm run retention: arguments', () => {
  it('no argument: no duration, a dry run', () => expect(parseArgs([])).toEqual({ policy: {}, apply: false }));
  it('durations, and --apply', () => {
    expect(parseArgs(['--closed-account-months=7'])).toEqual({ policy: { closedAccountMonths: 7 }, apply: false });
    expect(parseArgs(['--apply', '--access-log-months=9', '--closed-account-months=7'])).toEqual({ policy: { closedAccountMonths: 7, accessLogMonths: 9 }, apply: true });
  });
  it.each([
    [['--apply']], [['--closed-account-months']], [['--closed-account-months=']], [['--closed-account-months=0']], [['--closed-account-months=-3']], [['--closed-account-months=1.5']],
    [['--closed-account-months=12x']], [['--closed-account-months=9999']], [['--closed-account-months=7', '--closed-account-months=8']], [['--months=7']], [['--apply=yes']], [['--constructor=7']], [['7']],
  ])('refuses %j', (argv) => expect(() => parseArgs(argv)).toThrow(UsageError));
});
