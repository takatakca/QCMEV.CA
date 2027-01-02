/**
 * What the restaurant sold: for its owner, not for Revenu Québec (that one is reports.ts). GET /api/reports/sales, managers only.
 *
 *  - The sales are those of the totals everywhere else (COUNTED, transactions/sales.ts): closing receipts minus credit notes, never an
 *    addition, a copy, a training document, nor twice a sale that MEV-WEB refused and that was done again.
 *  - One reading of the database for all of it (REPEATABLE READ): a sale that arrives meanwhile is in every figure, or in none. The
 *    items, their discounts and the service charges add up to the sales before taxes, to the cent; so do the days, the registers and
 *    the kinds of payment.
 *  - A refund is taken off the day it was made. Given back, corrected or done again by someone else, a sale stays the sale of the
 *    person who made it. The hours are those of the sales alone: they say when the restaurant is busy.
 *  - A tip that went back with a corrected receipt is taken off the payment that it came with (CORRECTED_SQL).
 *  - Up to seven days: also the same days of the week before; a day that is not over is compared up to the same time.
 */
import { BadRequestException, Controller, Get, Header, Injectable, Query, Res, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import type { Response } from 'express';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard } from '../auth/auth';
import { civilTime } from '../common/time';
import { PrismaService } from '../prisma/prisma.service';
import { civilDay, CORRECTED_SQL, COUNTED_SQL, csvMoney, csvText, EXPORT_MAX_DAYS, ISO_DATE, personName } from '../transactions/sales';

export class SalesReportDto {
  @Matches(ISO_DATE, { message: 'from must be a date: AAAA-MM-JJ' }) from!: string;
  @Matches(ISO_DATE, { message: 'to must be a date: AAAA-MM-JJ' }) to!: string;
  @IsOptional() @IsUUID('4') deviceId?: string;
}

const COMPARED_DAYS = 7;
const DAY_MS = 86_400_000;
/** AAAAMMJJ, some days later. */
const shift = (day: string, days: number) => new Date(Date.parse(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10).replace(/-/g, '');
const iso = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;

interface Group {
  by: number;
  kind: 'RECEIPT' | 'CREDIT_NOTE';
  civilDate: string; hour: string; paymentMode: string; userId: string; serviceType: string | null; deviceId: string;
  n: number; subtotal: bigint; tps: bigint; tvq: bigint; total: bigint; tip: bigint;
}
/** GROUPING(civilDate, hour, paymentMode, userId, serviceType, deviceId): a 0 for the column that the row is about. */
const ALL = 0b111111;
const [DAY, HOUR, PAYMENT, PERSON, SERVICE, DEVICE] = [5, 4, 3, 2, 1, 0].map((bit) => ALL - (1 << bit));

export interface ItemRow { description: string; inPackage: boolean; quantity: number; cents: number }
export interface SoldItem { name: string; quantity: number; cents: number }

/**
 * « poutine » and « Poutine » are one item; « Bière (1/3) », one customer's share of it (split.ts), is a third of a « Bière », unless
 * the menu sells something by that name. An item of a package was served, and paid elsewhere: it counts, and brings nothing.
 */
export function soldItems(rows: ItemRow[], menu: string[]): SoldItem[] {
  const clean = (text: string) => text.trim().replace(/\s+/g, ' ');
  const onMenu = new Set(menu.map((name) => clean(name).toLowerCase()));
  const items = new Map<string, SoldItem & { most: number }>();
  for (const row of rows) {
    const written = clean(row.description);
    const share = onMenu.has(written.toLowerCase()) ? null : /^(.+) \(1\/(\d{1,2})\)$/.exec(written);
    const name = share ? share[1] : written;
    const item = items.get(name.toLowerCase()) ?? { name, quantity: 0, cents: 0, most: 0 };
    items.set(name.toLowerCase(), item);
    if (Math.abs(row.cents) > item.most) { item.most = Math.abs(row.cents); item.name = name; } // as it is written most of the time
    item.quantity += share ? row.quantity / Number(share[2]) : row.quantity;
    if (!row.inPackage) item.cents += row.cents;
  }
  return [...items.values()]
    .map(({ name, quantity, cents }) => ({ name, quantity: Math.round(quantity * 1000) / 1000, cents }))
    .filter((i) => i.quantity || i.cents) // sold, then given back whole
    .sort((a, b) => b.cents - a.cents || b.quantity - a.quantity || a.name.localeCompare(b.name, 'fr'));
}

@Injectable()
export class SalesReportService {
  constructor(private readonly prisma: PrismaService) {}

  async report(operatorId: string, q: SalesReportDto) {
    const [from, to] = [civilDay(q.from, 'from'), civilDay(q.to, 'to')];
    if (from > to) throw new BadRequestException('from must not be after to');
    const days = (Date.parse(q.to) - Date.parse(q.from)) / DAY_MS + 1;
    if (days > EXPORT_MAX_DAYS) throw new BadRequestException(`A report covers ${EXPORT_MAX_DAYS} days at most`);
    const device = q.deviceId ? Prisma.sql`AND t."deviceId" = ${q.deviceId}` : Prisma.empty;
    const during = (first: string, last: string) => Prisma.sql`t."operatorId" = ${operatorId} AND t."civilDate" BETWEEN ${first} AND ${last} AND ${COUNTED_SQL} ${device}`;
    const now = civilTime();
    const compared = days <= COMPARED_DAYS ? { from: shift(from, -7), to: shift(to, -7) } : null;
    const before = compared ?? { from, to };
    // Today is not over: the same day of last week, up to the same time.
    const until = to === now.civilDate ? Prisma.sql`AND t."datTrans" <= ${`${before.to}${now.datTrans.slice(8)}`}` : Prisma.empty;

    const [groups, items, moved, [was], menu, people, devices, business] = await this.prisma.$transaction([
      this.prisma.$queryRaw<Group[]>`
        SELECT GROUPING("civilDate", "hour", "paymentMode", "userId", "serviceType", "deviceId")::int AS "by", "kind", "civilDate", "hour", "paymentMode", "userId", "serviceType", "deviceId",
          SUM("n")::int AS "n", SUM("subtotalCents") AS "subtotal", SUM("tpsCents") AS "tps", SUM("tvqCents") AS "tvq", SUM("totalCents") AS "total", COALESCE(SUM("tipCents"), 0) AS "tip"
        FROM (SELECT 1 AS "n", t."documentKind"::text AS "kind", t."civilDate", substr(t."datTrans", 9, 2) AS "hour", t."paymentMode"::text, t."userId", t."serviceType"::text, t."deviceId",
                t."subtotalCents", t."tpsCents", t."tvqCents", t."totalCents", t."tipCents" FROM "Transaction" t WHERE ${during(from, to)}
              UNION ALL SELECT 0, 'RECEIPT', t."civilDate", substr(t."datTrans", 9, 2), w."paymentMode"::text, t."userId", t."serviceType"::text, t."deviceId", 0, 0, 0, 0, -w."tipCents"
                FROM "Transaction" t JOIN ${CORRECTED_SQL} WHERE ${during(from, to)}) s
        GROUP BY GROUPING SETS (("kind"), ("kind", "civilDate"), ("kind", "hour"), ("kind", "paymentMode"), ("kind", "userId"), ("kind", "serviceType"), ("kind", "deviceId"))`,
      this.prisma.$queryRaw<Array<{ description: string; line: string | null; inPackage: boolean; quantity: number; cents: bigint }>>`
        SELECT CASE WHEN i."kind" IS NULL THEN i."description" ELSE '' END AS "description", i."kind"::text AS "line", i."inPackage",
          SUM(CASE WHEN t."documentKind" = 'CREDIT_NOTE' THEN -i."quantity"::numeric ELSE i."quantity"::numeric END)::float8 AS "quantity", SUM(i."totalCents") AS "cents"
        FROM "TransactionItem" i JOIN "Transaction" t ON t."id" = i."transactionId" WHERE ${during(from, to)}
        GROUP BY 1, 2, 3`,
      // Back to the first sale: from what does it again, gives it back or corrects it.
      this.prisma.$queryRaw<Array<Pick<Group, 'kind' | 'n' | 'subtotal' | 'tip'> & { by: string; seller: string }>>`
        WITH RECURSIVE "origin" AS (
          SELECT t."documentKind"::text AS "kind", t."subtotalCents", COALESCE(t."tipCents", 0) - COALESCE(w."tipCents", 0) AS "tipCents", t."userId" AS "by", t."userId" AS "seller", COALESCE(t."redoOfId", r."id") AS "from"
          FROM "Transaction" t LEFT JOIN "Transaction" r ON r."id" = t."relatedTransactionId" AND r."transactionType" = 'RFER' LEFT JOIN ${CORRECTED_SQL}
          WHERE ${during(from, to)} AND COALESCE(t."redoOfId", r."id") IS NOT NULL
          UNION ALL
          SELECT o."kind", o."subtotalCents", o."tipCents", o."by", p."userId", COALESCE(p."redoOfId", r."id")
          FROM "origin" o JOIN "Transaction" p ON p."id" = o."from" LEFT JOIN "Transaction" r ON r."id" = p."relatedTransactionId" AND r."transactionType" = 'RFER'
        )
        SELECT "kind", "by", "seller", COUNT(*)::int AS "n", SUM("subtotalCents") AS "subtotal", COALESCE(SUM("tipCents"), 0) AS "tip"
        FROM "origin" WHERE "from" IS NULL AND "by" <> "seller" GROUP BY 1, 2, 3`,
      this.prisma.$queryRaw<Array<{ n: number; cents: bigint }>>`
        SELECT COUNT(*) FILTER (WHERE t."documentKind" = 'RECEIPT')::int AS "n", COALESCE(SUM(t."subtotalCents"), 0) AS "cents" FROM "Transaction" t WHERE ${during(before.from, before.to)} ${until}`,
      this.prisma.menuItem.findMany({ where: { operatorId }, select: { name: true } }),
      this.prisma.sEVUser.findMany({ where: { operatorId }, select: { id: true, firstName: true, lastName: true, username: true, erasedAt: true } }),
      this.prisma.device.findMany({ where: { operatorId }, select: { id: true, name: true, serialNumber: true } }),
      this.prisma.operator.findUniqueOrThrow({ where: { id: operatorId }, select: { name: true } }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    /** The receipts and the credit notes of each value of a column, side by side. */
    const each = <K extends 'civilDate' | 'hour' | 'paymentMode' | 'userId' | 'serviceType' | 'deviceId'>(by: number, column: K) => {
      const rows = new Map<Group[K], { receipts: number; creditNotes: number; salesCents: number; refundsCents: number; totalCents: number; tipCents: number }>();
      for (const g of groups.filter((x) => x.by === by)) {
        const row = rows.get(g[column]) ?? { receipts: 0, creditNotes: 0, salesCents: 0, refundsCents: 0, totalCents: 0, tipCents: 0 };
        if (g.kind === 'RECEIPT') { row.receipts += g.n; row.salesCents += Number(g.subtotal); } else { row.creditNotes += g.n; row.refundsCents += Number(g.subtotal); }
        row.totalCents += Number(g.total);
        row.tipCents += Number(g.tip);
        rows.set(g[column], row);
      }
      return [...rows].map(([key, row]) => ({ key, ...row, netCents: row.salesCents + row.refundsCents }));
    };
    const whole = groups.filter((g) => g.by === ALL);
    const sum = (k: 'subtotal' | 'tps' | 'tvq' | 'total' | 'tip', kind?: Group['kind']) => whole.filter((g) => !kind || g.kind === kind).reduce((s, g) => s + Number(g[k]), 0);
    const count = (kind: Group['kind']) => whole.find((g) => g.kind === kind)?.n ?? 0;
    const lines = (line: string) => items.filter((i) => i.line === line).reduce((s, i) => s + Number(i.cents), 0);
    const nameOf = new Map(people.map((p) => [p.id, personName(p)]));
    const registerOf = new Map(devices.map((d) => [d.id, d.name ?? d.serialNumber]));
    const sellers = new Map<string, { receipts: number; salesCents: number; refundsCents: number; tipCents: number }>();
    const made = (id: string, g: Pick<Group, 'kind' | 'n' | 'subtotal' | 'tip'>, sign: 1 | -1) => {
      const p = sellers.get(id) ?? { receipts: 0, salesCents: 0, refundsCents: 0, tipCents: 0 };
      if (g.kind === 'RECEIPT') { p.receipts += sign * g.n; p.salesCents += sign * Number(g.subtotal); } else p.refundsCents += sign * Number(g.subtotal);
      p.tipCents += sign * Number(g.tip);
      sellers.set(id, p);
    };
    for (const g of groups.filter((x) => x.by === PERSON)) made(g.userId, g, 1);
    for (const m of moved) { made(m.by, m, -1); made(m.seller, m, 1); }
    const biggest = <T extends { salesCents: number }>(rows: T[]) => rows.sort((a, b) => b.salesCents - a.salesCents);

    return {
      business: business.name,
      from: q.from,
      to: q.to,
      /** When today is in it: read at that time (hhmm), and it is not over. */
      until: to >= now.civilDate && from <= now.civilDate ? now.datTrans.slice(8, 12) : null,
      totals: {
        receipts: count('RECEIPT'), creditNotes: count('CREDIT_NOTE'), salesCents: sum('subtotal', 'RECEIPT'), refundsCents: sum('subtotal', 'CREDIT_NOTE'), netCents: sum('subtotal'),
        tpsCents: sum('tps'), tvqCents: sum('tvq'), totalCents: sum('total'), tipCents: sum('tip'),
        /** Inside netCents: taken off (negative), and added. */
        discountCents: lines('DISCOUNT'), serviceCents: lines('SERVICE'),
        /** Served in a package, paid elsewhere: not in netCents. */
        packageCents: -lines('PACKAGE'),
      },
      before: compared && { from: iso(compared.from), to: iso(compared.to), sameTime: to === now.civilDate, receipts: was.n, netCents: Number(was.cents) },
      byDay: each(DAY, 'civilDate').map((d) => ({ day: iso(d.key), receipts: d.receipts, netCents: d.netCents })).sort((a, b) => a.day.localeCompare(b.day)),
      byHour: each(HOUR, 'hour').filter((h) => h.receipts).map((h) => ({ hour: Number(h.key), receipts: h.receipts, salesCents: h.salesCents })).sort((a, b) => a.hour - b.hour),
      items: soldItems(items.filter((i) => !i.line).map((i) => ({ description: i.description, inPackage: i.inPackage, quantity: i.quantity, cents: Number(i.cents) })), menu.map((m) => m.name)),
      byPayment: each(PAYMENT, 'paymentMode').map((p) => ({ mode: p.key, receipts: p.receipts, totalCents: p.totalCents, tipCents: p.tipCents })).sort((a, b) => b.totalCents - a.totalCents),
      byPerson: biggest([...sellers].map(([id, p]) => ({ id, name: nameOf.get(id) ?? '', ...p })).filter((p) => p.receipts || p.salesCents || p.refundsCents || p.tipCents)),
      byService: biggest(each(SERVICE, 'serviceType').filter((s) => s.receipts).map((s) => ({ type: s.key, receipts: s.receipts, salesCents: s.salesCents }))),
      byRegister: biggest(each(DEVICE, 'deviceId').map((d) => ({ id: d.key, name: registerOf.get(d.key) ?? '', receipts: d.receipts, salesCents: d.salesCents, netCents: d.netCents }))),
    };
  }

  /** For a spreadsheet in French, like the export of the sales: semicolons, decimal commas, a byte-order mark for the accents. */
  async itemsCsv(operatorId: string, q: SalesReportDto): Promise<string> {
    const { items, totals } = await this.report(operatorId, q);
    const rows = [
      ['Article', 'Quantité', 'Ventes avant taxes'],
      ...items.map((i) => [csvText(i.name), String(i.quantity).replace('.', ','), csvMoney(i.cents)]),
      ...(totals.discountCents ? [['Rabais', '', csvMoney(totals.discountCents)]] : []),
      ...(totals.serviceCents ? [['Frais de service', '', csvMoney(totals.serviceCents)]] : []),
      ['Total', '', csvMoney(totals.netCents)],
    ];
    return `\uFEFF${rows.map((r) => `${r.join(';')}\r\n`).join('')}`;
  }
}

@Controller('reports/sales')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGERS)
export class SalesReportController {
  constructor(private readonly reports: SalesReportService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  report(@CurrentUser() u: AuthUser, @Query() q: SalesReportDto) {
    return this.reports.report(u.operatorId, q);
  }

  @Get('items')
  async items(@CurrentUser() u: AuthUser, @Query() q: SalesReportDto, @Res() res: Response): Promise<void> {
    const csv = await this.reports.itemsCsv(u.operatorId, q);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="articles-${q.from}-au-${q.to}.csv"`, 'Cache-Control': 'no-store' }).send(csv);
  }
}
