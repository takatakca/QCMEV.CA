/** How far a new restaurant has come (src/operators/first-steps.ts): each step is what is really there, and the first sale ends it. */
import { randomInt } from 'crypto';
import { Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(120_000);

suite('the first steps of a restaurant (database + local simulator)', () => {
  let h: Harness;
  beforeAll(async () => { h = await Harness.start(); });
  afterAll(async () => { await h?.stop(); });

  it('one after the other, in any order, until the first real sale', async () => {
    const neq = String(randomInt(1_000_000_000, 9_999_999_999));
    const admin = { username: `neuf-${neq}`, password: `Adm-${neq}-essai` };
    await h.ok('POST', '/operators/register', { name: 'Tout neuf', neq, noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001', adminUsername: admin.username, adminPassword: admin.password, adminFirstName: 'Ada', adminLastName: 'Essai' });
    const { accessToken: token, user } = await h.ok('POST', '/auth/login', admin);
    const b = { operatorId: user.operatorId, name: 'Tout neuf', admin: { ...admin, id: user.id, token } } as any;
    const steps = () => h.ok('GET', '/operators/first-steps', undefined, token);
    expect(await steps()).toEqual({ done: false, address: false, menu: false, team: false, training: false });

    await h.ok('POST', '/menu', { items: [{ name: 'Poutine', unitPriceCents: 1299 }] }, token);
    expect(await steps()).toMatchObject({ menu: true, address: false });
    const device = await h.certifiedDevice(b);
    expect((await steps()).address).toBe(false);
    await h.ok('PUT', '/operators/me', { address: '1 rue Exemple', city: 'Montréal', postalCode: 'H2X 1Y4' }, token);
    expect((await steps()).address).toBe(true);
    const cashier = await h.staff(b);
    expect((await steps()).team).toBe(true);
    await h.ok('POST', `/operators/users/${cashier.id}/remove-access`, {}, token);
    expect((await steps()).team).toBe(false);

    const sell = (training: boolean) => h.ok('POST', '/transactions', { deviceId: device, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 1299, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP', training }, token);
    await sell(true);
    expect(await steps()).toMatchObject({ training: true, done: false });
    await sell(false);
    expect((await steps()).done).toBe(true);
  });

  it('devices that each have their own address need no other; only for managers, each for theirs', async () => {
    const b = await h.business();
    const other = await h.business();
    await h.prisma.operator.update({ where: { id: b.operatorId }, data: { address: null } });
    const steps = (token = b.admin.token) => h.api('GET', '/operators/first-steps', undefined, token);
    expect((await steps()).body.address).toBe(false);
    const device = await h.certifiedDevice(b);
    await h.prisma.device.update({ where: { id: device }, data: { address: '2 rue Exemple', city: 'Laval', postalCode: 'H7A 0A1' } });
    expect((await steps()).body.address).toBe(true);
    const second = await h.certifiedDevice(b);
    expect((await steps()).body.address).toBe(false);
    await h.prisma.device.update({ where: { id: second }, data: { foodTruck: true } });
    expect((await steps()).body.address).toBe(true);

    await h.sell(b.admin.token, device);
    expect([(await steps()).body.done, (await steps(other.admin.token)).body.done]).toEqual([true, false]);
    const [cashier, manager] = [await h.staff(b), await h.staff(b, 'MANAGER')];
    expect([(await steps(cashier.token)).status, (await steps(manager.token)).status, (await steps('')).status]).toEqual([403, 200, 401]);
    await h.prisma.operator.update({ where: { id: other.operatorId }, data: { closedAt: new Date() } });
    expect((await steps(other.admin.token)).body.done).toBe(true);
  });
});
