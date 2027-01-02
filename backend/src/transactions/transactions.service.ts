/**
 * Issuance of every SEV transaction (staff sales, Food Hub sales, credit notes, reprints, post-invoice changes).
 *
 *   1. checks (operator, device, user registered with UTL, sale rules, a SEV certificate that has not expired: with an
 *      expired one no invoice is produced and nothing is transmitted, 423 certReady);
 *   2. in ONE database transaction, with the device row locked: number (per device per civil day, America/Montreal),
 *      signature chain (signa.preced = previous signature, 88 "=" for the first one), ECDSA signature, internal
 *      SHA-256 audit chain, the Transaction row, an offline-queue entry, and the caller's own rows (idempotency). A request
 *      that issues several documents (split.ts) issues them all there, or none;
 *   3. after commit: send to MEV-WEB, after any transaction still waiting on that device (after an outage: in a batch, transLot).
 * A network failure never makes a transaction REJECTED: it stays signed and queued (offline mode, 48 h limit).
 * Changes after invoicing always create new, referenced transactions (credit note and/or new receipt).
 */
import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  AuditEventType,
  CertificateType,
  Device,
  DocumentKind,
  LogSeverity,
  MevStatus,
  ModificationType,
  Operator,
  PrintMode,
  Prisma,
  QueueStatus,
  SEVUser,
  Transaction,
  TransactionItem,
  TransactionStatus,
  UserRole,
} from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { canonicalJson } from '../common/canonical-json';
import { lineTotal, mevAmount, TaxCode } from '../common/money';
import { safeErrorMessage } from '../common/redact';
import { civilTime } from '../common/time';
import { FIRST_PRECED, GENESIS_HASH, nextHashChain } from '../crypto/ecdsa';
import { lockForSale } from '../certificates/certificate-lock';
import { CertificatesService, DeviceNotReadyError } from '../certificates/certificates.service';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { MevUnreachableError, MevWebService } from '../mev-web/mev-web.service';
import { classifyErrors, TransActu, TransCore } from '../mev-web/mev-web.types';
import { PrismaService } from '../prisma/prisma.service';
import { encryptQrPayload } from '../crypto/qr-crypto';
import { activityOf, Establishment, establishmentOf } from '../receipts/establishment';
import { invoiceQrData } from '../receipts/qr-data';
import { qrContent } from '../receipts/receipt-renderer';
import { correctionOf } from '../receipts/receipt.service';
import { maskRecipient } from '../reports/user-report-renderer';
import { assertTransActu, assertTransCore, InvalidMevPayloadError } from '../mev-web/payload-validator';
import { refreshBill } from './bill-state';
import type { Contract } from './item-details';
import { COUNTS, settle, settleDoneAgain, settleIfReplaced } from './refused-state';
import { assertRefundedOnce, CORRECTING, leftToRefund, REFUNDING, refundOf, restoreSaleAfterRefusal } from './refunds';
import { amountDue, assertSaleRules, buildTransCore, paidInCash, PaymentCode, SaleDraft, SaleLine, SaleRuleError, saleTotals, SaleTotals, supportAfter } from './trans-builder';
import type { SameRequest } from './same-request';

export type TxWithItems = Transaction & { items: TransactionItem[] };

export interface IssueRequest {
  operatorId: string;
  deviceId: string;
  userId: string;
  draft: SaleDraft;
  relatedTransactionId?: string | null;
  /** A bill that took in other additions refers to the initial transaction of each of them too (bill-state.ts, revisionOf). */
  alsoRefersTo?: Transaction[];
  externalRef?: string | null;
  occurredAt?: Date | null;
  modification?: { type: ModificationType; originalId: string; reason?: string | null; previous?: unknown; next?: unknown };
  /** Credit note: the customer's name, when it is given. */
  creditedTo?: string | null;
  /** The staff request behind it, for once(). */
  request?: SameRequest;
  /** The refused document that it does again (refused.ts). */
  redoOf?: string;
  /** For an addition that comes out of another one: the first version of the addition that was split (split.ts). */
  splitFromId?: string | null;
  /** More documents, signed right after this one: all of them are issued, or none is. On the same device, unless it says another. */
  together?: Array<Pick<IssueRequest, 'draft' | 'splitFromId' | 'relatedTransactionId' | 'alsoRefersTo' | 'externalRef' | 'inTx'> & { deviceId?: string }>;
  /** Devices whose bills are decided about without signing anything there (group.ts). */
  alsoLocks?: string[];
  /** Runs inside the same database transaction once the Transaction row exists (e.g. the idempotency row). */
  inTx?: (tx: Prisma.TransactionClient, created: Transaction) => Promise<void>;
}

/** What the staff routes answer. */
export type Issued = Pick<IssueResult, 'transaction' | 'warnings'>;

export interface IssueResult {
  transaction: TxWithItems;
  /** What `together` asked for, in order. */
  others: Transaction[];
  totals: SaleTotals;
  warnings: string[];
}

/** What signs every document of one request. */
interface Signing {
  operator: Operator;
  device: Device;
  user: SEVUser;
  material: Awaited<ReturnType<CertificatesService['signingMaterial']>>;
  mevWebCertPem: string;
}

export class LocationNotReadyError extends Error {
  constructor(public readonly field: string, message: string) {
    super(message);
  }
}

/** The certificate read for a sale is being replaced (`busy`), or just was, before the sale could be signed. */
class CertificateChangedError extends Error {
  constructor(readonly busy: boolean) {
    super('the certificate of this device is being replaced');
  }
}
/** A replacement lasts one exchange with MEV-WEB: a sale waits for it this long, then says so. */
const REPLACEMENT_MAX_MS = 30_000;
const REPLACEMENT_RETRY_MS = 200;

const KIND_TO_DB: Record<SaleDraft['documentKind'], DocumentKind> = {
  RECEIPT: DocumentKind.RECEIPT,
  CREDIT_NOTE: DocumentKind.CREDIT_NOTE,
  ADDITION: DocumentKind.ADDITION,
  ESTIMATE: DocumentKind.ESTIMATE,
  QUOTE: DocumentKind.QUOTE,
};

/** Nothing is paid on an addition, an estimate or a quote: there is nothing to credit, and its closing receipt comes first. */
function assertReceipt(tx: Transaction): void {
  if (tx.transactionType !== 'RFER') throw new BadRequestException('Only a receipt can be changed after invoicing: close the addition, the estimate or the quote first (POST /api/transactions/:id/close)');
  if (tx.printMode !== 'FAC') throw new BadRequestException('Only the original receipt can be changed after invoicing: not a copy, nor a sale left unpaid or cancelled');
}

/** A line of a credit note. A part of a discount or of a fee has no price of its own: its amount is its price. */
const givenBack = (l: SaleLine, refundsItemId: string): SaleLine => ({ ...l, unitPriceCents: -(l.kind ? l.totalCents : l.unitPriceCents), totalCents: -l.totalCents, refundsItemId, ofLine: null });

@Injectable()
export class TransactionsService {
  private readonly logger = new Logger('Transactions');
  private readonly deviceLocks = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
    private readonly certificates: CertificatesService,
    private readonly mevWeb: MevWebService,
    private readonly audit: AuditLogService,
  ) {}

  // ─── Issue ─────────────────────────────────────────────────────────────────

  async issue(req: IssueRequest): Promise<IssueResult> {
    const giveUpAt = Date.now() + REPLACEMENT_MAX_MS;
    for (;;) {
      try {
        return await this.issueOnce(req);
      } catch (e) {
        // Nothing was written: the sale is signed again from the start, with the certificate then in force.
        if (!(e instanceof CertificateChangedError)) throw e;
        if (Date.now() > giveUpAt) throw new LocationNotReadyError('certReady', 'the certificate of this device is being renewed: try again in a moment');
        if (e.busy) await new Promise((done) => setTimeout(done, REPLACEMENT_RETRY_MS));
      }
    }
  }

  private async issueOnce(req: IssueRequest): Promise<IssueResult> {
    const { operatorId, deviceId, userId, draft } = req;
    const all: IssueRequest[] = [req, ...(req.together ?? []).map((t) => ({ externalRef: req.externalRef, ...t, operatorId, userId, deviceId: t.deviceId ?? deviceId }))];
    const deviceIds = [...new Set(all.map((r) => r.deviceId))];
    const [operator, user, ...devices] = await Promise.all([
      this.prisma.operator.findUnique({ where: { id: operatorId } }),
      this.prisma.sEVUser.findFirst({ where: { id: userId, operatorId } }),
      ...deviceIds.map((id) => this.prisma.device.findFirst({ where: { id, operatorId } })),
    ]);
    if (!operator) throw new NotFoundException('Operator not found');
    for (const device of devices) {
      if (!device || !device.isActive) throw new LocationNotReadyError('deviceReady', 'device not found or inactive');
      if (!device.fileNumber) throw new LocationNotReadyError('deviceReady', 'device has no mandatory-billing file number');
    }
    if (operator.environment !== this.cfg.mevEnvironment) {
      throw new LocationNotReadyError('certReady', `operator is set up for ${operator.environment}, server runs ${this.cfg.mevEnvironment}`);
    }
    if (!user || !user.isActive || !user.mevUserName || !user.mevRegisteredAt) {
      throw new LocationNotReadyError('usersReady', 'user is not registered with MEV-WEB (UTL)');
    }
    const related = await Promise.all(all.map(async ({ relatedTransactionId: id }) => {
      const tx = id ? await this.prisma.transaction.findFirst({ where: { id, operatorId } }) : null;
      if (id && !tx) throw new NotFoundException('Referenced transaction not found');
      return tx;
    }));

    const totals = saleTotals(draft);
    for (const r of all) assertSaleRules(r.draft, saleTotals(r.draft));
    const warnings: string[] = [];
    if (totals.taxGap) warnings.push('taxGap');

    const signing = new Map<string, Signing>();
    for (const device of devices as Device[]) signing.set(device.id, { operator, user, device, ...(await this.signingWith(operatorId, userId, device.id)) });

    const [created, ...others] = await this.prisma.$transaction(
      async (tx) => {
        // No certificate can be replaced until these documents are stored; if one just was, its `material` is the old one.
        for (const [id, { material }] of signing) {
          if (!(await lockForSale(tx, id))) throw new CertificateChangedError(true);
          if (!(await tx.certificate.count({ where: { deviceId: id, type: CertificateType.SEV, isActive: true, thumbprint: material.thumbprint } }))) throw new CertificateChangedError(false);
        }
        // Always in the same order: two requests about the same two devices never wait for each other.
        for (const id of [...new Set([...deviceIds, ...(req.alsoLocks ?? [])])].sort()) await tx.$queryRaw`SELECT id FROM "Device" WHERE id = ${id} FOR UPDATE`;
        if (req.redoOf) await settle(tx, req.redoOf);
        const issued: Transaction[] = [];
        for (const [i, r] of all.entries()) issued.push(await this.sign(tx, signing.get(r.deviceId) as Signing, r, related[i]));
        return issued;
      },
      { timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );

    for (const t of [created, ...others]) {
      await this.audit.log({
        operatorId,
        eventType: AuditEventType.TRANSACTION_CREATED,
        userId,
        deviceId: t.deviceId,
        entityId: t.id,
        entityType: 'Transaction',
        description: `transaction ${t.noTrans} (${t.transactionType}/${t.printMode}${t.documentKind === DocumentKind.CREDIT_NOTE ? ', credit note' : ''}) signed`,
        // No payment came in: the activity log says who declared it.
        ...(t.printMode === PrintMode.PSP || t.printMode === PrintMode.ANN ? { severity: LogSeverity.WARNING, metadata: { action: (t.printMode === PrintMode.PSP ? 'leftUnpaid' : t.relatedTransactionId ? 'billCancelled' : 'saleAbandoned') satisfies AuditAction } } : {}),
      });
    }

    for (const id of deviceIds) await this.submitDevice(id);
    const transaction = await this.prisma.transaction.findUniqueOrThrow({ where: { id: created.id }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
    if (transaction.mevStatus === MevStatus.OFFLINE_PENDING) warnings.push('offline');
    return { transaction, others, totals, warnings };
  }

  /** The key of a device and the certificate that encrypts its QR codes, when it may still produce invoices. */
  private async signingWith(operatorId: string, userId: string, deviceId: string): Promise<Pick<Signing, 'material' | 'mevWebCertPem'>> {
    let material;
    try {
      material = await this.certificates.signingMaterial(deviceId);
    } catch (e) {
      if (e instanceof DeviceNotReadyError) throw new LocationNotReadyError(e.field, e.message);
      throw e;
    }
    // PROVEN (« Obtention et suppression d'un ou plusieurs certificats numériques », Expiration): with an expired
    // certificate the SEV can neither transmit nor « produire et remettre de factures ». No invoice is signed until the
    // certificate is replaced (CRT REM: POST /api/certificates/renew, or the nightly job before it expires).
    if (material.expired) {
      await this.audit.log({ operatorId, eventType: AuditEventType.MEV_ERROR, severity: LogSeverity.CRITICAL, userId, deviceId, description: 'invoice refused: the SEV certificate of this device has expired (renew it)', metadata: { validUntil: material.validUntil?.toISOString() ?? null } });
      throw new LocationNotReadyError('certReady', 'the SEV certificate of this device has expired: no invoice can be produced until it is renewed (CRT REM)');
    }
    // SW-76 §4.2.1: the QR link data is encrypted with MEV-WEB's certificate (returned by CRT). No certificate, no invoice.
    const mevWebCertPem = await this.certificates.mevWebCertificate(deviceId);
    if (!mevWebCertPem) throw new LocationNotReadyError('certReady', 'no MEV-WEB certificate to encrypt the QR code (run CRT again)');
    return { material, mevWebCertPem };
  }

  /** One more link in the chain of the device, whose row issue() has locked: the number, the signature, the rows. */
  private async sign(tx: Prisma.TransactionClient, { operator, device, user, material, mevWebCertPem }: Signing, req: IssueRequest, related: Transaction | null): Promise<Transaction> {
    const { operatorId, deviceId, userId, draft } = req;
    const totals = saleTotals(draft);
    const isCopy = draft.modImpr === 'RPR' || draft.modImpr === 'DUP'; // it says what the original says
    const dev = await tx.device.findUniqueOrThrow({ where: { id: deviceId } });
    const prev = dev.lastSeq > 0 ? await tx.transaction.findUnique({ where: { deviceId_deviceSeq: { deviceId, deviceSeq: dev.lastSeq } } }) : null;
    const now = civilTime(new Date());
    const max = await tx.transaction.aggregate({ where: { deviceId, civilDate: now.civilDate }, _max: { transactionNumber: true } });
    const number = (max._max.transactionNumber ?? 0) + 1;
    const noTrans = String(number); // SPEC: noTrans format (length, padding) per SW-73.
    // PROVEN (Règlement sur la TVQ, 350.60.4R5, 2°): a wrong receipt is first reversed, by a transaction that identifies it; the right
    // one identifies that new transaction. It also refers to the wrong receipt (« Utilisation de références »): see SPEC_GAPS #43.
    const corrects = correctionOf({ transactionType: draft.typTrans, printMode: draft.modImpr, documentKind: KIND_TO_DB[draft.documentKind], related }) === 'RECEIPT';
    const reversal = corrects && related ? await tx.transaction.findFirst({ where: { relatedTransactionId: related.id, ...REFUNDING }, orderBy: { createdAt: 'desc' } }) : null;
    const preced = prev?.signature ?? FIRST_PRECED;
    const establishment = (isCopy && (related?.establishment as unknown as Establishment | null)) || establishmentOf(operator, device);

    const { core, signedString } = buildTransCore(
      draft,
      {
        noTrans,
        datTrans: now.datTrans,
        utc: now.utc, // offset in force at datTrans (SPEC_GAPS #30); not the certificate's address UTC
        datActu: now.datTrans,
        nomUtil: user.mevUserName as string,
        preced,
        refs: [...(related ? [related] : []), ...(reversal ? [reversal] : []), ...(req.alsoRefersTo ?? [])],
      },
      { noTPS: operator.noTPS, noTVQ: operator.noTVQ, establishment },
    );
    const signature = await material.sign(signedString);
    const full: TransCore = { ...core, signa: { actu: signature, preced, datActu: now.datTrans } };
    // Never store (and later send) a transaction that would fail the runtime check.
    assertTransCore(full);
    const hashChain = nextHashChain(prev?.hashChain ?? GENESIS_HASH, canonicalJson(full));
    const qr = qrContent(this.cfg.qrBaseUrl, encryptQrPayload(mevWebCertPem, invoiceQrData(full, { noTPS: operator.noTPS, noTVQ: operator.noTVQ, thumbprint: material.thumbprint })));

    const row = await tx.transaction.create({
      data: {
        operatorId,
        deviceId,
        userId,
        transactionNumber: number,
        noTrans,
        civilDate: now.civilDate,
        datTrans: now.datTrans,
        utcOffset: now.utc,
        deviceSeq: dev.lastSeq + 1,
        transactionType: draft.typTrans,
        documentKind: KIND_TO_DB[draft.documentKind],
        transactionMode: draft.modTrans,
        printMode: draft.modImpr,
        printFormat: draft.formImpr,
        serviceType: draft.typServ ?? null,
        tableNumber: draft.noTabl ?? null,
        numberOfCovers: draft.nbClint ?? null,
        ecommerce: draft.ecommerce,
        paymentMode: draft.modPai,
        subtotalCents: totals.subtotalCents,
        tpsCents: totals.tpsCents,
        tvqCents: totals.tvqCents,
        totalCents: totals.totalCents,
        tipCents: draft.tipCents || null,
        adjustCents: draft.adjustCents || null,
        amountDueCents: draft.adjustCents ? amountDue(draft, totals.totalCents) : null,
        signature,
        previousSignature: preced,
        signedAt: now.datTrans,
        hashChain,
        requestJson: full as unknown as Prisma.InputJsonValue,
        qrContent: qr,
        relatedTransactionId: related?.id ?? null,
        replaces: draft.replaces ?? 0,
        redoOfId: req.redoOf,
        splitFromId: req.splitFromId,
        externalRef: req.externalRef ?? null,
        occurredAt: req.occurredAt ?? null,
        establishment: { ...establishment },
        creditedTo: (isCopy ? related?.creditedTo : req.creditedTo) ?? null,
        requestKey: req.request?.key,
        requestHash: req.request?.hash,
        mevStatus: MevStatus.PENDING,
        items: {
          create: draft.lines.map((l, i) => ({
            ref: l.ref ?? null,
            description: l.description,
            quantity: l.quantity,
            unitPriceCents: l.unitPriceCents,
            totalCents: l.totalCents,
            tax: l.tax,
            activity: l.activity,
            isModifier: !!l.isModifier,
            refundsItemId: l.refundsItemId ?? null,
            kind: l.kind,
            percent: l.percent,
            ofLine: l.ofLine,
            inPackage: !!l.inPackage,
            details: l.details,
            drinks: l.drinks || null,
            alcohol: !!l.alcohol,
            contract: l.contract ? { ...l.contract } : undefined,
            sortOrder: i,
          })),
        },
      },
    });
    await tx.device.update({ where: { id: deviceId }, data: { lastSeq: dev.lastSeq + 1 } });
    await tx.offlineQueue.create({ data: { deviceId, transactionId: row.id, status: QueueStatus.PENDING } });
    if (req.modification) {
      await tx.transactionModification.create({
        data: {
          transactionId: req.modification.originalId,
          resultTransactionId: row.id,
          modificationType: req.modification.type,
          description: `${req.modification.type} → transaction ${noTrans}`,
          previousValue: (req.modification.previous ?? undefined) as Prisma.InputJsonValue | undefined,
          newValue: (req.modification.next ?? undefined) as Prisma.InputJsonValue | undefined,
          reason: req.modification.reason ?? null,
          performedByUserId: userId,
        },
      });
    }
    if (req.inTx) await req.inTx(tx, row);
    if (draft.typTrans !== 'RFER' || related) await refreshBill(tx, row.id);
    if (related && !req.redoOf) await settleDoneAgain(tx, row, related);
    return row;
  }

  /**
   * What a staff request issues, once however many times it is sent: again, it gets the transaction it has already issued, as
   * it is now. Looked for first (a second credit note would be refused), and again when the request fails, because the same
   * one may have gone through at the same instant: the unique index (operatorId, requestKey) decides between the two.
   * `issue` passes `request` on to the transaction it creates.
   */
  async once(operatorId: string, request: SameRequest | undefined, issue: () => Promise<Issued>): Promise<Issued> {
    if (!request) return issue();
    const before = await this.issuedBy(operatorId, request);
    if (before) return before;
    try {
      return await issue();
    } catch (e) {
      const meanwhile = await this.issuedBy(operatorId, request);
      if (!meanwhile) throw e;
      return meanwhile;
    }
  }

  private async issuedBy(operatorId: string, request: SameRequest): Promise<Issued | null> {
    const tx = await this.prisma.transaction.findUnique({ where: { operatorId_requestKey: { operatorId, requestKey: request.key } } });
    if (!tx) return null;
    if (tx.requestHash !== request.hash) {
      throw new ConflictException({ statusCode: 409, error: 'already_issued', message: `This request was changed after it had issued transaction ${tx.noTrans}`, id: tx.id, noTrans: tx.noTrans, datTrans: tx.datTrans });
    }
    if (tx.mevStatus === MevStatus.PENDING) await this.submitDevice(tx.deviceId); // the first request is waiting for MEV-WEB, or never got there
    const transaction = await this.loadOwned(operatorId, tx.id);
    return { transaction, warnings: transaction.mevStatus === MevStatus.OFFLINE_PENDING ? ['offline'] : [] };
  }

  // ─── Submission (online, offline, batch) ──────────────────────────────────

  /** Sends every waiting transaction of the device, in chain order: one by one (transActu), or in batches after an outage (transLot). */
  async submitDevice(deviceId: string): Promise<{ sent: number; accepted: number; offline: boolean }> {
    const previous = this.deviceLocks.get(deviceId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(() => this.submitDeviceNow(deviceId));
    this.deviceLocks.set(deviceId, run);
    try {
      return await run;
    } finally {
      if (this.deviceLocks.get(deviceId) === run) this.deviceLocks.delete(deviceId);
    }
  }

  /**
   * Offline-mode semantics (SW-76 §4.7), per device:
   *  - MEV-WEB unreachable (network, timeout, 5xx): nothing is lost or rejected; the transactions stay signed and
   *    queued (OFFLINE_PENDING), the device enters offline mode (offlineSince, audit OFFLINE_MODE_ACTIVATED);
   *  - then the queue is sent in chain order, in batches (transLot) of up to 100, until it is empty or a batch fails;
   *    a transaction refused by MEV-WEB is REJECTED and its queue entry FAILED (audit MEV_ERROR), never retried;
   *  - every answer is written back to its Transaction row (MEV number psiNoTrans, psiDatTrans, errors);
   *  - a stored transaction that fails the runtime check is never sent: REJECTED + FAILED + CRITICAL audit, and the
   *    flush stops there so the chain order is kept;
   *  - the device goes back online only once its queue is empty (audit BATCH_SUBMITTED for each transLot, and while
   *    offline, then OFFLINE_MODE_DEACTIVATED with the offline duration; lastSyncAt set).
   */
  private async submitDeviceNow(deviceId: string): Promise<{ sent: number; accepted: number; offline: boolean }> {
    let sent = 0;
    let accepted = 0;
    for (let round = 0; round < 50; round++) {
      const r = await this.submitBatch(deviceId);
      sent += r.sent;
      accepted += r.accepted;
      if (r.offline) return { sent, accepted, offline: true };
      // Expired certificate: nothing may be transmitted; the queue waits for the renewal (no sync, no lastSyncAt).
      if (r.certificateExpired) return { sent, accepted, offline: false };
      // Stop when nothing was sent, or nothing moved (every item answered "not sent": next flush). Unless others wait behind the
      // one that MEV-WEB wants with the next: here they are.
      if (!r.sent || r.halted || (!r.settled && !r.behind)) break;
    }
    await this.syncDeviceState(deviceId);
    return { sent, accepted, offline: false };
  }

  /**
   * One transActu / transLot. `settled` = transactions accepted or rejected (they leave the queue).
   * `certificateExpired` = nothing was sent because the device certificate has expired (PROVEN: an expired certificate
   * cannot transmit). The transactions signed before the expiry stay queued, untouched, and go out after the renewal.
   */
  private async submitBatch(deviceId: string): Promise<{ sent: number; accepted: number; settled: number; offline: boolean; halted: boolean; certificateExpired?: boolean; behind?: boolean }> {
    const entries = await this.prisma.offlineQueue.findMany({
      where: { deviceId, status: QueueStatus.PENDING, transactionId: { not: null } },
      include: { transaction: true },
      orderBy: { transaction: { deviceSeq: 'asc' } },
      take: 100,
    });
    const waiting = entries.filter((e) => e.transaction).sort((a, b) => a.transaction!.deviceSeq - b.transaction!.deviceSeq).slice(0, 100);
    if (!waiting.length) return { sent: 0, accepted: 0, settled: 0, offline: false, halted: false };

    const device = await this.prisma.device.findUniqueOrThrow({ where: { id: deviceId }, include: { operator: true } });
    // PROVEN (« Transmission des renseignements exigés »): the errors of a batch are shown only in « Mon dossier pour les
    // entreprises ». So a batch is for an outage, or for what MEV-WEB asked to send again with the next one; two sales of the
    // same moment go one after the other, each with its own answer.
    const inBatch = device.offlineMode || waiting.some((e) => e.transaction!.mevStatus === MevStatus.RETRY_BATCH);
    const ordered = inBatch ? waiting : waiting.slice(0, 1);
    const op = device.operator;
    const now = new Date();

    // Runtime check of every stored transaction, in chain order; the first invalid one is refused locally and the
    // batch stops just before it.
    const pending: typeof ordered = [];
    const trans: TransActu[] = [];
    let halted = false;
    for (const e of ordered) {
      const t = { ...(e.transaction!.requestJson as Record<string, unknown>), noDossFO: device.fileNumber ?? '', noTPS: op.noTPS, noTVQ: op.noTVQ };
      try {
        assertTransActu(t);
      } catch (err) {
        const problems = err instanceof InvalidMevPayloadError ? err.problems : [safeErrorMessage(err)];
        await this.refuse(deviceId, e, { mevErrors: [{ id: 'QCMEV-PAYLOAD', mess: problems.join('; ').slice(0, 500), codRetour: 'LOCAL' }] as unknown as Prisma.InputJsonValue }, `invalid stored transaction: ${problems.join('; ')}`, now);
        await this.audit.log({ operatorId: op.id, eventType: AuditEventType.MEV_ERROR, severity: LogSeverity.CRITICAL, deviceId, entityId: e.transactionId, entityType: 'Transaction', description: `transaction ${e.transaction!.noTrans} not sent: the stored transaction fails the runtime check`, metadata: { problems } });
        halted = true;
        break;
      }
      // Numbering restarts each civil day. A batch spanning midnight may contain "1" twice, while replies only
      // identify noTrans: split before the duplicate so no response can be written onto the wrong fiscal record.
      if (trans.some((previous) => previous.noTrans === t.noTrans)) break;
      pending.push(e);
      trans.push(t);
    }
    if (!pending.length) return { sent: 0, accepted: 0, settled: 1, offline: false, halted };

    const material = await this.certificates.signingMaterial(deviceId);
    if (material.expired) {
      this.logger.warn(`device ${device.serialNumber}: certificate expired, ${pending.length} queued transaction(s) wait for the renewal`);
      await this.prisma.offlineQueue.updateMany({ where: { id: { in: pending.map((e) => e.id) } }, data: { errorMessage: 'certificate expired: waiting for the renewal (CRT REM)' } });
      return { sent: 0, accepted: 0, settled: 0, offline: false, halted, certificateExpired: true };
    }
    // Written before anything leaves, and lifted only with what the answer says: if the process stops in between, nobody knows
    // whether MEV-WEB has them. A sending that got no answer before this one leaves its doubt.
    const firstTry = pending.filter((e) => !e.transaction!.maybeReceived).map((e) => e.transactionId as string);
    await this.prisma.$transaction([
      this.prisma.offlineQueue.updateMany({ where: { id: { in: pending.map((e) => e.id) } }, data: { lastAttemptAt: now, attempts: { increment: 1 } } }),
      this.prisma.transaction.updateMany({ where: { id: { in: firstTry } }, data: { maybeReceived: true } }),
    ]);

    let results;
    try {
      results = await this.mevWeb.sendTransactions({ id: op.id, noTPS: op.noTPS, noTVQ: op.noTVQ }, material, trans);
    } catch (e) {
      if (!(e instanceof MevUnreachableError)) throw e;
      if (!e.maybeReceived) await this.prisma.transaction.updateMany({ where: { id: { in: firstTry } }, data: { maybeReceived: false } });
      // Those behind it too: several documents can be signed at once (split.ts), and each one says that it was not sent.
      await this.prisma.transaction.updateMany({
        where: { id: { in: waiting.map((w) => w.transactionId as string) }, mevStatus: MevStatus.PENDING },
        data: { mevStatus: MevStatus.OFFLINE_PENDING },
      });
      if (!device.offlineMode) {
        await this.prisma.device.update({ where: { id: deviceId }, data: { offlineMode: true, offlineSince: now } });
        await this.audit.log({ operatorId: op.id, eventType: AuditEventType.OFFLINE_MODE_ACTIVATED, severity: LogSeverity.WARNING, deviceId, description: `MEV-WEB unreachable: device ${device.serialNumber} in offline mode (transactions signed locally, sent within 48 h)`, metadata: { offlineSince: now.toISOString(), reason: e.message } });
      }
      await this.prisma.offlineQueue.updateMany({ where: { id: { in: pending.map((p) => p.id) } }, data: { errorMessage: e.message } });
      return { sent: pending.length, accepted: 0, settled: 0, offline: true, halted };
    }

    let accepted = 0;
    let rejected = 0;
    for (const [i, entry] of pending.entries()) {
      const r = results[i] ?? {};
      const outcome = classifyErrors(r.listErr);
      const txId = entry.transactionId as string;
      const maybeReceived = !firstTry.includes(txId);
      if (outcome === 'accepted') {
        accepted++;
        await this.prisma.$transaction([
          this.prisma.transaction.update({
            where: { id: txId },
            data: {
              mevStatus: MevStatus.ACCEPTED,
              mevTransactionNumber: r.psiNoTrans ?? null,
              mevProcessedAt: r.psiDatTrans ?? null,
              mevSubmittedAt: now,
              mevResponse: r as unknown as Prisma.InputJsonValue,
              mevErrors: Prisma.DbNull,
              maybeReceived: false,
            },
          }),
          this.prisma.offlineQueue.update({ where: { id: entry.id }, data: { status: QueueStatus.COMPLETED, processedAt: now, errorMessage: null } }),
        ]);
      } else if (outcome === 'retry_batch') {
        await this.prisma.transaction.update({ where: { id: txId }, data: { mevStatus: MevStatus.RETRY_BATCH, maybeReceived, mevErrors: (r.listErr ?? []) as unknown as Prisma.InputJsonValue } });
      } else {
        rejected++;
        await this.refuse(deviceId, entry, { mevSubmittedAt: now, maybeReceived, mevErrors: (r.listErr ?? []) as unknown as Prisma.InputJsonValue }, (r.listErr ?? []).map((x) => `${x.codRetour} ${x.id}`).join(', '), now);
        await this.audit.log({ operatorId: op.id, eventType: AuditEventType.MEV_ERROR, severity: LogSeverity.ERROR, deviceId, entityId: txId, entityType: 'Transaction', description: `transaction ${entry.transaction!.noTrans} rejected by MEV-WEB`, metadata: { errors: r.listErr ?? [] } });
      }
    }
    if (device.offlineMode || pending.length > 1) {
      await this.audit.log({
        operatorId: op.id,
        eventType: AuditEventType.BATCH_SUBMITTED,
        severity: rejected ? LogSeverity.WARNING : LogSeverity.INFO,
        deviceId,
        description: `waiting transactions sent: ${pending.length} transaction(s), ${accepted} accepted, ${rejected} rejected`,
        metadata: { sent: pending.length, accepted, rejected },
      });
    }
    return { sent: pending.length, accepted, settled: accepted + rejected, offline: false, halted, behind: !inBatch && waiting.length > 1 };
  }

  /** REJECTED, never sent again. When it was a bill or its receipt, what still waits for a receipt changes; a credit note gave nothing back. */
  private refuse(deviceId: string, entry: { id: string; transactionId: string | null }, data: Prisma.TransactionUpdateInput, reason: string, now: Date): Promise<void> {
    const id = entry.transactionId as string;
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Device" WHERE id = ${deviceId} FOR UPDATE`; // as issue() does: see bill-state.ts
        await tx.transaction.update({ where: { id }, data: { ...data, mevStatus: MevStatus.REJECTED } });
        await tx.offlineQueue.update({ where: { id: entry.id }, data: { status: QueueStatus.FAILED, processedAt: now, errorMessage: reason.slice(0, 500) } });
        await refreshBill(tx, id);
        await settleIfReplaced(tx, id);
        await restoreSaleAfterRefusal(tx, id);
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
  }

  /** After a successful exchange: lastSyncAt, and back online only when nothing is left in the device's queue. */
  private async syncDeviceState(deviceId: string): Promise<void> {
    const device = await this.prisma.device.findUniqueOrThrow({ where: { id: deviceId } });
    const remaining = await this.prisma.offlineQueue.count({ where: { deviceId, status: QueueStatus.PENDING } });
    const now = new Date();
    if (device.offlineMode && remaining === 0) {
      await this.prisma.device.update({ where: { id: deviceId }, data: { offlineMode: false, offlineSince: null, lastSyncAt: now } });
      await this.audit.log({
        operatorId: device.operatorId,
        eventType: AuditEventType.OFFLINE_MODE_DEACTIVATED,
        deviceId,
        description: `device ${device.serialNumber} back online (offline queue empty)`,
        metadata: { offlineSince: device.offlineSince?.toISOString() ?? null, backOnlineAt: now.toISOString(), offlineDurationMs: device.offlineSince ? now.getTime() - device.offlineSince.getTime() : null },
      });
    } else if (!device.offlineMode) {
      await this.prisma.device.update({ where: { id: deviceId }, data: { lastSyncAt: now } });
    }
  }

  // ─── Credit notes, reprints, post-invoice changes ─────────────────────────

  async loadOwned(operatorId: string, id: string): Promise<TxWithItems> {
    const tx = await this.prisma.transaction.findFirst({ where: { id, operatorId }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
    if (!tx) throw new NotFoundException('Transaction not found');
    return tx;
  }

  /**
   * An original that a new transaction may reference (credit note, reprint, post-invoice change, corrected invoice).
   * The reference (refs: noTrans, datTrans, avantTax) is the original's own, fixed when it was signed, so an original
   * still waiting in the offline queue can be referenced: the new transaction is signed at once and queued behind it
   * (chain order). An original REJECTED by MEV-WEB cannot be referenced.
   */
  async loadReferenceable(operatorId: string, id: string): Promise<TxWithItems> {
    const tx = await this.loadOwned(operatorId, id);
    if (tx.mevStatus === MevStatus.REJECTED) throw new BadRequestException('The referenced transaction was rejected by MEV-WEB: there is nothing to reference');
    return tx;
  }

  /** « Facture corrigée »: the receipt being corrected must be an original receipt that has been credited. Returns its id. */
  async assertCorrectable(operatorId: string, id: string): Promise<string> {
    const tx = await this.loadReferenceable(operatorId, id);
    if (tx.documentKind !== DocumentKind.RECEIPT || tx.printMode !== 'FAC') throw new BadRequestException('Only an original receipt can be corrected');
    if (tx.status !== TransactionStatus.CREDITED && tx.status !== TransactionStatus.PARTIALLY_CREDITED) {
      throw new BadRequestException('Credit the receipt first (credit note), then issue the corrected receipt');
    }
    return tx.id;
  }

  /** The sub-sector of what a register sells. One that is not found is refused later, when the sale is issued. */
  async activityOf(operatorId: string, deviceId: string): Promise<'RES' | 'BAR'> {
    return activityOf(await this.prisma.device.findFirst({ where: { id: deviceId, operatorId }, select: { barPermit: true } }));
  }

  /** Lines of an existing transaction as sale lines. */
  linesOf(tx: Pick<TxWithItems, 'items'>): SaleLine[] {
    return tx.items.map((i) => ({
      ref: i.ref ?? undefined,
      description: i.description,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      totalCents: i.totalCents,
      tax: i.tax as TaxCode,
      activity: i.activity,
      isModifier: i.isModifier,
      kind: i.kind,
      percent: i.percent,
      ofLine: i.ofLine,
      inPackage: i.inPackage,
      details: i.details,
      drinks: i.drinks,
      alcohol: i.alcohol,
      contract: i.contract as unknown as Contract | null,
    }));
  }

  /** Amount already credited on an original sale (negative or 0). */
  async creditedSoFar(originalId: string): Promise<number> {
    const agg = await this.prisma.transaction.aggregate({ where: { relatedTransactionId: originalId, ...REFUNDING }, _sum: { subtotalCents: true } });
    return agg._sum.subtotalCents ?? 0;
  }

  /** The credit notes of a sale that count, with what each of their lines gives back (refunds.ts). */
  private refundsOf(saleId: string, db: Prisma.TransactionClient = this.prisma) {
    return db.transaction.findMany({ where: { relatedTransactionId: saleId, ...REFUNDING }, include: { items: true } });
  }

  /**
   * For the page of a document: what it refers to; for a sale, its credit notes, what is left to refund, and the receipt that
   * corrects it; the refused document that it does again, or the one that does it again.
   */
  async linksOf(tx: TxWithItems) {
    const link = { id: true, noTrans: true, datTrans: true, documentKind: true, printMode: true, transactionType: true, totalCents: true, mevStatus: true } satisfies Prisma.TransactionSelect;
    const sold = tx.documentKind === DocumentKind.RECEIPT && tx.printMode === PrintMode.FAC;
    const [related, creditNotes, counted, correctedBy, redo] = await Promise.all([
      tx.relatedTransactionId ? this.prisma.transaction.findUnique({ where: { id: tx.relatedTransactionId }, select: link }) : null,
      sold ? this.prisma.transaction.findMany({ where: { relatedTransactionId: tx.id, documentKind: DocumentKind.CREDIT_NOTE, printMode: PrintMode.FAC }, orderBy: { createdAt: 'asc' }, select: link }) : [],
      sold ? this.refundsOf(tx.id) : [],
      sold ? this.prisma.transaction.findFirst({ where: { relatedTransactionId: tx.id, ...CORRECTING }, orderBy: { createdAt: 'desc' }, select: link }) : null,
      this.prisma.transaction.findUnique({ where: { id: tx.id }, select: { redoOf: { select: link }, redoneBy: { select: link } } }),
    ]);
    return { related, creditNotes, correctedBy, redoOf: redo?.redoOf ?? null, redoneBy: redo?.redoneBy ?? null, left: sold && tx.mevStatus !== MevStatus.REJECTED ? leftToRefund(tx, counted) : null };
  }

  /**
   * Credit note (RFER, negative amounts, reference to the original). Full: every line and the taxes exactly as charged.
   * `items`: some items of the sale, or a part of their quantity, each one once (refunds.ts). `lines`: what Food Hub gives
   * back (positive values, negated here).
   */
  async creditNote(p: {
    operatorId: string;
    originalId: string;
    userId: string;
    deviceId?: string;
    full: boolean;
    items?: Array<{ id: string; quantity?: string }>;
    lines?: SaleLine[];
    /** Partial credit only, with `lines`: the taxes refunded, as positive magnitudes (they are negated here). */
    taxMagnitudes?: { tpsCents: number; tvqCents: number };
    reason?: string | null;
    /** How the customer gets the money back. By default, how they paid. */
    modPai?: PaymentCode;
    /** Given back by hand: cash to the nearest five cents. */
    byHand?: boolean;
    formImpr?: SaleDraft['formImpr'];
    creditedTo?: string | null;
    externalRef?: string | null;
    request?: SameRequest;
    redoOf?: string;
    inTx?: IssueRequest['inTx'];
    modificationType?: ModificationType;
  }): Promise<IssueResult> {
    const original = await this.loadReferenceable(p.operatorId, p.originalId);
    if (original.documentKind === DocumentKind.CREDIT_NOTE) throw new BadRequestException('A credit note cannot be credited');
    assertReceipt(original);
    const credited = await this.creditedSoFar(original.id);
    const remaining = original.subtotalCents + credited;
    let lines: SaleLine[];
    let taxOverride: SaleDraft['taxOverride'];
    if (p.full) {
      if (credited !== 0) throw new BadRequestException('This sale already has a credit note; credit the remaining lines instead');
      lines = this.linesOf(original).map((l, i) => givenBack(l, original.items[i].id));
      taxOverride = { tpsCents: -original.tpsCents, tvqCents: -original.tvqCents };
    } else if (p.items) {
      const unknown = p.items.find((c) => !original.items.some((i) => i.id === c.id));
      if (unknown) throw new BadRequestException(`${unknown.id} is not an item of this transaction`);
      const left = leftToRefund(original, await this.refundsOf(original.id));
      if (!left) throw new ConflictException({ statusCode: 409, error: 'refunded_elsewhere', message: 'Food Hub refunded an amount of this sale: refund the rest there' });
      const back = refundOf(original, left, p.items);
      if (!back.lines.length) throw new BadRequestException('Nothing to give back: a discount or a service charge follows its item, and a package was not paid here');
      lines = this.linesOf({ ...original, items: back.lines }).map((l, i) => givenBack(l, back.lines[i].id));
      taxOverride = { tpsCents: -back.tpsCents, tvqCents: -back.tvqCents };
    } else {
      if (!p.lines?.length) throw new BadRequestException('lines are required for a partial credit note');
      lines = p.lines.map((l) => ({ ...l, unitPriceCents: -Math.abs(l.unitPriceCents), totalCents: -Math.abs(l.totalCents) }));
      if (p.taxMagnitudes) taxOverride = { tpsCents: -Math.abs(p.taxMagnitudes.tpsCents), tvqCents: -Math.abs(p.taxMagnitudes.tvqCents) };
    }
    const sum = -lines.reduce((s, l) => s + l.totalCents, 0);
    if (sum > remaining) throw new SaleRuleError('lines', `credit (${mevAmount(sum)}) exceeds what remains on the sale (${mevAmount(remaining)})`);

    const draft: SaleDraft = {
      documentKind: 'CREDIT_NOTE',
      typTrans: 'RFER',
      modImpr: 'FAC',
      formImpr: p.formImpr ?? original.printFormat,
      modTrans: original.transactionMode,
      typServ: original.serviceType ?? undefined,
      ecommerce: original.ecommerce,
      modPai: p.modPai ?? (original.paymentMode as PaymentCode),
      lines,
      taxOverride,
    };
    const result = await this.issue({
      operatorId: p.operatorId,
      deviceId: p.deviceId ?? original.deviceId,
      userId: p.userId,
      relatedTransactionId: original.id,
      externalRef: p.externalRef ?? original.externalRef,
      creditedTo: p.creditedTo,
      request: p.request,
      redoOf: p.redoOf,
      draft: p.byHand ? paidInCash(draft) : draft,
      modification: { type: p.modificationType ?? ModificationType.CREDIT_NOTE, originalId: original.id, reason: p.reason ?? null, previous: { subtotalCents: original.subtotalCents }, next: { creditedCents: sum } },
      inTx: async (tx, row) => {
        // Credit limits must be checked inside the transaction, not only before issuance. Two concurrent refunds
        // (including from different devices/processes) otherwise both see the same remaining balance.
        await tx.$queryRaw`SELECT id FROM "Transaction" WHERE id = ${original.id} FOR UPDATE`;
        const notes = await this.refundsOf(original.id, tx);
        const before = notes.filter((n) => n.id !== row.id);
        const existing = (field: 'subtotalCents' | 'tpsCents' | 'tvqCents' | 'totalCents') => before.reduce((s, n) => s + n[field], 0);
        const alreadyCredited = existing('subtotalCents');
        if (p.full && alreadyCredited !== 0) throw new BadRequestException('This sale already has a credit note; credit the remaining lines instead');
        assertRefundedOnce(original, notes);
        const balance = original.subtotalCents + alreadyCredited;
        if (sum > balance) throw new SaleRuleError('lines', `credit (${mevAmount(sum)}) exceeds what remains on the sale (${mevAmount(balance)})`);
        for (const field of ['tpsCents', 'tvqCents', 'totalCents'] as const) {
          const remainingAmount = original[field] + existing(field);
          if (-row[field] > remainingAmount) throw new SaleRuleError(field, `credit exceeds the remaining ${field} on the sale`);
        }
        await tx.transaction.update({
          where: { id: original.id },
          data: { status: sum >= balance ? TransactionStatus.CREDITED : TransactionStatus.PARTIALLY_CREDITED },
        });
        if (p.inTx) await p.inTx(tx, row);
      },
    });
    await this.audit.log({ operatorId: p.operatorId, eventType: AuditEventType.TRANSACTION_CREDITED, userId: p.userId, entityId: original.id, entityType: 'Transaction', description: `credit note ${result.transaction.noTrans} on transaction ${original.noTrans}${p.reason ? `: ${p.reason}` : ''}` });
    return result;
  }

  /** All that a document says, for another one that says the same: a copy, or a refused document issued again (refused.ts). */
  contentOf(tx: TxWithItems): Omit<SaleDraft, 'modImpr' | 'formImpr'> {
    return {
      documentKind: tx.documentKind as SaleDraft['documentKind'],
      typTrans: tx.transactionType,
      modTrans: tx.transactionMode,
      typServ: tx.serviceType ?? undefined,
      noTabl: tx.tableNumber ?? undefined,
      nbClint: tx.numberOfCovers ?? undefined,
      ecommerce: tx.ecommerce,
      modPai: tx.paymentMode as PaymentCode,
      lines: this.linesOf(tx),
      taxOverride: { tpsCents: tx.tpsCents, tvqCents: tx.tvqCents },
      tipCents: tx.tipCents,
      adjustCents: tx.adjustCents, // as it was paid
      replaces: tx.replaces,
    };
  }

  /** Reproduction (RPR, for the customer) or duplicate (DUP, merchant copy). Both are transmitted. */
  async reprint(p: { operatorId: string; originalId: string; userId: string; mode: 'RPR' | 'DUP'; printFormat?: SaleDraft['formImpr']; request?: SameRequest; redoOf?: string; inTx?: IssueRequest['inTx'] }): Promise<IssueResult> {
    const original = await this.loadReferenceable(p.operatorId, p.originalId);
    // Left without paying: nothing for the customer, and the copy kept by the merchant says « PAIEMENT NON REÇU ».
    if (original.printMode !== 'FAC' && !(original.printMode === 'PSP' && p.mode === 'DUP')) throw new BadRequestException('Reprint the original transaction');
    const result = await this.issue({
      operatorId: p.operatorId,
      deviceId: original.deviceId,
      userId: p.userId,
      relatedTransactionId: original.id,
      externalRef: original.externalRef,
      draft: { ...this.contentOf(original), modImpr: p.mode, formImpr: p.printFormat ?? original.printFormat },
      modification: { type: ModificationType.REPRINT, originalId: original.id, next: { mode: p.mode } },
      request: p.request,
      redoOf: p.redoOf,
      inTx: p.inTx,
    });
    await this.audit.log({ operatorId: p.operatorId, eventType: AuditEventType.TRANSACTION_REPRINTED, userId: p.userId, entityId: original.id, entityType: 'Transaction', description: `${p.mode} of transaction ${original.noTrans}` });
    return result;
  }

  /**
   * Who puts a document on paper, and whether it is done. `ready`: the dashboard, not done yet. `elsewhere`: issued through
   * Food Hub (by the SYSTEM account), which prints the text it receives. `none`: electronic only, an order only recorded so far,
   * or no document for the customer at all (PROVEN, « Modes d'impression »: « Parti sans payer », « Annulation »).
   */
  async paperState(tx: Transaction): Promise<'ready' | 'printed' | 'elsewhere' | 'none'> {
    if ((tx.printFormat !== 'PAP' && tx.printFormat !== 'PEL') || tx.printMode === PrintMode.PSP || tx.printMode === PrintMode.ANN) return 'none';
    return tx.printedAt ? 'printed' : this.givenBy(tx);
  }

  /** The same for the electronic document, by e-mail or text message (PROVEN, « Remise de la facture »). */
  async electronicState(tx: Transaction): Promise<'ready' | 'sent' | 'elsewhere' | 'none'> {
    if ((tx.printFormat !== 'ELE' && tx.printFormat !== 'PEL') || tx.printMode === PrintMode.PSP || tx.printMode === PrintMode.ANN) return 'none';
    return tx.sentAt ? 'sent' : this.givenBy(tx);
  }

  private async givenBy(tx: Transaction): Promise<'ready' | 'elsewhere'> {
    return (await this.isFromFoodHub(tx)) ? 'elsewhere' : 'ready';
  }

  async isFromFoodHub(tx: Transaction): Promise<boolean> {
    const by = await this.prisma.sEVUser.findUnique({ where: { id: tx.userId }, select: { role: true } });
    return by?.role === UserRole.SYSTEM;
  }

  /**
   * The dashboard is about to put this document on paper. PROVEN (« Modes d'impression »): an invoice or a credit note is
   * printed once; a further copy for the customer is a reproduction, made by the SEV (reprint). So the first call wins, even
   * against another screen at the same instant, and the next ones are refused. `again`: nothing came out of the printer; the
   * same document is printed again, and the activity log says who did it (SPEC: the public pages are silent on this case).
   */
  async markPrinted(p: { operatorId: string; id: string; userId: string; again: boolean }): Promise<{ printedAt: Date }> {
    const tx = await this.loadOwned(p.operatorId, p.id);
    const paper = await this.paperState(tx);
    if (paper === 'none') throw new ConflictException({ statusCode: 409, error: 'not_on_paper', message: 'This document was not issued on paper: a paper copy is a reproduction' });
    if (paper === 'elsewhere') throw new ConflictException({ statusCode: 409, error: 'printed_elsewhere', message: 'Food Hub prints this document: a further copy is a reproduction' });
    const printedAt = new Date();
    const { count } = await this.prisma.transaction.updateMany({ where: { id: tx.id, operatorId: p.operatorId, printedAt: null }, data: { printedAt } });
    if (count) return { printedAt };
    const first = tx.printedAt ?? (await this.loadOwned(p.operatorId, p.id)).printedAt ?? printedAt;
    if (!p.again) throw new ConflictException({ statusCode: 409, error: 'already_printed', message: 'This document was already printed: a further copy is a reproduction', printedAt: first });
    await this.audit.log({ operatorId: p.operatorId, eventType: AuditEventType.TRANSACTION_REPRINTED, severity: LogSeverity.WARNING, userId: p.userId, deviceId: tx.deviceId, entityId: tx.id, entityType: 'Transaction', description: `transaction ${tx.noTrans} of ${tx.civilDate} printed again: nothing had come out of the printer`, metadata: { action: 'printedAgain' } });
    return { printedAt: first };
  }

  /**
   * The electronic document has been handed to the mail or messages app, for this customer: once, like the paper, and a
   * further copy is a reproduction. Only the mask of the address is kept: the user report shows it for the last document.
   * `again`: it never left, or the address was wrong; the activity log says who sent it again.
   */
  async markSent(p: { operatorId: string; id: string; userId: string; to: string; again: boolean }): Promise<{ sentAt: Date; sentTo: string }> {
    const tx = await this.loadOwned(p.operatorId, p.id);
    const state = await this.electronicState(tx);
    if (state === 'none') throw new ConflictException({ statusCode: 409, error: 'not_electronic', message: 'This document was not issued electronically: an electronic copy is a reproduction' });
    if (state === 'elsewhere') throw new ConflictException({ statusCode: 409, error: 'printed_elsewhere', message: 'Food Hub sends this document: a further copy is a reproduction' });
    const sent = { sentAt: new Date(), sentTo: maskRecipient(p.to) };
    const { count } = await this.prisma.transaction.updateMany({ where: { id: tx.id, operatorId: p.operatorId, ...(p.again ? {} : { sentAt: null }) }, data: sent });
    if (!count) throw new ConflictException({ statusCode: 409, error: 'already_sent', message: 'This document was already sent: a further copy is a reproduction' });
    if (tx.sentAt) await this.audit.log({ operatorId: p.operatorId, eventType: AuditEventType.TRANSACTION_REPRINTED, severity: LogSeverity.WARNING, userId: p.userId, deviceId: tx.deviceId, entityId: tx.id, entityType: 'Transaction', description: `transaction ${tx.noTrans} of ${tx.civilDate} sent again: it had not reached the customer`, metadata: { action: 'sentAgain' satisfies AuditAction } });
    return sent;
  }

  /** Adding an item after invoicing: a new receipt for the added item, referencing the original. */
  async addItemAfterInvoice(operatorId: string, originalId: string, userId: string, line: SaleLine, reason?: string) {
    const original = await this.loadReferenceable(operatorId, originalId);
    assertReceipt(original);
    return this.issue({
      operatorId,
      deviceId: original.deviceId,
      userId,
      relatedTransactionId: original.id,
      externalRef: original.externalRef,
      draft: paidInCash({
        documentKind: 'RECEIPT', typTrans: 'RFER', modImpr: 'FAC', formImpr: supportAfter(original), modTrans: original.transactionMode,
        typServ: original.serviceType ?? undefined, ecommerce: original.ecommerce, modPai: original.paymentMode as PaymentCode, lines: [line],
      }),
      modification: { type: ModificationType.ADD_ITEM, originalId, reason, next: line },
    });
  }

  /** Removing an item after invoicing: a credit note for that item. */
  async removeItemAfterInvoice(operatorId: string, originalId: string, itemId: string, userId: string, reason?: string) {
    const original = await this.loadReferenceable(operatorId, originalId);
    if (!original.items.some((i) => i.id === itemId)) throw new NotFoundException('Item not found on this transaction');
    return this.creditNote({ operatorId, originalId, userId, full: false, items: [{ id: itemId }], byHand: true, formImpr: supportAfter(original), reason, modificationType: ModificationType.REMOVE_ITEM });
  }

  /** Changing a price after invoicing: credit note for the old line + new receipt at the new price, both referenced. */
  async modifyPriceAfterInvoice(operatorId: string, originalId: string, itemId: string, userId: string, newUnitPriceCents: number, reason?: string) {
    const original = await this.loadReferenceable(operatorId, originalId);
    const item = original.items.find((i) => i.id === itemId);
    if (!item) throw new NotFoundException('Item not found on this transaction');
    if (!Number.isInteger(newUnitPriceCents) || newUnitPriceCents < 0) throw new BadRequestException('newUnitPriceCents must be a positive integer');
    const credit = await this.creditNote({ operatorId, originalId, userId, full: false, items: [{ id: itemId }], byHand: true, formImpr: supportAfter(original), reason, modificationType: ModificationType.MODIFY_PRICE });
    const { ref: _sent, isModifier: _under, ...line } = this.linesOf({ items: [item] })[0];
    const { quantity } = credit.transaction.items[0];
    const replacement = await this.addItemAfterInvoice(operatorId, originalId, userId, { ...line, quantity, unitPriceCents: newUnitPriceCents, totalCents: lineTotal(newUnitPriceCents, quantity) }, reason);
    return { creditNote: credit.transaction, replacement: replacement.transaction };
  }

  // ─── Queries ──────────────────────────────────────────────────────────────

  async list(operatorId: string, take = 50) {
    return this.prisma.transaction.findMany({ where: { operatorId }, orderBy: { createdAt: 'desc' }, take: Math.min(take, 200), include: { items: { orderBy: { sortOrder: 'asc' } } } });
  }

  async dailySummary(operatorId: string, civilDate?: string) {
    const date = civilDate && /^\d{8}$/.test(civilDate) ? civilDate : civilTime().civilDate;
    const txs = await this.prisma.transaction.findMany({ where: { operatorId, civilDate: date, printMode: 'FAC', transactionMode: 'OPE', transactionType: 'RFER', ...COUNTS } });
    const sum = (f: (t: Transaction) => number) => txs.reduce((s, t) => s + f(t), 0);
    return {
      civilDate: date,
      transactionCount: txs.length,
      salesCents: sum((t) => (t.documentKind === 'RECEIPT' ? t.subtotalCents : 0)),
      creditNotesCents: sum((t) => (t.documentKind === 'CREDIT_NOTE' ? t.subtotalCents : 0)),
      tpsCents: sum((t) => t.tpsCents),
      tvqCents: sum((t) => t.tvqCents),
      byMevStatus: txs.reduce<Record<string, number>>((acc, t) => ((acc[t.mevStatus] = (acc[t.mevStatus] ?? 0) + 1), acc), {}),
    };
  }

  /** Runs the queue for every device that has waiting transactions (cron), or for those of one business (someone signs out). */
  async flushAll(operatorId?: string): Promise<number> {
    const devices = await this.prisma.offlineQueue.findMany({ where: { status: QueueStatus.PENDING, device: { operatorId } }, select: { deviceId: true }, distinct: ['deviceId'] });
    let accepted = 0;
    for (const d of devices) {
      try {
        accepted += (await this.submitDevice(d.deviceId)).accepted;
      } catch (e) {
        this.logger.warn(`flush of device ${d.deviceId} failed: ${safeErrorMessage(e)}`);
      }
    }
    return accepted;
  }
}
