/**
 * Finding a sale again, and handing the sales of a period to the accountant (dashboard page « Transactions »).
 *
 *  - GET /api/transactions/search: period, text (number, item, amount, order reference), kind, MEV-WEB state, person,
 *    device; newest first, page by page. Every staff member finds a sale; who sold it and the totals are for managers.
 *  - GET /api/transactions/export: the same selection as a CSV file, for managers; audited, a year at most.
 *  - POST /api/transactions/scanned: the document whose QR code was read, when a customer comes back with their invoice.
 *
 * Reads only: no signature, no stored request, no identity value is returned, and nothing is sent to MEV-WEB. Dates are
 * the civil dates of the invoices (America/Montreal), not those of the browser or of the server.
 * The totals count what /transactions/daily-summary counts: closing receipts minus credit notes, never an addition, an
 * estimate, a copy or a training document; what MEV-WEB refused counts until another document does it again (refused-state.ts).
 * They are for the business; the report for Revenu Québec is in reports.ts.
 */
import { BadRequestException, Body, Controller, Get, Header, HttpCode, Inject, Injectable, Logger, NotFoundException, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuditEventType, DocumentKind, LineKind, MevStatus, Prisma, PrintMode, TransactionMode, TransactionStatus, TransactionType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import type { Response } from 'express';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard, STAFF } from '../auth/auth';
import { safeErrorMessage } from '../common/redact';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { PAYMENT_LABEL, qrContent } from '../receipts/receipt-renderer';
import { COUNTS, TO_SETTLE } from './refused-state';

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const SALE_KINDS = ['SALES', 'RECEIPT', 'CREDIT_NOTE', 'DISCOUNTED', 'OPEN', 'UNPAID', 'LOST', 'COPY', 'TRAINING'] as const;
export const SALE_STATES = ['ACCEPTED', 'WAITING', 'REJECTED', 'TO_SETTLE'] as const;
export const EXPORT_MAX_DAYS = 366;
const EXPORT_BATCH = 500;
/** An export reads a whole period: a few a minute is plenty for a person. */
export const EXPORT_THROTTLE = { medium: { limit: 6, ttl: 60_000 } };

export class SalesFilterDto {
  /** First and last civil day, included: AAAA-MM-JJ. */
  @IsOptional() @Matches(ISO_DATE, { message: 'from must be a date: AAAA-MM-JJ' }) from?: string;
  @IsOptional() @Matches(ISO_DATE, { message: 'to must be a date: AAAA-MM-JJ' }) to?: string;
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  /** SALES = receipts and credit notes (what the totals count); DISCOUNTED = those with a discount; OPEN = bills still to close (bills.ts); UNPAID = additions, estimates, quotes; LOST = left without paying, cancelled; COPY = reprints. */
  @IsOptional() @IsIn(SALE_KINDS) kind?: (typeof SALE_KINDS)[number];
  /** WAITING = signed here, not acknowledged by MEV-WEB yet. TO_SETTLE = refused, and nobody has settled it (refused.ts). */
  @IsOptional() @IsIn(SALE_STATES) state?: (typeof SALE_STATES)[number];
  @IsOptional() @IsUUID('4') userId?: string;
  @IsOptional() @IsUUID('4') deviceId?: string;
}

export class SalesSearchDto extends SalesFilterDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100_000) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class ScannedDto {
  /** What the camera or the code reader gave, as it is. */
  @IsString() @MaxLength(4_000) content!: string;
}

/** What counts as a sale or its credit note: an invoice (not a copy), really issued (not training), paid (RFER), not done again. */
const COUNTED = { printMode: PrintMode.FAC, transactionMode: TransactionMode.OPE, transactionType: TransactionType.RFER, ...COUNTS } satisfies Prisma.TransactionWhereInput;
/** The same, for a query written by hand on « "Transaction" t » (reports/sales-report.ts); compared in test/integration/sales-report.spec.ts. */
export const COUNTED_SQL = Prisma.sql`t."printMode" = 'FAC' AND t."transactionMode" = 'OPE' AND t."transactionType" = 'RFER' AND t."settledAt" IS NULL`;
/**
 * A receipt that was corrected went back to the customer with its tip, which the credit note does not say: that tip is taken off
 * with the receipt that corrects it, as closings/summary.ts does. `w`: the wrong one.
 */
export const CORRECTED_SQL = Prisma.sql`"Transaction" w ON w."id" = t."relatedTransactionId" AND t."documentKind" = 'RECEIPT' AND w."documentKind" = 'RECEIPT' AND w."status" = 'CREDITED' AND w."tipCents" IS NOT NULL`;
const CORRECTS = { documentKind: DocumentKind.RECEIPT, related: { documentKind: DocumentKind.RECEIPT, status: TransactionStatus.CREDITED, tipCents: { not: null } } } satisfies Prisma.TransactionWhereInput;
const isCounted = (t: { printMode: PrintMode; transactionMode: TransactionMode; transactionType: TransactionType; settledAt: Date | null }) =>
  t.printMode === COUNTED.printMode && t.transactionMode === COUNTED.transactionMode && t.transactionType === COUNTED.transactionType && !t.settledAt;
const INVOICE = { printMode: PrintMode.FAC, transactionMode: TransactionMode.OPE };

const KIND: Record<(typeof SALE_KINDS)[number], Prisma.TransactionWhereInput> = {
  SALES: COUNTED,
  RECEIPT: { ...COUNTED, documentKind: DocumentKind.RECEIPT },
  CREDIT_NOTE: { ...COUNTED, documentKind: DocumentKind.CREDIT_NOTE },
  DISCOUNTED: { ...COUNTED, items: { some: { kind: LineKind.DISCOUNT } } },
  OPEN: { awaitsClosing: true },
  UNPAID: { ...INVOICE, documentKind: { in: [DocumentKind.ADDITION, DocumentKind.ESTIMATE, DocumentKind.QUOTE] } },
  LOST: { printMode: { in: [PrintMode.PSP, PrintMode.ANN] }, transactionMode: TransactionMode.OPE },
  COPY: { printMode: { in: [PrintMode.RPR, PrintMode.DUP] } },
  TRAINING: { transactionMode: TransactionMode.FOR },
};
const STATE: Record<(typeof SALE_STATES)[number], Prisma.TransactionWhereInput> = {
  ACCEPTED: { mevStatus: MevStatus.ACCEPTED },
  WAITING: { mevStatus: { in: [MevStatus.PENDING, MevStatus.OFFLINE_PENDING, MevStatus.RETRY_BATCH] } },
  REJECTED: { mevStatus: MevStatus.REJECTED },
  TO_SETTLE,
};

/** AAAA-MM-JJ → AAAAMMJJ, refusing a day that does not exist (30 February). */
export function civilDay(value: string, name: string): string {
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${name}: ${value} is not a day of the calendar`);
  return value.replace(/-/g, '');
}

/** « 14,94 », « 14.94 $ », « 1 234,50 », « 15 » → cents. */
export function amountInCents(text: string): number | null {
  const m = /^-?(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(text.replace(/[\s\u00a0\u202f$]/g, ''));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

export function salesWhere(operatorId: string, f: SalesFilterDto): Prisma.TransactionWhereInput {
  const from = f.from ? civilDay(f.from, 'from') : undefined;
  const to = f.to ? civilDay(f.to, 'to') : undefined;
  if (from && to && from > to) throw new BadRequestException('from must not be after to');
  const and: Prisma.TransactionWhereInput[] = [{ operatorId }];
  if (from || to) and.push({ civilDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } });
  if (f.kind) and.push(KIND[f.kind]);
  if (f.state) and.push(STATE[f.state]);
  if (f.userId) and.push({ userId: f.userId });
  if (f.deviceId) and.push({ deviceId: f.deviceId });
  const q = f.q?.trim();
  if (q) {
    const text = { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } as const; // % and _ are ordinary characters here
    const cents = amountInCents(q);
    and.push({
      OR: [
        { noTrans: q },
        { mevTransactionNumber: text },
        { externalRef: text },
        { items: { some: { description: text } } },
        // A credit note is negative: « 14,94 » finds the sale and its refund.
        ...(cents !== null ? [{ totalCents: { in: [cents, -cents] } }] : []),
      ],
    });
  }
  return { AND: and };
}

const ROW = {
  id: true, noTrans: true, datTrans: true, deviceSeq: true, documentKind: true, transactionType: true, transactionMode: true, printMode: true, serviceType: true,
  tableNumber: true, paymentMode: true, subtotalCents: true, tpsCents: true, tvqCents: true, totalCents: true, adjustCents: true, tipCents: true, status: true, mevStatus: true,
  replaces: true, mevTransactionNumber: true, externalRef: true, settledAt: true,
  device: { select: { id: true, name: true, serialNumber: true } },
  user: { select: { id: true, firstName: true, lastName: true, username: true, erasedAt: true } },
  related: { select: { noTrans: true, datTrans: true } },
  items: { select: { description: true, quantity: true, kind: true, totalCents: true }, orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.TransactionSelect;
type Row = Prisma.TransactionGetPayload<{ select: typeof ROW }>;

/**
 * The order of the invoices. Two devices can issue in the same second: the id settles it, so that no page repeats or skips
 * a sale. The civil day comes first (it is the start of datTrans) because the index is in that order: a page then reads its
 * own rows, not a year of them.
 */
const inOrder = (way: 'asc' | 'desc') => [{ civilDate: way }, { datTrans: way }, { deviceSeq: way }, { id: way }] satisfies Prisma.TransactionOrderByWithRelationInput[];

export const personName = (u: Pick<Row['user'], 'firstName' | 'lastName' | 'username' | 'erasedAt'>) => (u.erasedAt ? 'Identité effacée' : `${u.firstName} ${u.lastName}`.trim() || u.username);
const isoDay = (datTrans: string) => `${datTrans.slice(0, 4)}-${datTrans.slice(4, 6)}-${datTrans.slice(6, 8)}`;
const clock = (datTrans: string) => `${datTrans.slice(8, 10)}:${datTrans.slice(10, 12)}`;

// ─── CSV ─────────────────────────────────────────────────────────────────────
// For a spreadsheet in French: semicolons, decimal commas, a byte-order mark for the accents.

const KIND_LABEL: Record<DocumentKind, string> = { RECEIPT: 'Facture', CREDIT_NOTE: 'Note de crédit', ADDITION: 'Addition', ESTIMATE: 'Estimation', QUOTE: 'Soumission' };
const COPY_LABEL: Partial<Record<PrintMode, string>> = { RPR: 'Reproduction', DUP: 'Copie du commerçant', PSP: 'Parti sans payer', ANN: 'Annulation' };
/** « Reproduction : Addition révisée ». The dashboard says the same (frontend/src/lib/sales.ts). */
export const documentName = (t: Pick<Row, 'printMode' | 'documentKind' | 'replaces'>): string => [COPY_LABEL[t.printMode], `${KIND_LABEL[t.documentKind]}${t.replaces ? ' révisée' : ''}`].filter(Boolean).join(' : ');
const STATE_LABEL: Record<MevStatus, string> = { ACCEPTED: 'Acceptée', PENDING: 'En attente', OFFLINE_PENDING: 'En attente (hors ligne)', RETRY_BATCH: 'À renvoyer', REJECTED: 'Refusée' };
/** « Refusée, réglée ». The dashboard says the same (frontend/src/lib/sales.ts). */
export const stateName = (t: Pick<Row, 'mevStatus' | 'settledAt'>) => `${STATE_LABEL[t.mevStatus]}${t.settledAt ? ', réglée' : ''}`;

/**
 * A text cell. Item names and order references come from outside (menus, delivery platforms): one starting with = + - @
 * would run as a formula in a spreadsheet, so it gets an apostrophe in front.
 */
export function csvText(value: string | null | undefined): string {
  const s = String(value ?? '').replace(/[\r\n\t]+/g, ' ');
  const safe = /^\s*[=+\-@]/.test(s) ? `'${s}` : s;
  return /[";]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
export const csvMoney = (cents: number | null) => (cents === null ? '' : `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)},${String(Math.abs(cents) % 100).padStart(2, '0')}`);

const COLUMNS: Array<[string, (t: Row) => string]> = [
  ['Date', (t) => isoDay(t.datTrans)],
  ['Heure', (t) => clock(t.datTrans)],
  ['Numéro', (t) => csvText(t.noTrans)],
  ['Document', (t) => documentName(t)],
  ['Compte dans les ventes', (t) => (isCounted(t) ? 'oui' : 'non')],
  ['Formation', (t) => (t.transactionMode === TransactionMode.FOR ? 'oui' : 'non')],
  ['Articles', (t) => csvText(t.items.map((i) => (i.quantity === '1' ? i.description : `${i.quantity} x ${i.description}`)).join(', '))],
  ['Sous-total', (t) => csvMoney(t.subtotalCents)],
  ['Dont rabais', (t) => (t.items.some((i) => i.kind === LineKind.DISCOUNT) ? csvMoney(t.items.reduce((s, i) => (i.kind === LineKind.DISCOUNT ? s + i.totalCents : s), 0)) : '')],
  ['TPS', (t) => csvMoney(t.tpsCents)],
  ['TVQ', (t) => csvMoney(t.tvqCents)],
  ['Total', (t) => csvMoney(t.totalCents)],
  ['Montant ajusté', (t) => csvMoney(t.adjustCents)], // the nearest five cents, in cash
  ['Pourboire', (t) => csvMoney(t.tipCents)],
  ['Paiement', (t) => PAYMENT_LABEL[t.paymentMode] ?? t.paymentMode],
  ['État MEV-WEB', stateName],
  ['Numéro MEV-WEB', (t) => csvText(t.mevTransactionNumber)],
  ['Facture visée', (t) => (t.related ? `${csvText(t.related.noTrans)} du ${isoDay(t.related.datTrans)}` : '')],
  ['Référence', (t) => csvText(t.externalRef)],
  ['Vendu par', (t) => csvText(personName(t.user))],
  ['Appareil', (t) => csvText(t.device.name ?? t.device.serialNumber)],
];

@Injectable()
export class SalesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditLogService, @Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  /**
   * The link of a QR code holds data that only MEV-WEB can open (crypto/qr-crypto.ts): it is compared, as it is, with the one each
   * document was issued with. A reader that types like a keyboard garbles « / » and « ? » when the register has a French one
   * (« https:ééqr… »), not the data at the end: the link is then written again from it.
   */
  async scanned(operatorId: string, content: string): Promise<{ id: string }> {
    const text = content.trim();
    const data = /[A-Za-z0-9._-]{40,}$/.exec(text)?.[0];
    const links = [text, ...(data ? [qrContent(this.cfg.qrBaseUrl, data)] : [])];
    const found = await this.prisma.transaction.findFirst({ where: { operatorId, qrContent: { in: links } }, select: { id: true } });
    if (found) return found;
    const invoice = !!data && (text.startsWith(this.cfg.qrBaseUrl) || /\W[a-z]=[A-Za-z0-9._-]{40,}$/.test(text));
    throw new NotFoundException({ statusCode: 404, error: invoice ? 'scan_elsewhere' : 'scan_not_invoice', message: invoice ? 'No transaction of this business has this code' : 'This is not the code of an invoice' });
  }

  async search(user: AuthUser, f: SalesSearchDto) {
    const manager = MANAGERS.some((r) => r === user.role);
    // Who sold what is for managers, in the list as in the filter.
    const where = salesWhere(user.operatorId, manager ? f : { ...f, userId: undefined });
    const page = f.page ?? 1;
    const pageSize = f.pageSize ?? 50;
    const [total, rows, totals] = await Promise.all([
      this.prisma.transaction.count({ where }),
      this.prisma.transaction.findMany({ where, orderBy: inOrder('desc'), skip: (page - 1) * pageSize, take: pageSize, select: ROW }),
      manager ? this.totals(where) : null,
    ]);
    return {
      page,
      pageSize,
      total,
      totals,
      items: rows.map(({ items, user: by, device, related, deviceSeq: _order, ...t }) => ({
        ...t,
        counted: isCounted(t),
        items: items.slice(0, 3).map(({ description, quantity }) => ({ description, quantity })),
        itemCount: items.length,
        device: device.name ?? device.serialNumber,
        relatedNoTrans: related?.noTrans ?? null,
        ...(manager ? { soldBy: personName(by) } : {}),
      })),
    };
  }

  /** Receipts minus credit notes (their amounts are negative), whatever else the selection shows. */
  private async totals(where: Prisma.TransactionWhereInput) {
    const [groups, discounts, corrected] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['documentKind'],
        where: { AND: [where, COUNTED] },
        _count: { _all: true },
        _sum: { subtotalCents: true, tpsCents: true, tvqCents: true, totalCents: true, tipCents: true },
      }),
      this.prisma.transactionItem.aggregate({ where: { kind: LineKind.DISCOUNT, transaction: { AND: [where, COUNTED] } }, _sum: { totalCents: true } }),
      this.prisma.transaction.findMany({ where: { AND: [where, COUNTED, CORRECTS] }, select: { related: { select: { tipCents: true } } } }),
    ]);
    const of = (kind: DocumentKind) => groups.find((g) => g.documentKind === kind);
    const sum = (k: 'tpsCents' | 'tvqCents' | 'totalCents' | 'tipCents') => groups.reduce((s, g) => s + (g._sum[k] ?? 0), 0);
    return {
      receipts: of(DocumentKind.RECEIPT)?._count._all ?? 0,
      creditNotes: of(DocumentKind.CREDIT_NOTE)?._count._all ?? 0,
      salesCents: of(DocumentKind.RECEIPT)?._sum.subtotalCents ?? 0,
      creditNotesCents: of(DocumentKind.CREDIT_NOTE)?._sum.subtotalCents ?? 0,
      tpsCents: sum('tpsCents'),
      tvqCents: sum('tvqCents'),
      totalCents: sum('totalCents'),
      tipCents: sum('tipCents') - corrected.reduce((s, t) => s + (t.related?.tipCents ?? 0), 0),
      /** Already taken off the sales above (negative), less what the credit notes took back. */
      discountCents: discounts._sum.totalCents ?? 0,
    };
  }

  /** Checks the request before the first byte is sent, so that a refusal is still a normal error answer. */
  prepareExport(user: AuthUser, f: SalesFilterDto): { where: Prisma.TransactionWhereInput; fileName: string; period: string } {
    if (!f.from || !f.to) throw new BadRequestException('from and to are required for an export');
    const where = salesWhere(user.operatorId, f);
    const days = (Date.parse(f.to) - Date.parse(f.from)) / 86_400_000 + 1;
    if (days > EXPORT_MAX_DAYS) throw new BadRequestException(`An export covers ${EXPORT_MAX_DAYS} days at most`);
    return { where, fileName: `ventes-${f.from}-au-${f.to}.csv`, period: `${f.from} → ${f.to}` };
  }

  /** The file, oldest first, a batch at a time: a year of sales never sits in memory. The titles come with the first batch. */
  async *csv(where: Prisma.TransactionWhereInput): AsyncGenerator<{ text: string; rows: number }, void> {
    let text = `\uFEFF${COLUMNS.map(([title]) => title).join(';')}\r\n`;
    let last: Row | undefined;
    for (;;) {
      const rows = await this.prisma.transaction.findMany({
        where: last ? { AND: [where, { civilDate: { gte: last.datTrans.slice(0, 8) } }] } : where,
        orderBy: inOrder('asc'),
        take: EXPORT_BATCH,
        ...(last ? { cursor: { id: last.id }, skip: 1 } : {}),
        select: ROW,
      });
      text += rows.map((t) => `${COLUMNS.map(([, cell]) => cell(t)).join(';')}\r\n`).join('');
      if (text) yield { text, rows: rows.length };
      if (rows.length < EXPORT_BATCH) return;
      last = rows[rows.length - 1];
      text = '';
    }
  }

  /** What left the system, complete or not. */
  logExport(user: AuthUser, period: string, rows: number, complete: boolean) {
    return this.audit.log({
      operatorId: user.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, userId: user.sub, entityId: user.operatorId, entityType: 'SalesExport',
      description: `${complete ? 'sales exported' : 'sales export interrupted'} (CSV): ${period}, ${rows} document(s)`, metadata: { action: 'salesExported' },
    });
  }
}

/** Registered BEFORE TransactionsController (app.module.ts), whose GET /transactions/:id would take the first two for an id. */
@Controller('transactions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF)
export class SalesController {
  private readonly logger = new Logger('Sales');

  constructor(private readonly sales: SalesService) {}

  @Get('search')
  @Header('Cache-Control', 'no-store')
  search(@CurrentUser() u: AuthUser, @Query() query: SalesSearchDto) {
    return this.sales.search(u, query);
  }

  /** In the body: an address is written in the logs of every server on the way. */
  @Post('scanned')
  @HttpCode(200)
  scanned(@CurrentUser() u: AuthUser, @Body() b: ScannedDto) {
    return this.sales.scanned(u.operatorId, b.content);
  }

  @Get('export')
  @Roles(...MANAGERS)
  @Throttle(EXPORT_THROTTLE)
  async export(@CurrentUser() u: AuthUser, @Query() query: SalesFilterDto, @Res() res: Response): Promise<void> {
    const { where, fileName, period } = this.sales.prepareExport(u, query);
    const chunks = this.sales.csv(where);
    let next = await chunks.next(); // the first query runs before the headers: a failure still answers 500
    res.status(200).set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${fileName}"`, 'Cache-Control': 'no-store' });
    let sent = 0;
    try {
      while (!next.done && !res.destroyed) { // destroyed: the browser left
        if (!res.write(next.value.text)) await new Promise((resolve) => res.once('drain', resolve).once('close', resolve));
        sent += next.value.rows;
        next = await chunks.next();
      }
    } catch (e) {
      // Too late for an error answer: cut the connection, so that the browser reports a failed download, not half a file.
      this.logger.error(`export interrupted: ${safeErrorMessage(e)}`);
      res.destroy();
    }
    const complete = Boolean(next.done) && !res.destroyed;
    await this.sales.logExport(u, period, sent, complete);
    if (!res.destroyed) res.end();
  }
}
