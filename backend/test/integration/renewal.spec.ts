/**
 * Renewing a certificate without losing a sale (certificate-lifecycle.service.ts, certificate-lock.ts), on PostgreSQL and
 * through the HTTP API. « was: » names a defect reproduced before the fix: the waiting sale was refused, and with it
 * every later sale of the device (the chain of signatures was broken).
 */
import { CertificateLifecycleService } from '../../src/certificates/certificate-lifecycle.service';
import { CertificatesService } from '../../src/certificates/certificates.service';
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(120_000);
const HOUR = 3_600_000;

suite('renewing a certificate (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => {
    h = await Harness.start();
  });
  afterAll(async () => {
    await h?.stop();
  });
  beforeEach(async () => {
    b = await h.business();
    device = await h.certifiedDevice(b);
  });
  const simulator = (body: unknown) => h.ok('POST', '/mev-simulator/_control', body);
  const serial = async () => (await h.prisma.certificate.findFirstOrThrow({ where: { deviceId: device, type: 'SEV', isActive: true } })).serialNumber;
  const expiresIn = (ms: number) => h.prisma.certificate.updateMany({ where: { deviceId: device, type: 'SEV', isActive: true }, data: { validUntil: new Date(Date.now() + ms) } });
  const renew = () => h.api('POST', `/devices/${device}/certificate`, {}, b.admin.token);
  const nightly = () => h.app.get(CertificateLifecycleService).renewExpiringCertificates();
  const sell = async () => {
    const r = await h.sell(b.admin.token, device);
    expect(r.status).toBe(201);
    return r.body;
  };
  /** A sale signed while MEV-WEB was unreachable. */
  const waitingSale = async () => {
    await h.mevDown(true);
    try {
      const sale = await sell();
      expect(sale.mevStatus).toBe('OFFLINE_PENDING');
      return sale;
    } finally {
      await h.mevDown(false);
    }
  };
  const sales = () => h.prisma.transaction.findMany({ where: { deviceId: device }, orderBy: { deviceSeq: 'asc' }, select: { deviceSeq: true, mevStatus: true, signature: true, previousSignature: true } });
  /** Everything accepted, in one unbroken chain. */
  const expectAllAccepted = async (count: number) => {
    const all = await sales();
    expect(all.map((s) => s.mevStatus)).toEqual(Array(count).fill('ACCEPTED'));
    all.forEach((s, i) => expect(s.previousSignature).toBe(i ? all[i - 1].signature : '='.repeat(88)));
  };
  const audits = (severity: 'WARNING' | 'CRITICAL') => h.prisma.auditLog.findMany({ where: { deviceId: device, entityType: 'Certificate', severity }, select: { description: true, metadata: true } });

  it('by hand: the waiting sale is sent first, then the certificate is replaced, and the next sales are accepted (was: all refused)', async () => {
    await waitingSale();
    const before = await serial();
    expect(await renew()).toMatchObject({ status: 201, body: { status: 'renewed' } });
    expect(await serial()).not.toBe(before);
    await sell();
    await sell();
    await expectAllAccepted(3);
  });

  it('nightly job: the same (was: all refused)', async () => {
    await waitingSale();
    await expiresIn(20 * 24 * HOUR);
    const run = await nightly();
    expect(run.renewed.map((r) => r.deviceId)).toContain(device);
    expect(run.postponed).toEqual([]);
    await sell();
    await expectAllAccepted(2);
  });

  it('sales that MEV-WEB does not take yet: the renewal is put off, the certificate stays, and it is done once they are sent', async () => {
    const before = await serial();
    await waitingSale();
    await expiresIn(20 * 24 * HOUR);
    await simulator({ notSentNext: 1_000 });
    try {
      expect(await renew()).toMatchObject({ status: 409, body: { error: 'waiting_transactions', waitingTransactions: 1 } });
      const run = await nightly();
      expect(run.postponed).toEqual([{ operatorId: b.operatorId, deviceId: device, waitingTransactions: 1 }]);
      expect([...run.renewed, ...run.failed].map((r) => r.deviceId)).not.toContain(device);
      expect(await audits('WARNING')).toEqual([expect.objectContaining({ description: expect.stringContaining('put off'), metadata: expect.objectContaining({ waitingTransactions: 1 }) })]);
      expect(await serial()).toBe(before);
    } finally {
      await simulator({ notSentNext: 0 });
    }
    expect((await nightly()).renewed.map((r) => r.deviceId)).toContain(device);
    expect(await serial()).not.toBe(before);
    await sell();
    await expectAllAccepted(2);
  });

  it('on its last night the certificate is replaced all the same, and someone is told: without it the device cannot invoice', async () => {
    const before = await serial();
    await waitingSale();
    await expiresIn(20 * HOUR);
    await simulator({ notSentNext: 1_000 });
    try {
      const run = await nightly();
      expect(run.renewed.map((r) => r.deviceId)).toContain(device);
      expect(run.postponed).toEqual([]);
    } finally {
      await simulator({ notSentNext: 0 });
    }
    expect(await serial()).not.toBe(before);
    expect(await audits('CRITICAL')).toEqual([expect.objectContaining({ description: expect.stringContaining('1 sale(s) signed with it still wait'), metadata: expect.objectContaining({ waitingTransactions: 1 }) })]);
  });

  it('an expired certificate can always be renewed: it is the only way out', async () => {
    await waitingSale();
    await expiresIn(-HOUR);
    expect((await h.sell(b.admin.token, device)).status).toBe(423);
    expect((await renew()).status).toBe(201);
    expect(await audits('CRITICAL')).toHaveLength(1);
  });

  it('no sale waiting: nothing changes, and no one is alarmed', async () => {
    await sell();
    expect((await renew()).status).toBe(201);
    await sell();
    await expectAllAccepted(2);
    expect([...(await audits('WARNING')), ...(await audits('CRITICAL'))]).toEqual([]);
  });

  it('a burst of sales during two renewals: every sale is accepted, in one chain', async () => {
    const burst = (n: number) => Array.from({ length: n }, () => h.sell(b.admin.token, device));
    const first = burst(8);
    const r1 = renew();
    const second = burst(8);
    const r2 = renew();
    const third = burst(8);
    const answers = await Promise.all([...first, ...second, ...third]);
    expect([(await r1).status, (await r2).status]).toEqual([201, 201]);
    expect(answers.map((a) => a.status)).toEqual(Array(24).fill(201));
    await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token);
    await expectAllAccepted(24);
  });

  it('a renewal that arrives while a sale is being signed waits for it, and sends it before replacing the certificate', async () => {
    const certificates = h.app.get(CertificatesService);
    const read = certificates.signingMaterial.bind(certificates);
    const before = await serial();
    let renewal: ReturnType<typeof renew> | undefined;
    const spy = jest.spyOn(certificates, 'signingMaterial').mockImplementationOnce(async (id: string) => {
      const real = await read(id);
      return {
        ...real,
        sign: async (data: string) => {
          renewal = renew();
          await new Promise((done) => setTimeout(done, 1_500)); // far longer than a renewal takes here
          expect(await serial()).toBe(before);
          return real.sign(data);
        },
      };
    });
    try {
      await sell();
    } finally {
      spy.mockRestore();
    }
    expect((await renewal)?.status).toBe(201);
    expect(await serial()).not.toBe(before);
    await sell();
    await expectAllAccepted(2);
  });

  it('a sale that arrives during a renewal waits for the new certificate, without holding up the renewal', async () => {
    const certificates = h.app.get(CertificatesService);
    const replace = certificates.renewCertificate.bind(certificates);
    let sale: Promise<any> | undefined;
    const spy = jest.spyOn(certificates, 'renewCertificate').mockImplementationOnce(async (...args: Parameters<typeof replace>) => {
      sale = sell();
      await new Promise((done) => setTimeout(done, 1_000));
      expect(await sales()).toEqual([]); // not signed with the certificate that is going away
      return replace(...args);
    });
    try {
      expect((await renew()).status).toBe(201);
    } finally {
      spy.mockRestore();
    }
    await sale;
    await expectAllAccepted(1);
  });

  it('a sale that read the old key just before the replacement is signed again with the new one', async () => {
    const certificates = h.app.get(CertificatesService);
    const read = certificates.signingMaterial.bind(certificates);
    const spy = jest.spyOn(certificates, 'signingMaterial').mockImplementationOnce(async (id: string) => {
      const old = await read(id);
      expect((await renew()).status).toBe(201); // the whole renewal happens between the reading of the key and the signature
      return old;
    });
    try {
      await sell();
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);
    } finally {
      spy.mockRestore();
    }
    await sell();
    await expectAllAccepted(2);
  });

  it('items moved between two devices, one of them renewed meanwhile: each document is signed with the certificate then in force', async () => {
    const other = await h.certifiedDevice(b);
    const bill = (deviceId: string, tableNumber: string) => h.ok('POST', '/transactions', {
      deviceId, items: ['Poutine', 'Bière'].map((description) => ({ description, quantity: '1', unitPriceCents: 1200, tax: 'FP' })), documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber,
    }, b.admin.token);
    const [from, to] = [await bill(device, '1'), await bill(other, '2')];
    const certificates = h.app.get(CertificatesService);
    const read = certificates.signingMaterial.bind(certificates);
    let renewed = false;
    const spy = jest.spyOn(certificates, 'signingMaterial').mockImplementation(async (id: string) => {
      const old = await read(id);
      if (id === other && !renewed) {
        renewed = true;
        expect((await h.api('POST', `/devices/${other}/certificate`, {}, b.admin.token)).status).toBe(201);
      }
      return old;
    });
    try {
      await h.ok('POST', `/transactions/${from.id}/move`, { to: to.id, items: [{ id: from.items[1].id }] }, b.admin.token);
    } finally {
      spy.mockRestore();
    }
    expect(renewed).toBe(true);
    const all = await h.prisma.transaction.findMany({ where: { deviceId: { in: [device, other] } }, select: { deviceId: true, mevStatus: true } });
    expect([all.length, all.filter((t) => t.deviceId === other).length, all.filter((t) => t.mevStatus !== 'ACCEPTED')]).toEqual([4, 2, []]);
  });

  it('twelve certificates renewed at the same moment: each renewal uses several database connections, and none starves the others', async () => {
    const others = await Promise.all(Array.from({ length: 11 }, async () => ({ owner: b, id: await h.certifiedDevice(b) })));
    const answers = await Promise.all([{ owner: b, id: device }, ...others].map(({ owner, id }) => h.api('POST', `/devices/${id}/certificate`, {}, owner.admin.token)));
    expect(answers.map((r) => r.status)).toEqual(Array(12).fill(201));
    await sell();
    await expectAllAccepted(1);
  });

  it('a deactivation that arrives while a sale is being signed waits for it, counts it, and is refused', async () => {
    const certificates = h.app.get(CertificatesService);
    const read = certificates.signingMaterial.bind(certificates);
    const { id } = await h.prisma.certificate.findFirstOrThrow({ where: { deviceId: device, type: 'SEV', isActive: true } });
    let deactivation: ReturnType<typeof renew> | undefined;
    await h.mevDown(true);
    const spy = jest.spyOn(certificates, 'signingMaterial').mockImplementationOnce(async (d: string) => {
      const real = await read(d);
      return {
        ...real,
        sign: async (data: string) => {
          deactivation = h.api('POST', `/certificates/${id}/revoke`, {}, b.admin.token);
          await new Promise((done) => setTimeout(done, 1_000));
          return real.sign(data);
        },
      };
    });
    try {
      await sell();
      expect(await deactivation).toMatchObject({ status: 409, body: { error: 'waiting_transactions', waitingTransactions: 1 } });
    } finally {
      spy.mockRestore();
      await h.mevDown(false);
    }
    await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token);
    await expectAllAccepted(1);
    expect((await h.api('POST', `/certificates/${id}/revoke`, {}, b.admin.token)).status).toBe(200);
  });

  it('a certificate deactivated while a sale is starting: the sale is refused, nothing is signed', async () => {
    const certificates = h.app.get(CertificatesService);
    const read = certificates.signingMaterial.bind(certificates);
    const spy = jest.spyOn(certificates, 'signingMaterial').mockImplementationOnce(async (id: string) => {
      const old = await read(id);
      await h.prisma.certificate.updateMany({ where: { deviceId: device, type: 'SEV' }, data: { isActive: false } });
      return old;
    });
    try {
      expect(await h.sell(b.admin.token, device)).toMatchObject({ status: 423, body: { error: 'location_not_ready', field: 'certReady' } });
    } finally {
      spy.mockRestore();
    }
    expect(await sales()).toEqual([]);
  });
});
