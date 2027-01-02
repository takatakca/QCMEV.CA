/**
 * « Une facture ou plusieurs ? » An addition shared between the customers of a table who pay apart: each one has what they took,
 * and an item for several people is shared between them, to the cent. Revenu Québec publishes nothing about it (SPEC_GAPS #37),
 * so only documents that it does describe are issued:
 *  - the addition in force is revised, for the first customer: « FACTURE RÉVISÉE », a reference to the initial transaction;
 *  - each of the others has an addition of their own. PROVEN (« Utilisation de références »): the first transaction that tells a
 *    customer what to pay cannot carry a reference.
 * Each of them is a sale like any other (descriptions.ts): the same percentages as the addition, on what this customer takes; an
 * amount off is shared, to the cent, in proportion to it. Nobody has to give out a discount or a service charge.
 * They are all issued, or none: nothing that was ordered is lost on the way. Then each one goes on by itself: added to, paid,
 * left unpaid, or split again. Transaction.splitFromId, which is not transmitted, keeps the table together on the screen.
 */
import { BadRequestException, Body, ConflictException, Controller, HttpCode, Injectable, Param, Post, UseGuards } from '@nestjs/common';
import { AuditEventType, DocumentKind, MevStatus, Prisma, Transaction } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsUUID, Max, Min, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard, STAFF } from '../auth/auth';
import { shareOut } from '../common/money';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReceiptService } from '../receipts/receipt.service';
import { assertOpen, firstOf, isVersion, linkTo, Member, readBill, revisionOf } from './bill-state';
import { EnteredItem, enteredOf, saleLines } from './descriptions';
import { PRINT_FORMATS } from './dto/transaction.dto';
import { RequestKey, SameRequest } from './same-request';
import type { SaleDraft, SaleLine } from './trans-builder';
import { Issued, TransactionsService } from './transactions.service';

export const MAX_CUSTOMERS = 20;
/** « 6 x Bière » is six units, each for whoever had it. A weight, or more than that, is shared as a whole. */
const MAX_UNITS = 30;

export class SplitItemDto {
  /** An item of the addition. */
  @IsUUID('4', { message: 'items[].id must be an item of this addition' })
  id!: string;

  /** For each unit of it, the customers who take it, from 1. Several of them share it. */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_UNITS) @IsArray({ each: true })
  to!: number[][];
}

/** POST /api/transactions/:id/split: who takes what, for the whole addition. */
export class SplitBillDto {
  @IsInt() @Min(2) @Max(MAX_CUSTOMERS)
  customers!: number;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500)
  @ValidateNested({ each: true }) @Type(() => SplitItemDto)
  items!: SplitItemDto[];

  /** For all of them. Default: the support of the addition. */
  @IsOptional() @IsIn(PRINT_FORMATS, { message: `printFormat must be one of ${PRINT_FORMATS.join(', ')}` })
  printFormat?: (typeof PRINT_FORMATS)[number];
}

/** POST /api/transactions/:id/split/printed */
export class PrintSplitDto {
  /** Nothing came out of the printer: these ones once more. Without it, all those that still wait for the printer. */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('4', { each: true })
  again?: string[];
}

export function unitsOf(line: Pick<SaleLine, 'quantity' | 'unitPriceCents' | 'totalCents'>): number {
  const n = Number(line.quantity);
  return Number.isInteger(n) && n <= MAX_UNITS && n * line.unitPriceCents === line.totalCents ? n : 1;
}

/** « Nachos (1/3) » */
export const partOf = (description: string, sharers: number) => {
  const part = ` (1/${sharers})`;
  return description.slice(0, 100 - part.length) + part;
};

/**
 * The lines of each customer. `to[i][u]`: who takes unit u of item i (the lines without a `kind`). A shared unit is one line, with
 * its part of the price: the cents that do not divide go to those who had the fewest of them so far.
 */
export function splitLines(lines: SaleLine[], to: number[][][], customers: number): SaleLine[][] {
  const { items, changes } = enteredOf(lines);
  const parts = Array.from({ length: customers }, (): EnteredItem[] => []);
  const extra = parts.map(() => 0);
  /** What each one has to pay of `cents`, in proportion to the weights. */
  const share = (cents: number, among: Array<{ customer: number; weight: number }>): number[] => {
    const who = (i: number) => among[i].customer;
    const { shares, more } = shareOut(cents, among.map((a) => a.weight), (a, b) => extra[who(a) - 1] - extra[who(b) - 1] || who(a) - who(b));
    for (const i of more) extra[who(i) - 1]++;
    return shares;
  };

  items.forEach(({ discount, ...line }, i) => {
    const units = unitsOf(line);
    const price = units > 1 ? line.unitPriceCents : line.totalCents;
    const taken: Array<{ customer: number; line: SaleLine }> = [];
    /** Same share of the same item, at the same price: one line. */
    const add = (customer: number, part: Pick<SaleLine, 'description' | 'quantity' | 'unitPriceCents' | 'totalCents'>) => {
      const same = taken.find((t) => t.customer === customer && t.line.description === part.description && t.line.unitPriceCents === part.unitPriceCents)?.line;
      if (!same) taken.push({ customer, line: { ...line, ...part } });
      else Object.assign(same, { quantity: String(Number(same.quantity) + Number(part.quantity)), totalCents: same.totalCents + part.totalCents });
    };
    for (const takers of to[i]) {
      if (takers.length === 1) {
        add(takers[0], { ...line, ...(units > 1 ? { quantity: '1', totalCents: price } : {}) });
        continue;
      }
      const cents = share(price, takers.map((customer) => ({ customer, weight: 1 })));
      takers.forEach((c, k) => add(c, { description: partOf(line.description, takers.length), quantity: '1', unitPriceCents: cents[k], totalCents: cents[k] }));
    }
    const less = discount?.cents ? share(-discount.cents, taken.map((t) => ({ customer: t.customer, weight: t.line.totalCents }))) : [];
    taken.forEach((t, k) => parts[t.customer - 1].push({ ...t.line, discount: less[k] ? { cents: -less[k] } : discount?.percent ? discount : undefined }));
  });

  const { discount, servicePercent } = changes;
  const less = discount?.cents ? share(-discount.cents, parts.map((p, i) => ({ customer: i + 1, weight: saleLines(p).reduce((s, l) => s + l.totalCents, 0) }))) : [];
  return parts.map((p, i) => saleLines(p, { discount: less[i] ? { cents: -less[i] } : discount?.percent ? discount : undefined, servicePercent }));
}

/** The people at the table, shared out between the additions: their number stays the same. */
const coversOf = (all: number | null, customers: number, i: number): number | undefined => (all ? Math.max(1, Math.floor(all / customers) + (i < all % customers ? 1 : 0)) : undefined);

/** The first version of the addition that was split first, for any bill of that table. Null: this one was never split. */
export async function splitRoot(db: Prisma.TransactionClient, version: Member): Promise<string | null> {
  const first = await db.transaction.findUniqueOrThrow({ where: { id: firstOf(version) }, select: { id: true, splitFromId: true, _count: { select: { splitInto: true } } } });
  return first.splitFromId ?? (first._count.splitInto ? first.id : null);
}

@Injectable()
export class SplitService {
  constructor(private readonly prisma: PrismaService, private readonly txs: TransactionsService, private readonly audit: AuditLogService, private readonly receipts: ReceiptService) {}

  async split(user: AuthUser, id: string, b: SplitBillDto, request?: SameRequest): Promise<Issued> {
    const bill = await this.txs.loadReferenceable(user.operatorId, id);
    if (!isVersion(bill) || bill.documentKind !== DocumentKind.ADDITION) throw new BadRequestException('Only an addition is split');
    const lines = this.txs.linesOf(bill);
    const items = bill.items.filter((i) => !i.kind); // the rest follows them
    const wanted = new Map(b.items.map((i) => [i.id, i.to]));
    const to = items.map((item) => {
      const takers = wanted.get(item.id);
      if (takers?.length !== unitsOf(item)) throw new BadRequestException(`item ${item.id}: "to" must name the customers of each of its ${unitsOf(item)} unit(s)`);
      for (const c of takers) {
        if (!c.length || new Set(c).size !== c.length || c.some((n) => !Number.isInteger(n) || n < 1 || n > b.customers)) throw new BadRequestException(`item ${item.id}: each unit goes to one or more customers, from 1 to ${b.customers}`);
      }
      return takers;
    });
    if (b.items.length !== items.length) throw new BadRequestException('items must name each item of this addition once');
    const parts = splitLines(lines, to, b.customers);
    const nothing = parts.findIndex((p) => !p.length);
    if (nothing >= 0) throw new BadRequestException(`customer ${nothing + 1} takes nothing`);

    const draftOf = (i: number): SaleDraft => ({
      ...this.txs.contentOf(bill),
      modImpr: 'FAC',
      formImpr: b.printFormat ?? bill.printFormat,
      nbClint: coversOf(bill.numberOfCovers, b.customers, i),
      lines: parts[i],
      taxOverride: undefined,
      replaces: i ? 0 : bill.replaces + 1,
    });
    const splitFromId = (await splitRoot(this.prisma, bill)) ?? firstOf(bill);
    const issued = await this.txs.issue({
      request,
      operatorId: user.operatorId,
      deviceId: bill.deviceId,
      userId: user.sub,
      ...(await revisionOf(this.prisma, bill)),
      externalRef: bill.externalRef,
      draft: draftOf(0),
      together: parts.slice(1).map((_, i) => ({ draft: draftOf(i + 1), splitFromId })),
      before: [bill.id],
      inTx: (tx, row) => assertOpen(tx, bill, row.id),
    });
    await this.audit.log({
      operatorId: user.operatorId,
      eventType: AuditEventType.TRANSACTION_MODIFIED,
      userId: user.sub,
      deviceId: bill.deviceId,
      entityId: issued.transaction.id,
      entityType: 'Transaction',
      description: `transaction ${bill.noTrans} split between ${b.customers} customers: transactions ${[issued.transaction, ...issued.others].map((t) => t.noTrans).join(', ')}`,
      metadata: { action: 'billSplit' satisfies AuditAction },
    });
    return issued;
  }

  /** The additions of a table that was split, as they stand now, in the order of the customers. Null: never split, or put back together. */
  async billsOf(version: Transaction) {
    const root = await splitRoot(this.prisma, version);
    if (!root) return null;
    const firsts = await this.prisma.transaction.findMany({ where: { OR: [{ id: root }, { splitFromId: root }] }, orderBy: { deviceSeq: 'asc' }, select: { id: true, replaces: true, relatedTransactionId: true } });
    const states = await Promise.all(firsts.map((first) => readBill(this.prisma, first)));
    const here = new Set(states.flatMap((s) => s.versions.map((v) => v.id)));
    const bills = (await Promise.all(states.map((s) => (s.groupedInto && here.has(s.groupedInto.id) ? [] : this.rowOf(s))))).flat();
    return bills.length > 1 ? bills : null;
  }

  /** One addition, where it stands now. None: refused, then done again, which is another one. */
  async rowOf({ versions, latest, closedBy, groupedInto }: Awaited<ReturnType<typeof readBill>>) {
    const last = versions.at(-1);
    const [inForce, refused] = await Promise.all([
      latest && this.prisma.transaction.findUnique({ where: { id: latest.id } }),
      last?.mevStatus === MevStatus.REJECTED ? this.prisma.transaction.findFirst({ where: { id: last.id, settledAt: null } }) : null,
    ]);
    const shown = inForce ?? refused;
    if (!shown) return [];
    const open = !!inForce && !closedBy && !groupedInto;
    return [{
      ...linkTo(shown),
      tableNumber: shown.tableNumber,
      totalCents: shown.totalCents,
      /** Waits for the printer of this dashboard, or to be sent from it. */
      toPrint: open && (await this.txs.paperState(shown)) === 'ready',
      toSend: open && (await this.txs.electronicState(shown)) === 'ready',
      given: !!(shown.printedAt ?? shown.sentAt),
      closedBy,
      groupedInto,
      /** MEV-WEB refused the last thing done to this one: to do again first (refused.ts). */
      refused: refused && linkTo(refused),
    }];
  }

  /** What the dashboard is about to print in one go, each one noted as printed (TransactionsService.markPrinted). */
  async print(user: AuthUser, id: string, again?: string[]) {
    const bills = (await this.billsOf(await this.txs.loadOwned(user.operatorId, id))) ?? [];
    const wanted = bills.filter((x) => (again ? again.includes(x.id) : x.toPrint));
    const sheets = await Promise.all(wanted.map(async (x) => ({ id: x.id, receipt: await this.receipts.build(x.id, user.operatorId) })));
    const printed: typeof sheets = [];
    for (const sheet of sheets) {
      try {
        await this.txs.markPrinted({ operatorId: user.operatorId, id: sheet.id, userId: user.sub, again: !!again });
        printed.push(sheet);
      } catch (e) {
        if (!(e instanceof ConflictException)) throw e; // printed from another screen meanwhile
      }
    }
    return printed;
  }
}

@Controller('transactions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF)
export class SplitController {
  constructor(private readonly splits: SplitService, private readonly txs: TransactionsService, private readonly receipts: ReceiptService) {}

  /** Answers the addition of the first customer, as POST /api/transactions does; GET :id/settlement has them all. */
  @Post(':id/split')
  async split(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: SplitBillDto, @RequestKey() request?: SameRequest) {
    const r = await this.txs.once(u.operatorId, request, () => this.splits.split(u, id, b, request));
    return { ...r.transaction, warnings: r.warnings, receipt: await this.receipts.build(r.transaction.id, u.operatorId) };
  }

  /** Called just before the additions of a table are printed together: answers what to print. One request, however many they are. */
  @Post(':id/split/printed')
  @HttpCode(200)
  async printed(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: PrintSplitDto) {
    return { printed: await this.splits.print(u, id, b.again) };
  }
}
