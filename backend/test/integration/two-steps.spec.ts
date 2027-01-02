/**
 * Two-step sign-in (src/auth/two-steps.ts), against the whole API and PostgreSQL: a stolen password opens nothing, a code is good
 * once, nobody guesses, and nobody stays outside.
 */
import { codeAt } from '../../src/auth/totp';
import { giveTemporaryPassword } from '../../src/cli/temporary-password';
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(120_000);

suite('two-step sign-in (database)', () => {
  let h: Harness;
  let b: Business;
  beforeAll(async () => { h = await Harness.start(); });
  afterAll(async () => { await h?.stop(); });
  beforeEach(async () => { b = await h.business(); });

  const step = () => Math.floor(Date.now() / 30_000);
  const login = (who: { username: string; password: string }, more: object = {}) => h.api('POST', '/auth/login', { username: who.username, password: who.password, ...more });
  const finish = (ticket: string, code: string, more: object = {}) => h.api('POST', '/auth/login/code', { ticket, code, ...more });
  const row = (id: string) => h.prisma.sEVUser.findUniqueOrThrow({ where: { id } });
  /** The codes that were used are forgotten: the test does not wait for the next thirty seconds. */
  const later = (id: string) => h.prisma.sEVUser.update({ where: { id }, data: { twoStepLast: null } });
  async function turnOn(who: { id: string; password: string; token: string }) {
    const started = await h.ok('POST', '/auth/two-steps', { currentPassword: who.password }, who.token);
    const secret = started.secret.replace(/ /g, '');
    const { recoveryCodes } = await h.ok('PUT', '/auth/two-steps', { ticket: started.ticket, code: codeAt(secret, step()) }, who.token);
    await later(who.id);
    return { secret, recoveryCodes: recoveryCodes as string[] };
  }

  it('turned on with a first code; then the password alone opens nothing', async () => {
    const me = b.admin;
    expect(await h.ok('GET', '/auth/two-steps', undefined, me.token)).toEqual({ since: null, recoveryCodesLeft: 0 });
    expect((await h.api('POST', '/auth/two-steps', { currentPassword: 'not it' }, me.token)).status).toBe(403);
    const started = await h.ok('POST', '/auth/two-steps', { currentPassword: me.password }, me.token);
    expect(started.qr).toMatch(/^data:image\/png;base64,/);
    const secret = started.secret.replace(/ /g, '');
    // Read, but not proved: nothing has changed.
    expect((await row(me.id)).twoStepSecretEnc).toBeNull();
    const wrong = await h.api('PUT', '/auth/two-steps', { ticket: started.ticket, code: codeAt(secret, step() + 50) }, me.token);
    expect([wrong.status, wrong.body.error]).toEqual([403, 'code_wrong']);
    const other = await h.business();
    expect((await h.api('PUT', '/auth/two-steps', { ticket: started.ticket, code: codeAt(secret, step()) }, other.admin.token)).body.error).toBe('code_expired');
    const used = codeAt(secret, step());
    const on = await h.ok('PUT', '/auth/two-steps', { ticket: started.ticket, code: used }, me.token);
    expect(on.recoveryCodes).toHaveLength(10);
    expect(new Set(on.recoveryCodes).size).toBe(10);

    const kept = await row(me.id);
    expect(kept.twoStepSecretEnc).not.toContain(secret);
    for (const code of on.recoveryCodes) expect(JSON.stringify(kept)).not.toContain(code.replace('-', ''));
    expect((await h.ok('GET', '/auth/me', undefined, me.token)).twoSteps).toBe(true); // the open session stays

    const first = (await login(me)).body;
    expect(Object.keys(first).sort()).toEqual(['ticket', 'twoSteps']);
    for (const path of ['/auth/me', '/operators/me', '/transactions/search']) expect([path, (await h.api('GET', path, undefined, first.ticket)).status]).toEqual([path, 401]);
    expect((await finish(first.ticket, used)).body.error).toBe('code_wrong'); // the code that turned it on is used
    await later(me.id);
    const code = codeAt(secret, step());
    const open = await finish(first.ticket, `${code.slice(0, 3)} ${code.slice(3)}`);
    expect([open.status, open.body.user.username, open.body.user.twoSteps]).toEqual([200, me.username, true]);
    expect((await h.api('GET', '/operators/me', undefined, open.body.accessToken)).status).toBe(200);
    const again = (await login(me)).body;
    expect((await finish(again.ticket, code)).body.error).toBe('code_wrong'); // seen over a shoulder: no
    expect((await login({ ...me, password: 'not it' })).body.ticket).toBeUndefined();
  });

  it('nobody guesses: tries that are sent together are counted one by one, then it is one every fifteen minutes', async () => {
    const me = b.admin;
    const { secret, recoveryCodes } = await turnOn(me);
    const { ticket } = (await login(me)).body;
    const wrong = codeAt(secret, step() + 99);
    const failed = () => h.prisma.auditLog.count({ where: { userId: me.id, eventType: 'AUTH_LOGIN_FAILED' } });
    const answers = await Promise.all(Array.from({ length: 30 }, () => finish(ticket, wrong)));
    expect(answers.filter((a) => a.body.error !== 'code_wrong').every((a) => a.status === 403 && a.body.error === 'code_blocked')).toBe(true);
    expect([(await row(me.id)).twoStepFailures, await failed()]).toEqual([5, 5]); // five were looked at, the others were not
    expect((await finish(ticket, codeAt(secret, step()))).body.error).toBe('code_blocked'); // even the right one
    await h.prisma.sEVUser.update({ where: { id: me.id }, data: { twoStepFailedAt: new Date(Date.now() - 15 * 60_000 - 1000) } });
    expect((await finish(ticket, wrong)).body.error).toBe('code_blocked');
    expect([(await finish(ticket, codeAt(secret, step()))).body.error, await failed()]).toEqual(['code_blocked', 6]); // one try, and wait again
    // The person is not held hostage by someone who tries: a recovery code still opens, and clears the count.
    expect((await finish(ticket, recoveryCodes[0])).status).toBe(200);
    expect((await finish((await login(me)).body.ticket, codeAt(secret, step()))).status).toBe(200);
    // One after the other: the fifth says that it was the last.
    const { ticket: another } = (await login(me)).body;
    const said: string[] = [];
    for (let i = 0; i < 5; i++) said.push((await finish(another, wrong)).body.error);
    expect(said).toEqual(['code_wrong', 'code_wrong', 'code_wrong', 'code_wrong', 'code_blocked']);
  });

  it('a recovery code is good once; new ones replace them all', async () => {
    const me = b.admin;
    const { recoveryCodes } = await turnOn(me);
    const { ticket } = (await login(me)).body;
    const same = await Promise.all([1, 2, 3].map(() => finish(ticket, recoveryCodes[3].toUpperCase().replace('-', ' '))));
    expect(same.map((a) => [a.status, a.body.error]).sort()).toEqual([[200, undefined], [401, 'recovery_wrong'], [401, 'recovery_wrong']]);
    expect(await h.ok('GET', '/auth/two-steps', undefined, me.token)).toMatchObject({ recoveryCodesLeft: 9 });
    expect((await h.api('POST', '/auth/two-steps/codes', { currentPassword: 'not it' }, me.token)).status).toBe(403);
    const { recoveryCodes: fresh } = await h.ok('POST', '/auth/two-steps/codes', { currentPassword: me.password }, me.token);
    expect((await finish(ticket, recoveryCodes[4])).status).toBe(401);
    expect((await finish(ticket, fresh[4])).status).toBe(200);
    // Those of someone else open nothing.
    const other = await h.business();
    await turnOn(other.admin);
    expect((await finish((await login(other.admin)).body.ticket, fresh[5])).status).toBe(401);
  });

  it('a browser that is trusted: until the password or the two steps change', async () => {
    const me = b.admin;
    const { secret } = await turnOn(me);
    const enter = async (remember: boolean) => { await later(me.id); return (await finish((await login(me)).body.ticket, codeAt(secret, step()), { remember })).body; };
    expect((await enter(false)).trusted).toBeUndefined();
    const { trusted } = await enter(true);
    expect((await login(me, { trusted })).body.accessToken).toBeTruthy();
    expect((await login({ ...me, password: 'not it' }, { trusted })).status).toBe(401); // it replaces the code, never the password
    expect((await h.api('GET', '/auth/me', undefined, trusted)).status).toBe(401);
    const other = await h.staff(b, 'ADMIN');
    await turnOn(other);
    expect((await login(other, { trusted })).body.twoSteps).toBe(true); // given to someone else
    for (const nonsense of ['x', `${trusted}x`, me.token]) expect((await login(me, { trusted: nonsense })).body.twoSteps).toBe(true);
    const changed = await h.ok('PUT', '/auth/password', { currentPassword: me.password, newPassword: `${me.password}-2` }, me.token);
    expect((await login({ ...me, password: `${me.password}-2` }, { trusted })).body.twoSteps).toBe(true);
    // A ticket of the old password is no good either.
    const old = (await login({ ...me, password: `${me.password}-2` })).body.ticket;
    await h.ok('PUT', '/auth/password', { currentPassword: `${me.password}-2`, newPassword: `${me.password}-3` }, changed.accessToken);
    expect((await finish(old, codeAt(secret, step()))).body.error).toBe('code_expired');
  });

  it('nobody stays outside: turned off with the password, by a temporary password, or from the server', async () => {
    const me = b.admin;
    await turnOn(me);
    expect((await h.api('POST', '/auth/two-steps/off', { currentPassword: 'not it' }, me.token)).status).toBe(403);
    await h.ok('POST', '/auth/two-steps/off', { currentPassword: me.password }, me.token);
    expect((await login(me)).body.accessToken).toBeTruthy();
    expect(await h.ok('GET', '/auth/two-steps', undefined, me.token)).toEqual({ since: null, recoveryCodesLeft: 0 });

    const cashier = await h.staff(b);
    await turnOn(cashier);
    expect((await h.ok('GET', '/operators/users', undefined, me.token)).find((u: any) => u.id === cashier.id).twoSteps).toBe(true);
    await h.ok('PUT', `/operators/users/${cashier.id}/password`, { password: 'Un-mot-de-passe-9' }, me.token);
    expect((await login({ ...cashier, password: 'Un-mot-de-passe-9' })).body.user).toMatchObject({ mustChangePassword: true });
    expect(await row(cashier.id)).toMatchObject({ twoStepSecretEnc: null, twoStepSince: null, recoveryCodes: [] });

    await turnOn(me);
    const temporary = await giveTemporaryPassword(h.prisma as any, me.username);
    expect((await login({ ...me, password: temporary })).body.accessToken).toBeTruthy();

    const actions = (await h.prisma.auditLog.findMany({ where: { operatorId: b.operatorId, eventType: 'SETTINGS_CHANGED' } })).map((a) => (a.metadata as any)?.action);
    expect(actions).toEqual(expect.arrayContaining(['twoStepsOn', 'twoStepsOff', 'passwordReset']));
  });
});
