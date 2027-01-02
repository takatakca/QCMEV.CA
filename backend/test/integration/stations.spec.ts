/**
 * « Qui sert ? » (src/auth/stations.ts), against the whole API, PostgreSQL and the local simulator: a shared browser, a PIN for each
 * person, sales under the right name, what a PIN does not open, and everything that ends a session opened with one.
 */
import { giveTemporaryPassword } from '../../src/cli/temporary-password';
import { Business, Harness, hex, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(60_000);

suite('several people on one tablet (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let station: { id: string; secret: string };
  beforeAll(async () => {
    h = await Harness.start({ QCMEV_RATE_LIMIT_PER_SECOND: '100', QCMEV_RATE_LIMIT_PER_MINUTE: '40' });
  });
  afterAll(async () => {
    await h?.stop();
  });
  beforeEach(async () => {
    b = await h.business();
    station = await h.ok('POST', '/stations', { name: 'Tablette du bar' }, b.admin.token);
  });

  type Person = Awaited<ReturnType<Harness['staff']>>;
  const choose = (who: { token: string; password: string }, pin: string) => h.ok('PUT', '/auth/pin', { currentPassword: who.password, pin }, who.token);
  const person = async (firstName: string, pin: string, role: 'ADMIN' | 'MANAGER' | 'CASHIER' = 'CASHIER', lastName?: string): Promise<Person & { pin: string }> => {
    const who = { ...(await h.staff(b, role, firstName, lastName)), pin };
    await choose(who, pin);
    return who;
  };
  const at = (secret = station.secret) => ({ 'X-Qcmev-Station': secret });
  const here = (secret?: string) => h.api('GET', '/stations/here', undefined, '', undefined, at(secret));
  const enter = (who: { id: string }, pin: string, secret?: string, ip?: string) => h.api('POST', '/stations/sign-in', { userId: who.id, pin }, '', ip, at(secret));
  const me = (token: string) => h.api('GET', '/auth/me', undefined, token);
  const log = async () => (await h.ok('GET', '/operators/audit?take=100', undefined, b.admin.token)).entries;

  it('one touches one\'s name and types a PIN; each sale leaves under the name of the one who makes it', async () => {
    const device = await h.certifiedDevice(b);
    const [marie, jean] = [await person('Marie', '2580'), await person('Jean', '735192')];
    await h.staff(b, 'CASHIER', 'Sans NIP');
    const shown = (await here()).body;
    expect(shown).toEqual({ name: 'Tablette du bar', lockMinutes: 5, people: [{ id: jean.id, name: 'Jean', digits: 6, blocked: false }, { id: marie.id, name: 'Marie', digits: 4, blocked: false }] });
    for (const who of [marie, jean]) {
      const r = await enter(who, who.pin);
      expect([r.status, r.body.user]).toMatchObject([200, { id: who.id, role: 'CASHIER', byPin: true, hasPin: true, stations: true }]);
      const sale = await h.sell(r.body.accessToken, device);
      expect(sale.body.mevStatus).toBe('ACCEPTED');
      const row = await h.prisma.transaction.findUniqueOrThrow({ where: { id: sale.body.id } });
      expect([row.userId, (row.requestJson as any).nomUtil]).toEqual([who.id, who.fullName]);
    }
    // Again the same day: nothing more in the log, which would only speak of that.
    await enter(marie, marie.pin);
    expect((await log()).filter((e: any) => /with a PIN/.test(e.description))).toHaveLength(0); // both had signed in today already, with their password
    expect((await h.ok('GET', '/stations', undefined, b.admin.token))[0].lastUsedAt).not.toBeNull();
  });

  it('nothing opens without the browser: no secret, a wrong one, the one of another business', async () => {
    const marie = await person('Marie', '2580');
    const other = await h.business();
    const theirs = await h.ok('POST', '/stations', { name: 'Ailleurs' }, other.admin.token);
    for (const secret of ['', 'x'.repeat(43), station.id]) {
      expect([secret, (await here(secret)).status, (await enter(marie, marie.pin, secret)).body.error]).toEqual([secret, 404, 'station_unknown']);
    }
    expect((await here(theirs.secret)).body.people).toEqual([]);
    expect(await enter(marie, marie.pin, theirs.secret)).toMatchObject({ status: 401, body: { error: 'pin_wrong' } });
    expect((await h.login(marie.username, marie.pin)).status).toBe(401); // a PIN is not a password
    expect(JSON.stringify(await h.ok('GET', '/stations', undefined, b.admin.token))).not.toContain(station.secret);
    const row = await h.prisma.station.findUniqueOrThrow({ where: { id: station.id } });
    expect(JSON.stringify(row)).not.toContain(station.secret);
  });

  it('two people of the same name can be told apart, without more than that', async () => {
    await person('Marie', '2580', 'CASHIER', 'Roy');
    await person('marie', '3691', 'CASHIER', 'Tremblay');
    await person('Ali', '1472', 'CASHIER', 'Secret');
    const { people } = (await here()).body;
    expect(people.map((p: any) => p.name).sort()).toEqual(['Ali', 'Marie R.', 'marie T.'].sort());
    expect(JSON.stringify(people)).not.toMatch(/Secret|Tremblay|cashier-/);
  });

  it('five wrong PINs, even all at once: the password is needed, and it gives the PIN back', async () => {
    const [marie, jean] = [await person('Marie', '2580'), await person('Jean', '735192')];
    const first = await enter(marie, '2581');
    expect(first).toMatchObject({ status: 401, body: { error: 'pin_wrong', left: 4 } });
    const many = await Promise.all(Array.from({ length: 12 }, (_, i) => enter(marie, String(3000 + i))));
    expect([many.filter((r) => r.status === 401).length, many.filter((r) => r.body.error === 'pin_blocked').length]).toEqual([4, 8]);
    expect(await enter(marie, marie.pin)).toMatchObject({ status: 403, body: { error: 'pin_blocked' } });
    expect((await here()).body.people.map((p: any) => p.blocked)).toEqual([false, true]);
    expect((await enter(jean, jean.pin)).status).toBe(200); // the others go on working
    expect((await log()).filter((e: any) => e.eventType === 'AUTH_LOGIN_FAILED')).toHaveLength(5);
    expect((await h.login(marie.username, marie.password)).status).toBe(200);
    expect((await enter(marie, marie.pin)).status).toBe(200);
    // A good one starts the count again.
    for (const pin of ['2581', '2582']) await enter(marie, pin);
    await enter(marie, marie.pin);
    expect((await enter(marie, '2583')).body.left).toBe(4);
  });

  it('with a PIN, an admin has the rights of a manager; their password still opens everything', async () => {
    const [boss, marie] = [b.admin, await h.staff(b)];
    await choose(boss, '8024');
    const opened = (await enter(boss, '8024')).body;
    expect(opened.user).toMatchObject({ role: 'MANAGER', byPin: true });
    expect((await me(opened.accessToken)).body).toMatchObject({ role: 'MANAGER', byPin: true });
    for (const [method, path, body] of [['POST', '/operators/users', { username: `x-${hex(4)}`, password: `Pwd-${hex(10)}`, firstName: 'X' }], ['PUT', `/operators/users/${marie.id}/role`, { role: 'ADMIN' }], ['POST', `/operators/users/${marie.id}/remove-access`, {}], ['POST', '/operators/me/close', { password: boss.password, confirm: b.name }]] as const) {
      expect([path, (await h.api(method, path, body, opened.accessToken)).status]).toEqual([path, 403]);
    }
    expect((await h.api('GET', '/operators/users', undefined, opened.accessToken)).status).toBe(200);
    expect((await me((await h.login(boss.username, boss.password)).body.accessToken)).body).toMatchObject({ role: 'ADMIN', hasPin: true });
  });

  it('a session opened with a PIN ends with the PIN, the password, the station, the access; the others go on', async () => {
    const marie = await person('Marie', '2580');
    const open = async (pin = '2580') => (await enter(marie, pin)).body.accessToken as string;
    const alive = async (token: string) => (await me(token)).status === 200;

    let token = await open();
    const again = await choose(marie, '1593'); // from a computer, with the password
    expect([await alive(token), await alive(marie.token), (await enter(marie, '2580')).status]).toEqual([false, true, 401]);
    expect(again.user.byPin).toBeUndefined();

    token = await open('1593');
    const changed = await h.ok('PUT', '/auth/pin', { currentPassword: marie.password, pin: '2580' }, token); // from the tablet itself
    expect([await alive(token), await alive(changed.accessToken), changed.user.byPin]).toEqual([false, true, true]);

    token = await open();
    expect((await h.api('DELETE', '/auth/pin', undefined, marie.token)).status).toBe(204);
    expect([await alive(token), await alive(marie.token), (await here()).body.people]).toEqual([false, true, []]);

    await choose(marie, '2580');
    token = await open();
    const fresh = await h.ok('PUT', '/auth/password', { currentPassword: marie.password, newPassword: `Autre-${hex(8)}` }, marie.token);
    expect([await alive(token), await alive(fresh.accessToken)]).toEqual([false, true]);

    token = await open();
    expect((await h.api('DELETE', `/stations/${station.id}`, undefined, b.admin.token)).status).toBe(204);
    expect([await alive(token), await alive(fresh.accessToken), (await here()).status, (await enter(marie, '2580')).status]).toEqual([false, true, 404, 404]);
    expect((await h.api('DELETE', `/stations/${station.id}`, undefined, b.admin.token)).status).toBe(404);

    station = await h.ok('POST', '/stations', { name: 'Une autre' }, b.admin.token);
    token = await open();
    await h.ok('POST', `/operators/users/${marie.id}/remove-access`, {}, b.admin.token);
    expect([await alive(token), (await here()).body.people, (await enter(marie, '2580')).status]).toEqual([false, [], 401]);
  });

  it('a temporary password takes the PIN away: from an admin, or from the server', async () => {
    const [marie, jean] = [await person('Marie', '2580'), await person('Jean', '735192')];
    await h.ok('PUT', `/operators/users/${marie.id}/password`, { password: `Tmp-${hex(10)}` }, b.admin.token);
    await giveTemporaryPassword(h.prisma as any, jean.username);
    expect([(await enter(marie, marie.pin)).status, (await enter(jean, jean.pin)).status, (await here()).body.people]).toEqual([401, 401, []]);
    expect(await h.prisma.sEVUser.count({ where: { operatorId: b.operatorId, pinHash: { not: null } } })).toBe(0);
  });

  it('choosing a PIN asks for the password, and refuses the obvious ones', async () => {
    const marie = await h.staff(b);
    const ask = (body: object) => h.api('PUT', '/auth/pin', body, marie.token);
    expect(await ask({ currentPassword: 'pas-le-bon-mot-de-passe', pin: '2580' })).toMatchObject({ status: 403, body: { error: 'wrong_password' } });
    for (const pin of ['1234', '0000', '87654321']) expect(await ask({ currentPassword: marie.password, pin })).toMatchObject({ status: 400, body: { error: 'pin_obvious' } });
    for (const pin of ['123', '123456789', '12a4', 1234, null]) expect([pin, (await ask({ currentPassword: marie.password, pin })).status]).toEqual([pin, 400]);
    expect((await me(marie.token)).body.hasPin).toBe(false);
    await ask({ currentPassword: marie.password, pin: '2580' });
    const row = await h.prisma.sEVUser.findUniqueOrThrow({ where: { id: marie.id } });
    expect([row.pinDigits, row.pinHash?.startsWith('$2')]).toEqual([4, true]);
    expect((await log()).map((e: any) => e.action)).toEqual(expect.arrayContaining(['pinChosen', 'stationAdded']));
    expect(JSON.stringify([await log(), await h.ok('GET', '/privacy/export', undefined, marie.token), await h.ok('GET', '/operators/users', undefined, b.admin.token)])).not.toMatch(/2580|\$2[aby]|pinHash/);
  });

  it('only a manager chooses the tablets of their own business', async () => {
    const [cashier, manager, other] = [await h.staff(b), await h.staff(b, 'MANAGER'), await h.business()];
    for (const [method, path, body] of [['POST', '/stations', { name: 'x' }], ['GET', '/stations', undefined], ['PUT', `/stations/${station.id}`, { name: 'x' }], ['DELETE', `/stations/${station.id}`, undefined]] as const) {
      expect([method, (await h.api(method, path, body, cashier.token)).status, (await h.api(method, path, body)).status]).toEqual([method, 403, 401]);
    }
    for (const method of ['PUT', 'DELETE'] as const) expect((await h.api(method, `/stations/${station.id}`, method === 'PUT' ? { name: 'x' } : undefined, other.admin.token)).status).toBe(404);
    expect(await h.ok('PUT', `/stations/${station.id}`, { name: 'Terrasse', lockMinutes: 1 }, manager.token)).toMatchObject({ name: 'Terrasse', lockMinutes: 1 });
    expect((await here()).body).toMatchObject({ name: 'Terrasse', lockMinutes: 1 });
    for (const body of [{ name: '' }, { name: 'x'.repeat(61) }, { lockMinutes: 3 }, { lockMinutes: -1 }]) expect([body, (await h.api('PUT', `/stations/${station.id}`, body, manager.token)).status]).toEqual([body, 400]);
  });

  it('the business closes its account: its tablets open nothing any more', async () => {
    const boss = b.admin;
    await choose(boss, '8024');
    const token = (await enter(boss, '8024')).body.accessToken;
    await h.ok('POST', '/operators/me/close', { password: boss.password, confirm: b.name }, boss.token);
    expect([(await here()).status, (await enter(boss, '8024')).status, (await me(token)).status, (await me(boss.token)).status]).toEqual([404, 404, 401, 200]);
  });

  it('a whole team behind one address: each person has their own limit, and sign-ins are counted for each name', async () => {
    const ip = '198.51.100.7';
    const team: Array<Awaited<ReturnType<typeof person>>> = [];
    for (const [i, name] of ['Ana', 'Bob', 'Chloé', 'Dan'].entries()) team.push(await person(name, `${2580 + i}`));
    // 35 requests each in the same minute, on the same route, from the same address: more than 40 in all.
    const answers = [];
    for (const who of team) for (let k = 0; k < 5; k++) answers.push(...(await Promise.all(Array.from({ length: 7 }, () => h.api('GET', '/auth/me', undefined, who.token, ip)))));
    expect([answers.length, answers.filter((r) => r.status !== 200).length]).toEqual([140, 0]);
    // One person who goes too fast is the only one who waits.
    const fast = [];
    for (let k = 0; k < 3; k++) fast.push(...(await Promise.all(Array.from({ length: 7 }, () => h.api('GET', '/auth/me', undefined, team[0].token, ip)))));
    expect(fast.filter((r) => r.status === 429).length).toBeGreaterThan(0);
    expect((await h.api('GET', '/auth/me', undefined, team[1].token, '198.51.100.8')).status).toBe(200);
    // Without a session, and with a made-up token: the address counts.
    const anonymous = [];
    for (let k = 0; k < 9; k++) anonymous.push(...(await Promise.all(Array.from({ length: 5 }, (_, i) => h.api('GET', '/auth/me', undefined, `faux-${k}-${i}`, '198.51.100.9')))));
    expect(anonymous.filter((r) => r.status === 429).length).toBe(5);

    const signIns = [];
    for (const who of [...team, ...team, ...team, ...team]) signIns.push(await h.api('POST', '/auth/login', { username: who.username, password: who.password }, '', ip));
    expect(signIns.map((r) => r.status)).toEqual(signIns.map(() => 200)); // 16 in the same minute
    const guesses = [];
    for (let k = 0; k < 8; k++) guesses.push(await h.api('POST', '/auth/login', { username: team[0].username, password: `faux-${k}-aaaaaaaa` }, '', ip));
    expect(guesses.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 401, 429, 429]);
  });
});
