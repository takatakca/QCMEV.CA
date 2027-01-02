/**
 * What the QR codes say, before it is encrypted for MEV-WEB (crypto/qr-crypto.ts). Source: the Règlement sur la taxe de vente du
 * Québec, annexes V and VI (docs/REGLEMENT.md), which is the law, not an example.
 */
import type { TransCore } from '../mev-web/mev-web.types';

/**
 * An invoice or a credit note. PROVEN (annexe VI, 39°): these data of annexe V, in this order, one after the other; the numbers are
 * those of annexe V, and a credit note gives its own amounts (34°, 35°, 36° and 38°), negative. Every part of the signed string is
 * there, with its signature: MEV-WEB can tell a customer that an invoice is genuine even before it receives the transaction.
 * SPEC (SPEC_GAPS #12): that each one is written as it is sent, and the amount due when nothing was adjusted (here, the total).
 */
export function invoiceQrData({ mont, signa, ...t }: Pick<TransCore, 'mont' | 'signa' | 'datTrans' | 'modImpr' | 'modTrans' | 'noTrans'>, by: { noTPS: string; noTVQ: string; thumbprint: string }): string {
  return [
    by.thumbprint, // 85°: of the certificate that signed
    t.datTrans, // 72°
    mont.TPS, mont.TVQ, mont.apresTax, // 24° to 26°
    mont.mtdu ?? mont.apresTax, // 28°
    by.noTPS, by.noTVQ, // 17°, 19°
    t.modImpr, // 75°: invoice, reproduction, duplicate, cancelled, left without paying
    t.modTrans, // 80°
    signa.actu, signa.preced, // 86°, 89°
    t.noTrans, // 74°: last, the only one whose length is not known
  ].join('');
}

export interface ReportQrData {
  noTPS: string;
  noTVQ: string;
  /** 45°: who asked for it. */
  userName: string;
  /** 46° a), b), e): of the last document. */
  lastDocument: { noTrans: string; total: string; datTrans: string } | null;
  /** 48° */
  deviceId: string;
  sevId: string;
  sevVersion: string;
  /** 49° */
  loginAt: string | null;
  producedAt: string;
}

/** What the SEV signs for the user report. SPEC (SW-73.D): the data of its QR code, in the order of annexe VI. */
export const reportSignedString = (r: ReportQrData): string =>
  [r.noTPS, r.noTVQ, r.userName, r.lastDocument?.noTrans, r.lastDocument?.total, r.lastDocument?.datTrans, r.deviceId, r.sevId, r.sevVersion, r.loginAt, r.producedAt].map((v) => v ?? '').join('|');

/** The user report. PROVEN (annexe VI, 50°): what it holds: these data, the signature of the report, the fingerprint of the certificate. SPEC: how they are written. */
export const reportQrData = (r: ReportQrData, signature: string, thumbprint: string): string => JSON.stringify({ ...r, signature, thumbprint });
