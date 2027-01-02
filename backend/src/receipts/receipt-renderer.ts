/**
 * Receipt renderer: the exact 80 mm text, the electronic version, an HTML fragment, the QR (SVG and PNG) and renderHash.
 * Food Hub prints these bytes as received and never builds an invoice itself.
 *
 * Layout (PROVEN: the Règlement sur la TVQ, article 350.60.4R8 and annexe VI, item by item in docs/REGLEMENT.md; SW-76 2025-06
 * §4.4.1; Revenu Québec's « Exemple de facture – restauration »):
 *   before the first "=" line   name and address, moment of transmission (datTrans), transaction number, the items,
 *                               the subtotal, the TPS and TVQ registration numbers, the payment mode; on a credit note
 *                               « Crédité à : » and « Date de la remise : » with a line to fill by hand;
 *   "=" line, then in this order the TPS, the TVQ, the TOTAL, (if any) the adjusted amount and the amount due, the tip, the
 *                               mention of a copy (« REPRODUCTION », « ***COPIE DU COMMERÇANT*** »), what the document is
 *                               (« PAIEMENT REÇU »…), « Copie électronique », the QR code (on an electronic invoice the link « Consulter la transaction en ligne »
 *                               right under it), the moment MEV-WEB processed it (psiDatTrans, in its own time: « UTC-05:00 »
 *                               is said when ours is not), MEV-WEB's transaction number (psiNoTrans), the device id (IDAPPRL);
 *   "=" line                    closes the block. Under it, what is not for a customer: « NE PAS REMETTRE AU CLIENT ».
 * Offline (PROVEN, « Transmission des renseignements exigés », Problème de communication): the missing processing time and
 * MEV-WEB transaction number are each replaced by « PROBLÈME DE COMMUNICATION ».
 * Corrections (PROVEN, « Utilisation de références »): « Facture corrigée » / « Note de crédit corrigée ».
 * Electronic support (PROVEN, « Modes d'impression »): on PEL, the electronic document carries « Copie électronique ».
 * An item that costs nothing (PROVEN, annexe VI, 10° k): « Gratuit », not « 0,00 $ ».
 * An alcoholic drink (PROVEN, annexe VI, 10° h and 12° h; « Exemple de facture »): an S next to its other taxes, and a line under
 * the items says that the specific tax is in the price. SPEC: the wording of that line.
 * SPEC: only the invalid-certificate wording and the free-text lines (order number, reference) wait for SW-73.B.
 */
import * as QRCode from 'qrcode';
import { sha256Hex } from '../common/canonical-json';
import { receiptAmount, TPS_RATE_LABEL, TVQ_RATE_LABEL } from '../common/money';
import { displayDatTrans, MEV_WEB_UTC } from '../common/time';
import type { Address } from './establishment';

export const RECEIPT_WIDTH = 42;
export const LINK_TEXT = 'Consulter la transaction en ligne';
/** The line where the QR code is printed (the printer or page replaces it with the image). */
export const QR_MARKER = '[CODE QR]';
/** In place of the amount. */
const FREE = 'Gratuit';
/** Next to the codes of the TPS and the TVQ: « une taxe supplémentaire [S] ». */
const SPECIFIC_TAX = 'S';
const INCLUDED = `${SPECIFIC_TAX} : taxe spécifique comprise dans le prix`;
const INCLUDED_IN_REFUND = `${SPECIFIC_TAX} : comprend la taxe spécifique remboursée`;

export const MENTION = {
  PAID: 'PAIEMENT REÇU',
  CREDIT_NOTE: 'NOTE DE CRÉDIT',
  CORRECTED_INVOICE: 'Facture corrigée',
  CORRECTED_CREDIT_NOTE: 'Note de crédit corrigée',
  ORIGINAL: 'FACTURE ORIGINALE',
  REPRODUCTION: 'REPRODUCTION',
  MERCHANT_COPY: '***COPIE DU COMMERÇANT***',
  DO_NOT_GIVE: 'NE PAS REMETTRE AU CLIENT',
  TRAINING: '***DOCUMENT DE FORMATION***',
  PLATFORM: 'COMMANDE PAR UNE PLATEFORME NUMÉRIQUE',
  ELECTRONIC: 'Copie électronique',
  NOT_PAID: 'PAIEMENT NON REÇU',
  /** SPEC wording: an entry given up. Nothing is printed for the customer: seen on the screen only, like the two below. */
  CANCELLED: 'ANNULATION',
  /** PROVEN (« Description suffisamment détaillée… »): on the receipt that cancels one. */
  BILL_CANCELLED: 'FACTURE ANNULÉE',
  ESTIMATE_CANCELLED: 'ESTIMATION ANNULÉE',
  COMMUNICATION_PROBLEM: 'PROBLÈME DE COMMUNICATION',
  /** SPEC wording. Never on a new invoice: with an expired certificate no invoice is produced (TransactionsService.issue). */
  INVALID_CERT: '*** CERTIFICAT INVALIDE ***',
  ESTIMATE: 'ESTIMATION DES RENSEIGNEMENTS',
  QUOTE: 'SOUMISSION',
} as const;

/** Before the payment: what the document is called, first issued or revised, and what one of them is. */
const BEFORE_PAYMENT: Record<string, { first: string; revised: string; one: string }> = {
  ADDI: { first: MENTION.ORIGINAL, revised: 'FACTURE RÉVISÉE', one: 'facture' },
  ESTM: { first: MENTION.ESTIMATE, revised: 'ESTIMATION RÉVISÉE', one: 'estimation' },
  SOUM: { first: MENTION.QUOTE, revised: 'SOUMISSION RÉVISÉE', one: 'soumission' },
};

/** Under the closing "=" line: none of them is among the items whose order is prescribed. Every other mention is in the block. */
const FOOTER_MENTIONS: readonly string[] = [MENTION.DO_NOT_GIVE, MENTION.TRAINING];

export const PAYMENT_LABEL: Record<string, string> = {
  ARG: 'Argent comptant',
  CHQ: 'Chèque',
  CRE: 'Carte de crédit',
  DEB: 'Carte de débit',
  CPR: 'Certificat-cadeau',
  MIX: 'Paiement mixte',
  AUT: 'Autre',
  INC: 'Inconnu',
  AUC: 'Aucun paiement',
};

export interface ReceiptLine {
  description: string;
  quantity: string;
  unitPriceCents: number;
  totalCents: number;
  tax: string;
  /** Its price includes the specific tax. */
  alcohol?: boolean;
  isModifier: boolean;
  /** A discount, a service charge, a package or a cancellation: nothing sold, so no quantity. */
  kind?: string | null;
  /** Its price is in the one of the package. */
  inPackage?: boolean;
  /** Under it (transactions/item-details.ts). */
  details?: string[];
  /** Its price was set in an agreement, which may include the others. */
  underContract?: boolean;
}

export interface ReceiptInput {
  merchant: { name: string; noTPS: string; noTVQ: string } & Partial<Address>;
  documentKind: string;
  typTrans: string;
  modImpr: string;
  formImpr: string;
  modTrans: string;
  typServ?: string | null;
  modPai: string;
  noTrans: string;
  datTrans: string;
  utc: string;
  deviceId: string;
  externalRef?: string | null;
  lines: ReceiptLine[];
  subtotalCents: number;
  tpsCents: number;
  tvqCents: number;
  totalCents: number;
  /** After the taxes: what the nearest five cents add to a cash payment or take off it, then what is due. */
  adjustCents?: number | null;
  amountDueCents?: number | null;
  tipCents?: number | null;
  reference?: { noTrans: string; datTrans: string } | null;
  /** An addition that took in others refers to the initial transaction of each. */
  otherReferences?: Array<{ noTrans: string; datTrans: string }>;
  /** A revised addition, estimate or quote: how many documents it replaces. */
  replaces?: number;
  /** Set when this document corrects an earlier closing receipt (RECEIPT) or credit note (CREDIT_NOTE). */
  corrects?: 'RECEIPT' | 'CREDIT_NOTE' | null;
  /** Set when this document cancels a bill that was not paid: what that one was. */
  cancels?: string | null;
  /** Credit note: the customer's name, when known (otherwise a line to fill by hand). */
  creditedTo?: string | null;
  /** Electronic credit note: the civil day it is given to the customer (AAAAMMJJ). */
  givenOn?: string | null;
  mevStatus: string;
  /** MEV-WEB's processing time (psiDatTrans) and transaction number (psiNoTrans). */
  mevProcessedAt?: string | null;
  mevTransactionNumber?: string | null;
  certificateInvalid?: boolean;
  qrContent: string;
}

export interface RenderedDocument {
  mentions: string[];
  /** 42 columns; the QR code goes on the line equal to center(QR_MARKER). */
  lines: string[];
  html: string;
}

export interface RenderedReceipt {
  /** Mentions of the main document (the paper one, or the electronic one when there is no paper). */
  mentions: string[];
  /** The main document: printed exactly as is (the QR on the [CODE QR] line). */
  text80mm: string[];
  /** HTML fragment of the main document, QR in place (and the link under it when the document is electronic). */
  html: string;
  /** The electronic document (formImpr ELE or PEL): « Copie électronique » on PEL, the link under the QR. */
  electronic: RenderedDocument | null;
  qr: QrPictures;
  renderHash: string;
}

export interface QrPictures { content: string; svg: string; pngDataUrl: string }
/** The prescribed data make a dense code: four dots a module, half a millimetre on a receipt printer, or a phone does not read it. */
export async function qrPictures(content: string): Promise<QrPictures> {
  const options = { errorCorrectionLevel: 'M', margin: 2 } as const;
  return { content, svg: await QRCode.toString(content, { ...options, type: 'svg' }), pngDataUrl: await QRCode.toDataURL(content, { ...options, scale: 4 }) };
}

const isOffline = (r: ReceiptInput) => r.mevStatus === 'OFFLINE_PENDING' || r.mevStatus === 'RETRY_BATCH';

/** The mentions of one document, in the order of annexe VI (33° to 38°). `electronic` = the version produced on electronic support. */
export function receiptMentions(r: ReceiptInput, electronic = r.formImpr === 'ELE'): string[] {
  const m: string[] = [];
  if (r.modImpr === 'RPR') m.push(MENTION.REPRODUCTION);
  if (r.modImpr === 'DUP') m.push(MENTION.MERCHANT_COPY);
  const notPaid = r.modImpr === 'PSP' || (r.modImpr === 'DUP' && r.modPai === 'AUC' && r.totalCents !== 0);
  const before = BEFORE_PAYMENT[r.typTrans];
  // PROVEN (« Utilisation de références »): the words of the mention, and that the number is there. SPEC: how it is worded.
  if (before) m.push(...(r.replaces ? [before.revised, `Remplace ${r.replaces} ${before.one}${r.replaces > 1 ? 's' : ''}`] : [before.first]));
  else m.push(r.documentKind === 'CREDIT_NOTE' ? MENTION.CREDIT_NOTE : r.modImpr === 'ANN' ? (r.cancels === 'ESTIMATE' ? MENTION.ESTIMATE_CANCELLED : r.cancels ? MENTION.BILL_CANCELLED : MENTION.CANCELLED) : notPaid ? MENTION.NOT_PAID : MENTION.PAID);
  if (r.corrects === 'RECEIPT') m.push(MENTION.CORRECTED_INVOICE);
  if (r.corrects === 'CREDIT_NOTE') m.push(MENTION.CORRECTED_CREDIT_NOTE);
  if (r.typServ === 'LVT') m.push(MENTION.PLATFORM);
  if (r.certificateInvalid) m.push(MENTION.INVALID_CERT);
  if (electronic && r.formImpr === 'PEL') m.push(MENTION.ELECTRONIC);
  if (isOffline(r) || !r.mevTransactionNumber) m.push(MENTION.COMMUNICATION_PROBLEM);
  // Footer
  if (r.modImpr === 'DUP') m.push(MENTION.DO_NOT_GIVE);
  if (r.modTrans === 'FOR') m.push(MENTION.TRAINING, MENTION.DO_NOT_GIVE);
  return [...new Set(m)];
}

/**
 * « Gratuit »: sold for nothing. Not what a package or an agreement already includes, nor an item whose price is in its modifiers.
 * A credit note gives back what was paid: nothing, here.
 */
function isFree(r: ReceiptInput, at: number): boolean {
  const { isModifier, kind, inPackage, totalCents, unitPriceCents } = r.lines[at];
  if (isModifier || kind || inPackage || totalCents || unitPriceCents || r.documentKind === 'CREDIT_NOTE' || r.lines.some((l) => l.underContract)) return false;
  const next = r.lines.findIndex((l, i) => i > at && !l.isModifier);
  return r.lines.slice(at + 1, next < 0 ? undefined : next).every((l) => !l.totalCents);
}

export function center(s: string): string {
  if (s.length >= RECEIPT_WIDTH) return s.slice(0, RECEIPT_WIDTH);
  const pad = Math.floor((RECEIPT_WIDTH - s.length) / 2);
  return `${' '.repeat(pad)}${s}`;
}

export function leftRight(left: string, right: string): string {
  const room = RECEIPT_WIDTH - right.length - 1;
  const l = left.length > room ? left.slice(0, room) : left;
  return `${l}${' '.repeat(RECEIPT_WIDTH - l.length - right.length)}${right}`;
}

/**
 * Greedy word wrap over unbreakable tokens, joined by one space; `indent` starts every line after the first. A line is
 * only ever broken between two tokens: the one exception is a single token longer than a whole line, which is cut.
 */
export function wrapTokens(tokens: string[], indent = '', width = RECEIPT_WIDTH): string[] {
  const ind = indent.length < width - 1 ? indent : '';
  const out: string[] = [];
  let cur: string | null = null;
  for (const token of tokens) {
    if (cur !== null && cur.length + 1 + token.length <= width) {
      cur += ` ${token}`;
      continue;
    }
    if (cur !== null) out.push(cur);
    let start = out.length ? ind : '';
    let rest = token;
    while (start.length + rest.length > width) {
      const room = width - start.length;
      out.push(start + rest.slice(0, room));
      rest = rest.slice(room);
      start = ind;
    }
    cur = start + rest;
  }
  if (cur !== null) out.push(cur);
  return out.length ? out : [''];
}

/** Word wrap at the spaces of `s` (never in the middle of a word, a number, a date or a time). */
export function wrap(s: string, indent = '', width = RECEIPT_WIDTH): string[] {
  if (s.length <= width) return [s];
  return wrapTokens(s.split(' ').filter(Boolean), indent, width);
}

/** An item: the amount and tax code on the first line at the right; a long description wraps under itself. */
export function itemLines(prefix: string, description: string, right: string): string[] {
  const room = RECEIPT_WIDTH - right.length - 1 - prefix.length;
  const parts = wrapTokens(description.split(' ').filter(Boolean), '', Math.max(room, 8));
  return parts.map((p, i) => (i === 0 ? leftRight(`${prefix}${p}`, right) : `${' '.repeat(prefix.length)}${p}`));
}

/** The reference to the original transaction; « du <date> <heure> » is kept whole on its own line when it wraps. */
export function referenceLines(ref: { noTrans: string; datTrans: string }): string[] {
  return wrapTokens(['Réf.', ':', 'transaction', ref.noTrans, `du ${displayDatTrans(ref.datTrans)}`]);
}

/**
 * psiDatTrans as printed: AAAAMMJJhhmmss → "AAAA-MM-JJ hh:mm:ss"; any other format as received. PROVEN (annexe VI, 40°): with its
 * offset, « UTC-05:00 », when it is not the one of the device (`utc`): in summer, an hour less than the moment of the sale.
 */
export function displayProcessedAt(v: string, utc: string): string {
  return `${/^\d{14}$/.test(v) ? displayDatTrans(v) : v}${utc === MEV_WEB_UTC ? '' : ` UTC${MEV_WEB_UTC}`}`;
}

/** The top of a document: trade name, street, « Montréal (Québec) H2X 1Y4 » with a postal code that is never cut. */
export function establishmentLines(e: { name: string } & Partial<Address>): string[] {
  const town = [...(e.city ? [...e.city.split(' ').filter(Boolean), '(Québec)'] : []), ...(e.postalCode ? [e.postalCode] : [])];
  return [...wrap(e.name), ...(e.address ? wrap(e.address) : []), ...(town.length ? wrapTokens(town) : [])];
}

export const QR_LINE = center(QR_MARKER);

export function renderText(r: ReceiptInput, mentions: string[], electronic = false): string[] {
  const L: string[] = [];
  const rule = '='.repeat(RECEIPT_WIDTH);
  const dash = '-'.repeat(RECEIPT_WIDTH);
  const creditNote = r.documentKind === 'CREDIT_NOTE';

  // ── Before the first "=" line ──
  // Every free-text line wraps at word boundaries (wrap / wrapTokens): never wider than 42, never a cut word or time.
  L.push(...establishmentLines(r.merchant).map(center));
  L.push(dash);
  L.push(...wrap(`Date : ${displayDatTrans(r.datTrans)} (${r.utc})`));
  L.push(...wrap(`Transaction : ${r.noTrans}`));
  if (r.externalRef) L.push(...wrap(`Commande : ${r.externalRef}`));
  for (const ref of [r.reference, ...(r.otherReferences ?? [])]) if (ref) L.push(...referenceLines(ref));
  L.push(dash);
  const taxes = r.lines.map((line, i) => (isFree(r, i) ? '' : `${line.tax}${line.alcohol ? SPECIFIC_TAX : ''}`));
  const widest = Math.max(...taxes.map((t) => t.length)); // « FPS » next to « FP »: the amounts stay one above the other
  for (const [i, line] of r.lines.entries()) {
    const qty = line.isModifier ? '  + ' : line.kind ? '' : `${line.quantity} x `;
    L.push(...itemLines(qty, line.description, taxes[i] ? `${receiptAmount(line.totalCents)} ${taxes[i].padEnd(widest)}` : FREE));
    for (const detail of line.details ?? []) L.push(...wrapTokens(['  +', ...detail.split(' ').filter(Boolean)], '    '));
  }
  if (taxes.some((t) => t.endsWith(SPECIFIC_TAX))) L.push(creditNote ? INCLUDED_IN_REFUND : INCLUDED);
  L.push(dash);
  L.push(leftRight('Sous-total', receiptAmount(r.subtotalCents)));
  L.push(...wrap(`No TPS : ${r.merchant.noTPS}`));
  L.push(...wrap(`No TVQ : ${r.merchant.noTVQ}`));
  // « Modes de paiement »: on a closing receipt. Before it, nothing has been paid yet.
  if (r.typTrans === 'RFER') L.push(...wrap(`Paiement : ${PAYMENT_LABEL[r.modPai] ?? r.modPai}`));
  if (creditNote) {
    L.push(...(r.creditedTo ? wrap(`Crédité à : ${r.creditedTo}`, '  ') : [`Crédité à : ${'_'.repeat(RECEIPT_WIDTH - 12)}`]));
    // « Si elle diffère de la date de la transmission »: a line to fill by hand on paper, the day it is sent otherwise.
    if (!electronic) L.push(`Date de la remise : ${'_'.repeat(RECEIPT_WIDTH - 20)}`);
    else if (r.givenOn && r.givenOn !== r.datTrans.slice(0, 8)) L.push(`Date de la remise : ${displayDatTrans(r.givenOn).slice(0, 10)}`);
  }

  // ── The block, in Revenu Québec's order ──
  L.push(rule);
  L.push(leftRight(`TPS ${TPS_RATE_LABEL} :`, receiptAmount(r.tpsCents)));
  L.push(leftRight(`TVQ ${TVQ_RATE_LABEL} :`, receiptAmount(r.tvqCents)));
  L.push(leftRight('TOTAL :', receiptAmount(r.totalCents)));
  if (r.adjustCents) L.push(leftRight('Montant ajusté :', receiptAmount(r.adjustCents)), leftRight('Montant dû :', receiptAmount(r.amountDueCents ?? r.totalCents + r.adjustCents)));
  if (r.tipCents) L.push(leftRight('Pourboire :', receiptAmount(r.tipCents)));
  const inBlock = mentions.filter((m) => !FOOTER_MENTIONS.includes(m) && m !== MENTION.COMMUNICATION_PROBLEM);
  inBlock.forEach((m) => L.push(...wrap(m).map(center)));
  L.push(QR_LINE);
  if (electronic) L.push(center(LINK_TEXT));
  const offline = isOffline(r) || !r.mevTransactionNumber;
  L.push(...wrap(offline || !r.mevProcessedAt ? MENTION.COMMUNICATION_PROBLEM : displayProcessedAt(r.mevProcessedAt, r.utc)).map(center));
  L.push(...wrap(offline ? MENTION.COMMUNICATION_PROBLEM : (r.mevTransactionNumber as string)).map(center));
  L.push(...wrap(r.deviceId).map(center));
  L.push(rule);

  // ── Footer ──
  mentions.filter((m) => FOOTER_MENTIONS.includes(m)).forEach((m) => L.push(...wrap(m).map(center)));
  return L;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function htmlOf(lines: string[], svg: string, link: string | null): string {
  const at = lines.indexOf(QR_LINE);
  const before = (at >= 0 ? lines.slice(0, at) : lines).map(esc).join('\n');
  let rest = at >= 0 ? lines.slice(at + 1) : [];
  if (link && rest[0]?.trim() === LINK_TEXT) rest = rest.slice(1);
  return [
    '<div class="qcmev-receipt" style="font-family:monospace;white-space:pre;width:42ch">',
    `<pre style="margin:0">${before}</pre>`,
    `<div class="qcmev-qr" style="width:42ch;text-align:center">${svg}</div>`,
    link ? `<p style="margin:0;text-align:center"><a href="${esc(link)}">${esc(LINK_TEXT)}</a></p>` : '',
    `<pre style="margin:0">${rest.map(esc).join('\n')}</pre>`,
    '</div>',
  ].join('');
}

export async function renderReceipt(r: ReceiptInput): Promise<RenderedReceipt> {
  const qr = await qrPictures(r.qrContent);
  const { svg } = qr;
  const hasElectronic = r.formImpr === 'ELE' || r.formImpr === 'PEL';
  let electronic: RenderedDocument | null = null;
  if (hasElectronic) {
    const mentions = receiptMentions(r, true);
    const lines = renderText(r, mentions, true);
    electronic = { mentions, lines, html: htmlOf(lines, svg, r.qrContent) };
  }
  // Main document: the paper one (PAP, PEL, or NON as a record), the electronic one when there is no paper (ELE).
  const main: RenderedDocument = r.formImpr === 'ELE' && electronic
    ? electronic
    : (() => { const mentions = receiptMentions(r, false); const lines = renderText(r, mentions, false); return { mentions, lines, html: htmlOf(lines, svg, null) }; })();
  return {
    mentions: main.mentions,
    text80mm: main.lines,
    html: main.html,
    electronic,
    qr,
    renderHash: sha256Hex(main.lines.join('\n')),
  };
}

/**
 * <MEV_QR_BASE_URL>?f=<data encrypted with MEV-WEB's certificate>. The data: receipts/qr-data.ts. PROVEN (annexe VI, 39°): in
 * production, the link begins with https://qr.mev-web.ca?f=
 */
export function qrContent(baseUrl: string, encryptedPayload: string): string {
  return `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}f=${encodeURIComponent(encryptedPayload)}`;
}
