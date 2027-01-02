/**
 * GET /api/operators/mev-status (src/operators/mev-status.ts), on PostgreSQL and the local simulator. « was: » names a
 * defect of the dashboard reproduced before this endpoint was rewritten.
 */
import { MevWebService } from '../../src/mev-web/mev-web.service';
import { Business, Harness, PLACEHOLDER, RUN_DB, hex } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(60_000);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

suite('what the dashboard is told (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  beforeAll(async () => {
    h = await Harness.start();
  });
  afterAll(async () => {
    await h?.stop();
  });
  beforeEach(async () => {
    b = await h.business();
  });
  const status = (token = b.admin.token) => h.ok('GET', '/operators/mev-status', undefined, token);
  const codes = async (token?: string) => (await status(token)).attention.map((a: any) => `${a.level} ${a.code}`);
  const expires = (deviceId: string, at: Date) => h.prisma.certificate.updateMany({ where: { deviceId, type: 'SEV', isActive: true }, data: { validUntil: at } });
  const addDevice = (extra: Record<string, string> = {}) => h.ok('POST', '/devices', { serialNumber: `SN-${hex(4)}`, name: 'Bar', ...extra }, b.admin.token);
  const sold = async (deviceId: string) => {
    const r = await h.sell(b.admin.token, deviceId);
    expect(r.status).toBe(201);
    return r.body;
  };
  const signedAgo = (id: string, ms: number) => h.prisma.transaction.update({ where: { id }, data: { createdAt: new Date(Date.now() - ms) } });

  it('says « ready » exactly when a sale goes through, from the first device to a working one (was: « active » as soon as a certificate existed)', async () => {
    expect(await codes()).toEqual(['warning noDevice']);
    const { id } = await addDevice();
    /** The state of the device, and what a real sale answers. */
    const reality = async () => {
      const [{ devices, attention }, sale] = [await status(), await h.sell(b.admin.token, id)];
      expect(attention.every((a: any) => a.code === 'noDevice' || !a.device || a.device.id === id)).toBe(true);
      return [devices[0].state, sale.status, attention.map((a: any) => a.code).join()];
    };
    expect(await reality()).toEqual(['incomplete', 423, 'deviceIncomplete']);
    await h.ok('PUT', `/devices/${id}`, { fileNumber: PLACEHOLDER.file }, b.admin.token);
    expect(await reality()).toEqual(['incomplete', 423, 'deviceIncomplete']); // the authorization code is still missing
    await h.ok('PUT', `/devices/${id}`, { authorizationCode: PLACEHOLDER.auth }, b.admin.token);
    expect(await reality()).toEqual(['noCertificate', 423, 'certificateMissing']);
    await h.ok('POST', `/devices/${id}/certificate`, {}, b.admin.token);
    expect(await reality()).toEqual(['ready', 201, '']);
    const { validUntil } = await h.prisma.certificate.findFirstOrThrow({ where: { deviceId: id, type: 'SEV', isActive: true } });
    await expires(id, new Date(Date.now() - 1_000));
    expect(await reality()).toEqual(['certificateExpired', 423, 'certificateExpired']);
    await expires(id, validUntil as Date);
    await h.prisma.operator.update({ where: { id: b.operatorId }, data: { environment: 'DEV' } });
    expect(await reality()).toEqual(['wrongEnvironment', 423, 'wrongEnvironment']);
    await h.prisma.operator.update({ where: { id: b.operatorId }, data: { environment: 'SIMULATOR' } });
    await h.prisma.certificate.updateMany({ where: { deviceId: id, type: 'MEV_WEB' }, data: { isActive: false } });
    expect(await reality()).toEqual(['noCertificate', 423, 'certificateMissing']); // it encrypts the QR code
    await h.prisma.certificate.updateMany({ where: { deviceId: id, type: 'MEV_WEB' }, data: { isActive: true } });
    await h.ok('PUT', `/devices/${id}`, { isActive: false }, b.admin.token);
    expect(await reality()).toEqual(['inactive', 423, 'noDevice']);
  });

  it('each device has its own certificate date (was: one date for all, and the wrong one)', async () => {
    const [first, second] = [await h.certifiedDevice(b), await h.certifiedDevice(b)];
    await expires(first, new Date('2030-03-04T12:00:00Z')); // a Monday
    await expires(second, new Date('2030-12-06T12:00:00Z')); // a Friday: « Fri » sorts before « Mon »
    expect((await status()).devices.map((d: any) => d.certificateValidUntil)).toEqual(['2030-03-04T12:00:00.000Z', '2030-12-06T12:00:00.000Z']);
    expect(await codes()).toEqual([]);
    // 30 days before the expiry, the nightly job renews it. Two nights later someone is told; three days before, it is urgent.
    await expires(second, new Date(Date.now() + 29 * DAY));
    expect(await codes()).toEqual([]);
    await expires(second, new Date(Date.now() + 27 * DAY));
    expect((await status()).attention).toEqual([expect.objectContaining({ code: 'certificateExpiring', level: 'warning', device: { id: second, name: 'Caisse' } })]);
    await expires(second, new Date(Date.now() + 2 * DAY));
    expect(await codes()).toEqual(['critical certificateExpiring']);
  });

  it('a waiting sale comes with its 48-hour limit, and presses at 6, 24 and 48 hours (was: a bare number)', async () => {
    const device = await h.certifiedDevice(b);
    await h.mevDown(true);
    const sale = await sold(device);
    const { createdAt } = await h.prisma.transaction.findUniqueOrThrow({ where: { id: sale.id } });
    expect(await status()).toMatchObject({ waiting: { count: 1, deadline: new Date(createdAt.getTime() + 48 * HOUR).toISOString() }, attention: [], devices: [{ state: 'ready', waiting: 1, offlineMode: true }], mevReachable: false });
    for (const [hours, expected] of [[5.9, []], [6.1, ['warning salesWaiting']], [24.1, ['critical salesWaiting']], [47.9, ['critical salesWaiting']], [48.1, ['critical salesOverdue']]] as const) {
      await signedAgo(sale.id, hours * HOUR);
      expect(await codes()).toEqual(expected);
    }
    const [late] = (await status()).attention;
    expect(late).toMatchObject({ count: 1, device: { id: device } });
    expect(new Date(late.at).getTime()).toBeLessThan(Date.now());
    await h.mevDown(false);
    await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token);
    expect(await status()).toMatchObject({ waiting: { count: 0, deadline: null }, attention: [], mevReachable: true });
  });

  it('a device put aside still has its waiting sales shown', async () => {
    const device = await h.certifiedDevice(b);
    await h.mevDown(true);
    const sale = await sold(device);
    await h.mevDown(false);
    await signedAgo(sale.id, 30 * HOUR);
    await h.ok('PUT', `/devices/${device}`, { isActive: false }, b.admin.token);
    expect(await codes()).toEqual(['critical salesWaiting', 'warning noDevice']);
  });

  it('a sale refused by MEV-WEB is shown until it is settled, and is urgent while it is the last answer (was: gone after 30 days, settled or not)', async () => {
    const device = await h.certifiedDevice(b);
    const sale = await sold(device);
    await h.prisma.transaction.update({ where: { id: sale.id }, data: { mevStatus: 'REJECTED' } });
    expect((await status()).attention).toEqual([expect.objectContaining({ code: 'lastSaleRefused', level: 'critical', count: 1, device: { id: device, name: 'Caisse' } })]);
    await sold(device);
    expect(await codes()).toEqual(['warning salesRefused']);
    await signedAgo(sale.id, 400 * DAY);
    expect(await codes()).toEqual(['warning salesRefused']);
    expect((await h.ok('GET', '/operators/me/closure', undefined, b.admin.token)).rejectedTransactions).toBe(1);
    await h.ok('POST', `/transactions/${sale.id}/settle`, { how: 'NOTHING_TO_SEND' }, b.admin.token);
    expect(await codes()).toEqual([]);
    expect((await h.ok('GET', '/operators/me/closure', undefined, b.admin.token)).rejectedTransactions).toBe(0);
  });

  it('after a batch, someone looks for its errors in « Mon dossier », the only place that shows them', async () => {
    const device = await h.certifiedDevice(b);
    const cashier = await h.staff(b);
    const outage = async (sales: number) => {
      await h.mevDown(true);
      for (let i = 0; i < sales; i++) await sold(device);
      await h.mevDown(false);
      await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token);
    };
    const checked = (at: unknown, token = b.admin.token) => h.api('POST', '/operators/mev-status/batches-checked', { at }, token);
    await outage(1);
    expect(await codes()).toEqual([]); // alone, its answer came with it
    await outage(2);
    const [todo] = (await status()).attention;
    expect(todo).toMatchObject({ code: 'batchToCheck', level: 'warning' });
    expect((await checked(todo.at, cashier.token)).status).toBe(403);
    for (const at of ['yesterday', undefined, new Date(Date.now() + DAY).toISOString()]) expect((await checked(at)).status).toBe(400);
    expect(await codes()).toEqual(['warning batchToCheck']);
    await outage(3);
    expect((await checked(todo.at)).status).toBe(204); // the one that was on the screen, not the one sent since
    expect(await codes()).toEqual(['warning batchToCheck']);
    const [latest] = (await status()).attention;
    expect((await checked(latest.at)).status).toBe(204);
    expect((await checked(todo.at)).status).toBe(204); // another screen, late: nothing goes back
    expect(await codes()).toEqual([]);
    const log = await h.ok('GET', '/operators/audit?take=50', undefined, b.admin.token);
    expect(log.entries.filter((e: any) => e.action === 'batchesChecked')).toHaveLength(2);
  });

  it('without an outage each sale is sent alone, and its errors come back with its answer (was: two sales of the same moment left as a batch)', async () => {
    const device = await h.certifiedDevice(b);
    const sending = jest.spyOn(h.app.get(MevWebService), 'sendTransactions');
    sending.mockRejectedValueOnce(new Error('the server was stopped before sending'));
    expect((await h.sell(b.admin.token, device)).status).toBe(500); // signed, and still waiting when the next one comes
    await Promise.all([sold(device), sold(device), sold(device)]);
    expect(sending.mock.calls.map(([, , trans]) => trans.map((t) => t.noTrans).join())).toEqual(['1', '1', '2', '3', '4']);
    sending.mockRestore();
    expect(await h.prisma.transaction.count({ where: { deviceId: device, mevStatus: 'ACCEPTED' } })).toBe(4);
    expect(await codes()).toEqual([]);
  });

  it('someone who is not registered with MEV-WEB cannot invoice: counted, and told to that person', async () => {
    await h.certifiedDevice(b);
    const [cashier, other] = [await h.staff(b), await h.staff(b)];
    expect(await codes()).toEqual([]);
    await h.prisma.sEVUser.update({ where: { id: cashier.id }, data: { mevRegisteredAt: null } });
    expect((await status(cashier.token)).attention).toEqual([{ code: 'peopleNotRegistered', level: 'warning', count: 1, you: true }]);
    expect((await status(other.token)).attention).toEqual([{ code: 'peopleNotRegistered', level: 'warning', count: 1, you: false }]);
    await h.prisma.sEVUser.update({ where: { id: cashier.id }, data: { isActive: false } });
    expect(await codes()).toEqual([]);
  });

  it('only the business of the person who asks, and never an identity value', async () => {
    const other = await h.business();
    const theirs = await h.certifiedDevice(other);
    await expires(theirs, new Date(Date.now() - DAY));
    const mine = await h.certifiedDevice(b);
    const answer = await status();
    expect(answer.devices.map((d: any) => d.id)).toEqual([mine]);
    expect(answer.attention).toEqual([]);
    for (const secret of [PLACEHOLDER.file, PLACEHOLDER.auth, PLACEHOLDER.noTPS, PLACEHOLDER.noTVQ, 'fileNumber', 'authorizationCode']) expect(JSON.stringify(answer)).not.toContain(secret);
    expect((await h.api('GET', '/operators/mev-status')).status).toBe(401);
  });

  it('a closed business has nothing left to do', async () => {
    await addDevice();
    await h.ok('POST', '/operators/me/close', { password: b.admin.password, confirm: b.name }, b.admin.token);
    expect(await status()).toMatchObject({ closed: true, attention: [] });
  });
});
