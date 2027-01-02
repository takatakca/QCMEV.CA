/** What the QR codes say (src/receipts/qr-data.ts): the data that the Règlement lists, in its order (docs/REGLEMENT.md, annexe VI, 39° and 50°). */
import * as crypto from 'crypto';
import * as QRCode from 'qrcode';
import * as x509 from '@peculiar/x509';
import { transactionSignedString } from '../src/crypto/ecdsa';
import { decryptQrPayload, encryptQrPayload } from '../src/crypto/qr-crypto';
import { invoiceQrData, reportQrData, reportSignedString } from '../src/receipts/qr-data';
import { qrPictures } from '../src/receipts/receipt-renderer';
import { buildTransCore, paidInCash, SaleDraft } from '../src/transactions/trans-builder';

const by = { noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001', thumbprint: 'ab'.repeat(20) };
const [ACTU, PRECED] = ['A'.repeat(86) + '==', 'B'.repeat(86) + '=='];
const sale = (cents: number, more: Partial<SaleDraft> = {}): SaleDraft => ({
  documentKind: 'RECEIPT', typTrans: 'RFER', modImpr: 'FAC', formImpr: 'PAP', modTrans: 'OPE', typServ: 'CMP', ecommerce: false, modPai: 'CRE',
  lines: [{ description: 'Poutine', quantity: '1', unitPriceCents: cents, totalCents: cents, tax: 'FP', activity: 'RES' }], ...more,
});
const signed = (draft: SaleDraft, noTrans = '12') => {
  const { core, signedString } = buildTransCore(draft, { noTrans, datTrans: '20270102120000', utc: '-05:00', datActu: '20270102120000', nomUtil: 'u', preced: PRECED }, by);
  return { t: { ...core, signa: { actu: ACTU, preced: PRECED, datActu: core.datTrans } }, signedString };
};

describe('the QR code of an invoice', () => {
  it('thirteen data of annexe V, one after the other: 85°, 72°, 24° to 26°, 28°, 17°, 19°, 75°, 80°, 86°, 89°, 74°', () => {
    expect(invoiceQrData(signed(sale(1299)).t, by)).toBe(['ab'.repeat(20), '20270102120000', '0.65', '1.30', '14.94', '14.94', by.noTPS, by.noTVQ, 'FAC', 'OPE', ACTU, PRECED, '12'].join(''));
  });

  it('what is due, when cash is rounded; the amounts of a credit note, negative; a copy and a training document say what they are', () => {
    const amounts = (draft: SaleDraft) => invoiceQrData(signed(draft).t, by).slice(54).split(by.noTPS)[0];
    expect(amounts(paidInCash(sale(1299, { modPai: 'ARG' })))).toBe('0.651.3014.9414.95');
    expect(amounts(sale(-1299, { documentKind: 'CREDIT_NOTE' }))).toBe('-0.65-1.30-14.94-14.94');
    expect(invoiceQrData(signed(sale(1299, { modImpr: 'RPR' })).t, by)).toContain(`${by.noTVQ}RPROPE`);
    expect(invoiceQrData(signed(sale(1299, { modTrans: 'FOR' })).t, by)).toContain(`${by.noTVQ}FACFOR`);
  });

  it('holds all that was signed: an invoice can be verified before it is received', () => {
    const { t, signedString } = signed(sale(1299));
    const data = invoiceQrData(t, by);
    const m = /^.{40}(\d{14})(-?\d+\.\d\d)(-?\d+\.\d\d)(-?\d+\.\d\d)-?\d+\.\d\d(.{15})(.{16})(...)(...)(.{88})(.{88})(.+)$/.exec(data)!;
    const [, datTrans, TPS, TVQ, apresTax, noTPS, noTVQ, modImpr, modTrans, , preced, noTrans] = m;
    expect(transactionSignedString({ noTrans, datTrans, TPS, TVQ, apresTax, noTPS, noTVQ, modImpr, modTrans, preced })).toBe(signedString);
  });
});

describe('encrypted for MEV-WEB, and still a code that a phone reads', () => {
  const certificate = async (alg: object) => {
    const keys = (await crypto.webcrypto.subtle.generateKey(alg as RsaHashedKeyGenParams, true, ['sign', 'verify'])) as CryptoKeyPair;
    const cert = await x509.X509CertificateGenerator.createSelfSigned({ name: 'CN=test', keys, signingAlgorithm: alg as EcdsaParams });
    const pem = Buffer.from(await crypto.webcrypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64').match(/.{1,64}/g)!.join('\n');
    return { cert: cert.toString('pem'), key: `-----BEGIN PRIVATE KEY-----\n${pem}\n-----END PRIVATE KEY-----\n` };
  };
  // The longest there can be: a big amount, ten characters for the number.
  const data = invoiceQrData(signed(paidInCash(sale(-99999999, { documentKind: 'CREDIT_NOTE', modPai: 'ARG' })), 'ABCDEFGHIJ').t, by);

  it.each([
    ['ECDSA P-256', { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }],
    ['RSA 2048', { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', publicExponent: new Uint8Array([1, 0, 1]), modulusLength: 2048 }],
  ])('a certificate of type %s', async (_type, alg) => {
    const { cert, key } = await certificate(alg);
    const token = encryptQrPayload(cert, data);
    expect(token).toMatch(/^[a-z0-9]+\.[\w-]+$/); // nothing to escape in an address
    expect(decryptQrPayload(key, token)).toBe(data);
    const altered = `${token.slice(0, -6)}${token.slice(-6) === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA'}`;
    expect(() => decryptQrPayload(key, altered)).toThrow();
    expect(() => decryptQrPayload(key, token.slice(0, 20))).toThrow();
    // 117 modules on a 72 mm wide receipt: a little more than half a millimetre each.
    expect(QRCode.create(`https://qr.mev-web.ca?f=${token}`, { errorCorrectionLevel: 'M' }).modules.size).toBeLessThanOrEqual(117);
  });

  it('its picture: four dots a module, whatever its size', async () => {
    const width = async (content: string) => Buffer.from((await qrPictures(content)).pngDataUrl.split(',')[1], 'base64').readUInt32BE(16);
    const size = (content: string) => QRCode.create(content, { errorCorrectionLevel: 'M' }).modules.size;
    for (const content of ['https://qr.mev-web.ca?f=x', `https://qr.mev-web.ca?f=${'x'.repeat(540)}`]) expect(await width(content)).toBe((size(content) + 4) * 4);
  });
});

describe('the QR code of the user report', () => {
  const report = {
    noTPS: by.noTPS, noTVQ: by.noTVQ, userName: 'Hélène Côté', lastDocument: { noTrans: '42', total: '-14.94', datTrans: '20270102110000' },
    deviceId: 'DEVICE', sevId: 'SEV', sevVersion: '1.0.0', loginAt: '20270102090000', producedAt: '20270102121500',
  };
  it('the data of annexe VI, 50°, with the signature of the report and the fingerprint of the certificate', () => {
    expect(JSON.parse(reportQrData(report, ACTU, by.thumbprint))).toEqual({ ...report, signature: ACTU, thumbprint: by.thumbprint });
    expect(reportSignedString(report)).toBe(`${by.noTPS}|${by.noTVQ}|Hélène Côté|42|-14.94|20270102110000|DEVICE|SEV|1.0.0|20270102090000|20270102121500`);
    expect(reportSignedString({ ...report, lastDocument: null, loginAt: null })).toBe(`${by.noTPS}|${by.noTVQ}|Hélène Côté||||DEVICE|SEV|1.0.0||20270102121500`);
  });
});
