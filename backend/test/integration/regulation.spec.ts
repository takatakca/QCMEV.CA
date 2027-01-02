/**
 * What the Règlement asks of every document (docs/REGLEMENT.md), over the whole API and PostgreSQL: the code that a customer scans,
 * read and verified by the simulator; the user report, its signed code and what it counts. The layout: test/receipt-layout.spec.ts.
 */
import { civilTime, mevWebTime } from '../../src/common/time';
import { verifyP256 } from '../../src/crypto/ecdsa';
import { decryptQrPayload } from '../../src/crypto/qr-crypto';
import { ReportQrData, reportSignedString } from '../../src/receipts/qr-data';
import { MevSimulatorService } from '../../src/simulator/mev-simulator.service';
import { Business, Harness, PLACEHOLDER, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('the documents, as the Règlement wants them (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => {
    h = await Harness.start();
    b = await h.business();
    device = await h.certifiedDevice(b);
  }, 60_000);
  afterAll(() => h.stop());

  const sell = (cents: number, more: object = {}) =>
    h.ok('POST', '/transactions', { deviceId: device, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: cents, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP', ...more }, b.admin.token);
  const document = (id: string) => h.ok('GET', `/transactions/${id}/receipt`, undefined, b.admin.token);
  /** The page that opens when a customer scans the invoice. */
  const scanned = async (id: string): Promise<Record<string, string>> => {
    const page = await (await fetch((await document(id)).qr.content)).text();
    return Object.fromEntries([...page.matchAll(/<th>(.*?)<\/th><td>(.*?)<\/td>/g)].map((m) => [m[1], m[2].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))]));
  };

  it('the code of every document holds its own amounts, and its signature is verified', async () => {
    const sale = await sell(3500); // 40,24 $, paid 40,25 $ in cash
    const copy = await h.ok('POST', `/transactions/${sale.id}/reprint`, { mode: 'RPR' }, b.admin.token);
    const back = await h.ok('POST', `/transactions/${sale.id}/credit-note`, { full: true }, b.admin.token);
    const bill = await sell(1000, { documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '4' });
    const training = await sell(1000, { training: true, paymentMode: 'CRE' });
    const common = { signature: 'valide', noTPS: PLACEHOLDER.noTPS, noTVQ: PLACEHOLDER.noTVQ };
    const wanted: Array<[any, object]> = [
      [sale, { TPS: '1.75', TVQ: '3.49', apresTax: '40.24', mtdu: '40.25', modImpr: 'FAC', modTrans: 'OPE' }],
      [copy, { apresTax: '40.24', mtdu: '40.25', modImpr: 'RPR' }],
      [back, { TPS: '-1.75', TVQ: '-3.49', apresTax: '-40.24', mtdu: '-40.25', modImpr: 'FAC' }],
      [bill, { apresTax: '11.50', mtdu: '11.50' }],
      [training, { modTrans: 'FOR' }],
    ];
    for (const [t, its] of wanted) {
      const { mevTransactionNumber } = await document(t.id);
      expect(await scanned(t.id)).toMatchObject({ ...common, noTrans: t.noTrans, datTrans: t.datTrans, psiNoTrans: mevTransactionNumber, ...its });
    }
  });

  it('« Gratuit » is for what is free, not for what a package or an agreement includes', async () => {
    const day = civilTime().iso.slice(0, 10);
    const right = async (items: object[]) => {
      const { id } = await sell(0, { items: items.map((i) => ({ tax: 'FP', ...i })), paymentMode: 'CRE' });
      return (await document(id)).text80mm.filter((l: string) => /^\d+ x /.test(l)).map((l: string) => /(Gratuit|\d+,\d\d \$ FP)$/.exec(l)?.[1]);
    };
    expect(await right([{ description: 'Poutine', unitPriceCents: 1299 }, { description: 'Gâteau de fête', unitPriceCents: 0 }])).toEqual(['12,99 $ FP', 'Gratuit']);
    expect(await right([{ description: 'Poutine', unitPriceCents: 1299 }, { description: 'Soupe', unitPriceCents: 0, inPackage: true }, { description: 'Plat', unitPriceCents: 1000, inPackage: true }])).toEqual(['12,99 $ FP', '0,00 $ FP', '10,00 $ FP']);
    const contract = { reference: '12', about: 'Mariage', suppliedOn: day, people: 40 };
    expect(await right([{ description: 'Contrat', unitPriceCents: 140000, contract }, { description: 'Gâteau', unitPriceCents: 0 }])).toEqual(['1400,00 $ FP', '0,00 $ FP']);
  });

  it('issued during a breakdown: genuine before it is received; and still, once the certificate that signed it is replaced', async () => {
    await h.mevDown(true);
    let sale: any;
    try { sale = await sell(1200); } finally { await h.mevDown(false); }
    expect(await scanned(sale.id)).toMatchObject({ signature: 'valide', pending: 'not received yet', apresTax: '13.80' });
    await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token);
    const { psiNoTrans } = await scanned(sale.id);
    expect(psiNoTrans).toMatch(/^SIM\d+$/);
    const renew = () => h.ok('POST', '/certificates/renew', { deviceId: device }, b.admin.token);
    await renew();
    const next = await sell(1300);
    await renew();
    expect(await scanned(sale.id)).toMatchObject({ signature: 'valide', psiNoTrans });
    expect(await scanned(next.id)).toMatchObject({ signature: 'valide', apresTax: '14.95' });
    expect(await scanned((await sell(1400)).id)).toMatchObject({ signature: 'valide', apresTax: '16.10' });
  });

  it('the moment when MEV-WEB processed it is in its own time, the same all year long', async () => {
    const sale = await sell(1000);
    const at = (v: string) => Date.parse(`${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}T${v.slice(8, 10)}:${v.slice(10, 12)}:${v.slice(12, 14)}-05:00`);
    expect(Math.abs(at(sale.mevProcessedAt) - Date.now())).toBeLessThan(60_000);
    const [winter, summer] = [new Date('2027-01-15T17:00:00Z'), new Date('2027-07-15T16:00:00Z')]; // noon here, both
    expect([winter, summer].map((d) => [civilTime(d).datTrans, mevWebTime(d)])).toEqual([['20270115120000', '20270115120000'], ['20270715120000', '20270715110000']]);
  });

  it('the user report: its code is signed, and a sale of nothing is a transaction but not a payment', async () => {
    const report = async () => {
      const r = await h.ok('POST', '/reports/user-report', { year: Number(civilTime().civilDate.slice(0, 4)), deviceId: device }, b.admin.token);
      const doc = await h.prisma.mevRequestLog.findFirstOrThrow({ where: { operatorId: b.operatorId, requestType: 'DOC' }, orderBy: { createdAt: 'desc' } });
      return { r, sums: (doc.requestPayload as any).body.reqDoc.sommVentes };
    };
    const before = (await report()).sums;
    const free = await h.ok('POST', '/transactions', { deviceId: device, items: [{ description: 'Gâteau de fête', unitPriceCents: 0, tax: 'FP' }], paymentMode: 'AUC' }, b.admin.token);
    expect((await document(free.id)).text80mm.find((l: string) => l.includes('Gâteau'))).toMatch(/^1 x Gâteau de fête +Gratuit$/);
    const { r, sums } = await report();
    expect(sums).toEqual({ ...before, nbTrans: before.nbTrans + 1 });

    const mevWeb = (h.app.get(MevSimulatorService, { strict: false }) as any).store.get().ca; // only it can read the code
    const f = new URL(r.display.qr.content).searchParams.get('f') as string;
    const { signature, thumbprint, ...data } = JSON.parse(decryptQrPayload(mevWeb.keyPem, f)) as ReportQrData & { signature: string; thumbprint: string };
    expect(data).toMatchObject({ noTPS: PLACEHOLDER.noTPS, noTVQ: PLACEHOLDER.noTVQ, userName: 'Ada Essai', lastDocument: { noTrans: free.noTrans, total: '0.00', datTrans: free.datTrans }, sevVersion: expect.any(String) });
    const certificate = await h.prisma.certificate.findFirstOrThrow({ where: { deviceId: device, type: 'SEV', isActive: true } });
    expect(thumbprint).toBe(certificate.thumbprint);
    expect(verifyP256(certificate.pemCertificate as string, reportSignedString(data), signature)).toBe(true);
  });
});
