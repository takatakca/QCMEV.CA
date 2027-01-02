/**
 * « Livre des ventes »: what an accountant writes down, and what the GST/QST return asks a restaurant for. Managers only.
 *   GET /api/reports/book?from=&to=&deviceId=       one line for each day
 *   GET /api/reports/book/csv                       the same, for a spreadsheet
 *
 *  - PROVEN (Revenu Québec, guide FPZ-2034.G, read on 2027-01-02): line 101 of the return is the total of the supplies, without the
 *    taxes, and is generally the sales of the books; lines 103 and 203 are the GST and the QST collected during the period. The page
 *    names them. The rest of the return (other revenue, credits, the quick method) is not known here.
 *  - The sales are those of the totals everywhere else (COUNTED_SQL, transactions/sales.ts), credit notes taken off the day they
 *    were made.
 *  - Each day balances, to the cent: what came in, by kind of payment, is the sales, the two taxes, the tips and the rounding of
 *    the cash. A mixed payment does not say how it was split: it has its own column.
 *  - The deposits and the differences are those of the closings of the registers, on the day when they were counted.
 */
import { BadRequestException, Controller, Get, Header, Injectable, Query, Res, UseGuards } from '@nestjs/common';
import { ItemTax, PaymentMode, Prisma } from '@prisma/client';
import type { Response } from 'express';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard } from '../auth/auth';
import { roundCash } from '../common/money';
import { civilTime } from '../common/time';
import { PrismaService } from '../prisma/prisma.service';
import { PAYMENT_LABEL } from '../receipts/receipt-renderer';
import { civilDay, CORRECTED_SQL, COUNTED_SQL, csvMoney, EXPORT_MAX_DAYS } from '../transactions/sales';
import { SalesReportDto } from './sales-report';

const DAY_MS = 86_400_000;
const iso = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;

export interface BookLine {
  /** AAAA-MM-JJ */
  day: string;
  receipts: number;
  creditNotes: number;
  /** Before taxes: the receipts, the credit notes (negative), and both. */
  salesCents: number;
  refundsCents: number;
  netCents: number;
  /** netCents, by the taxes that the items carry. */
  byTax: Partial<Record<ItemTax, number>>;
  tpsCents: number;
  tvqCents: number;
  tipCents: number;
  /** What the nearest five cents added to the cash, or took off. */
  roundingCents: number;
  /** What came in, tips included, less what went back. */
  payments: Partial<Record<PaymentMode, number>>;
  /** Of the registers that were closed that day. Null: none was. */
  depositCents: number | null;
  differenceCents: number | null;
}

@Injectable()
export class SalesBookService {
  constructor(private readonly prisma: PrismaService) {}

  async read(operatorId: string, q: SalesReportDto) {
    const [from, to] = [civilDay(q.from, 'from'), civilDay(q.to, 'to')];
    if (from > to) throw new BadRequestException('from must not be after to');
    if ((Date.parse(q.to) - Date.parse(q.from)) / DAY_MS + 1 > EXPORT_MAX_DAYS) throw new BadRequestException(`The book covers ${EXPORT_MAX_DAYS} days at most`);
    const during = Prisma.sql`t."operatorId" = ${operatorId} AND t."civilDate" BETWEEN ${from} AND ${to} AND ${COUNTED_SQL} ${q.deviceId ? Prisma.sql`AND t."deviceId" = ${q.deviceId}` : Prisma.empty}`;

    const [documents, tipsBack, taxes, closings, business] = await this.prisma.$transaction([
      this.prisma.$queryRaw<Array<{ day: string; kind: string; mode: PaymentMode; n: number; subtotal: bigint; tps: bigint; tvq: bigint; total: bigint; tip: bigint; adjust: bigint }>>`
        SELECT t."civilDate" AS "day", t."documentKind"::text AS "kind", t."paymentMode"::text AS "mode", COUNT(*)::int AS "n", SUM(t."subtotalCents") AS "subtotal", SUM(t."tpsCents") AS "tps",
          SUM(t."tvqCents") AS "tvq", SUM(t."totalCents") AS "total", COALESCE(SUM(t."tipCents"), 0) AS "tip", COALESCE(SUM(t."adjustCents"), 0) AS "adjust"
        FROM "Transaction" t WHERE ${during} GROUP BY 1, 2, 3`,
      this.prisma.$queryRaw<Array<{ day: string; mode: PaymentMode; tip: number }>>`
        SELECT t."civilDate" AS "day", w."paymentMode"::text AS "mode", w."tipCents" AS "tip" FROM "Transaction" t JOIN ${CORRECTED_SQL} WHERE ${during}`,
      this.prisma.$queryRaw<Array<{ day: string; tax: ItemTax; cents: bigint }>>`
        SELECT t."civilDate" AS "day", i."tax"::text AS "tax", SUM(i."totalCents") AS "cents" FROM "TransactionItem" i JOIN "Transaction" t ON t."id" = i."transactionId" WHERE ${during} GROUP BY 1, 2`,
      // A day more on each side: the civil day is that of Montréal.
      this.prisma.registerClosing.findMany({
        where: { operatorId, deviceId: q.deviceId, closedAt: { gte: new Date(Date.parse(q.from) - DAY_MS), lt: new Date(Date.parse(q.to) + 2 * DAY_MS) } },
        select: { closedAt: true, countedCents: true, expectedCents: true, leftCents: true },
      }),
      this.prisma.operator.findUniqueOrThrow({ where: { id: operatorId }, select: { name: true } }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    const lines = new Map<string, BookLine>();
    const on = (day: string): BookLine => {
      const known = lines.get(day);
      if (known) return known;
      const line: BookLine = { day: iso(day), receipts: 0, creditNotes: 0, salesCents: 0, refundsCents: 0, netCents: 0, byTax: {}, tpsCents: 0, tvqCents: 0, tipCents: 0, roundingCents: 0, payments: {}, depositCents: null, differenceCents: null };
      lines.set(day, line);
      return line;
    };
    const pay = (line: BookLine, mode: PaymentMode, cents: number) => { line.payments[mode] = (line.payments[mode] ?? 0) + cents; };
    for (const d of documents) {
      const line = on(d.day);
      const [subtotal, tip, adjust] = [Number(d.subtotal), Number(d.tip), Number(d.adjust)];
      if (d.kind === 'CREDIT_NOTE') { line.creditNotes += d.n; line.refundsCents += subtotal; } else { line.receipts += d.n; line.salesCents += subtotal; }
      line.netCents += subtotal;
      line.tpsCents += Number(d.tps);
      line.tvqCents += Number(d.tvq);
      line.tipCents += tip;
      line.roundingCents += adjust;
      pay(line, d.mode, Number(d.total) + tip + adjust);
    }
    for (const { day, mode, tip } of tipsBack) {
      const line = on(day);
      const back = mode === PaymentMode.ARG ? roundCash(tip) : tip; // given back from the drawer
      line.tipCents -= tip;
      line.roundingCents += tip - back;
      pay(line, mode, -back);
    }
    for (const t of taxes) on(t.day).byTax[t.tax] = Number(t.cents);
    for (const c of closings) {
      const day = civilTime(c.closedAt).civilDate;
      if (day < from || day > to) continue;
      const line = on(day);
      line.depositCents = (line.depositCents ?? 0) + c.countedCents - c.leftCents;
      line.differenceCents = (line.differenceCents ?? 0) + c.countedCents - c.expectedCents;
    }
    const now = civilTime();
    return { business: business.name, from: q.from, to: q.to, until: to >= now.civilDate && from <= now.civilDate ? now.datTrans.slice(8, 12) : null, lines: [...lines.values()].sort((a, b) => a.day.localeCompare(b.day)) };
  }

  /** For a spreadsheet in French, like the other exports. The kinds of payment that were used, in the order of Revenu Québec's list. */
  async csv(operatorId: string, q: SalesReportDto): Promise<string> {
    const { lines } = await this.read(operatorId, q);
    const modes = (Object.keys(PAYMENT_LABEL) as PaymentMode[]).filter((m) => lines.some((l) => l.payments[m]));
    const columns: Array<[string, (l: BookLine) => number | null]> = [
      ['Ventes avant taxes', (l) => l.salesCents],
      ['Notes de crédit avant taxes', (l) => l.refundsCents],
      ['Ventes nettes', (l) => l.netCents],
      ...(Object.keys(TAXES) as ItemTax[]).map((t): [string, (l: BookLine) => number] => [`Dont ${TAXES[t]}`, (l) => l.byTax[t] ?? 0]),
      ['TPS', (l) => l.tpsCents],
      ['TVQ', (l) => l.tvqCents],
      ['Pourboires', (l) => l.tipCents],
      ['Arrondi du comptant', (l) => l.roundingCents],
      ['Total encaissé', (l) => Object.values(l.payments).reduce((s, c) => s + c, 0)],
      ...modes.map((m): [string, (l: BookLine) => number] => [PAYMENT_LABEL[m], (l) => l.payments[m] ?? 0]),
      ['Dépôt', (l) => l.depositCents],
      ['Écart de caisse', (l) => l.differenceCents],
    ];
    const total = (of: (l: BookLine) => number | null) => lines.reduce<number | null>((s, l) => { const c = of(l); return c === null ? s : (s ?? 0) + c; }, null);
    const rows = [
      ['Jour', 'Factures', 'Notes de crédit', ...columns.map(([title]) => title)],
      ...lines.map((l) => [l.day, String(l.receipts), String(l.creditNotes), ...columns.map(([, of]) => csvMoney(of(l)))]),
      ['Total', String(lines.reduce((n, l) => n + l.receipts, 0)), String(lines.reduce((n, l) => n + l.creditNotes, 0)), ...columns.map(([, of]) => csvMoney(total(of)))],
    ];
    return `\uFEFF${rows.map((r) => `${r.join(';')}\r\n`).join('')}`;
  }
}

/** The page says the same (frontend/src/lib/book.ts). */
export const TAXES: Record<ItemTax, string> = { FP: 'ventes avec TPS et TVQ', F: 'ventes avec TPS seulement', P: 'ventes avec TVQ seulement', NON: 'ventes sans taxe' };

@Controller('reports/book')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGERS)
export class SalesBookController {
  constructor(private readonly book: SalesBookService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  read(@CurrentUser() u: AuthUser, @Query() q: SalesReportDto) {
    return this.book.read(u.operatorId, q);
  }

  @Get('csv')
  async csv(@CurrentUser() u: AuthUser, @Query() q: SalesReportDto, @Res() res: Response): Promise<void> {
    const csv = await this.book.csv(u.operatorId, q);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="livre-des-ventes-${q.from}-au-${q.to}.csv"`, 'Cache-Control': 'no-store' }).send(csv);
  }
}
