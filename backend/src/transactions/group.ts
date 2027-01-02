/**
 * Two tables that join, someone who pays for everybody, a beer on the wrong addition. Revenu Québec lists the function among those
 * of certified systems (« Transférer, répartir ou grouper des items et des factures ») and publishes no rule of its own for it
 * (SPEC_GAPS #37). What is issued here follows « Utilisation de références » (PROVEN): a reference can link more than two
 * transactions, and a revised addition says how many documents it replaces.
 *  - grouped: one addition is revised with the items of the others. It refers to the initial transaction of each, and replaces
 *    every version of all of them, so nothing is left to close on the others. If MEV-WEB refuses it, they count again;
 *  - moved: both additions are revised, one without the items and one with them. Both, or neither.
 * A discount stays on what it was given on (descriptions.ts). On an item, it goes with the item. On a whole addition, it stays with
 * that addition when an item leaves it, and with its items when it is grouped. The service charge is that of the addition that
 * takes the others in: it applies to all that is on it. The site shows the totals before (frontend/src/lib/group.ts, compared in
 * test/group.spec.ts).
 * They may be on two registers: the row of each device is locked, always in the same order.
 */
import { BadRequestException, Body, Controller, Get, Injectable, Param, Post, UseGuards } from '@nestjs/common';
import { AuditEventType, DocumentKind, LineKind, Prisma, PrintFormat, Transaction } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsUUID, Min, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard, STAFF } from '../auth/auth';
import { shareOut, shareOf } from '../common/money';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReceiptService } from '../receipts/receipt.service';
import { assertOpen, firstOf, isVersion, readBill, revisionOf } from './bill-state';
import { Entered, EnteredItem, enteredOf, netByTax, PART, saleLines } from './descriptions';
import { sameDetails } from './item-details';
import { PRINT_FORMATS } from './dto/transaction.dto';
import { RequestKey, SameRequest } from './same-request';
import { partOf, splitRoot, SplitService, unitsOf } from './split';
import type { SaleLine } from './trans-builder';
import { Issued, TransactionsService, TxWithItems } from './transactions.service';

/** POST /api/transactions/:id/group */
export class GroupBillsDto {
  /** The open additions that this one takes in. */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ArrayUnique() @IsUUID('4', { each: true })
  with!: string[];

  /** Default: a document for the customer as soon as one of them was given to a customer. */
  @IsOptional() @IsIn(PRINT_FORMATS, { message: `printFormat must be one of ${PRINT_FORMATS.join(', ')}` })
  printFormat?: (typeof PRINT_FORMATS)[number];
}

export class MoveItemDto {
  /** An item of the addition that it leaves. */
  @IsUUID('4', { message: 'items[].id must be an item of this addition' })
  id!: string;

  /** How many of them. Left out: all. */
  @IsOptional() @IsInt() @Min(1)
  units?: number;
}

/** POST /api/transactions/:id/move */
export class MoveItemsDto {
  /** The open addition that receives them. */
  @IsUUID('4', { message: 'to must be an open addition' })
  to!: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ArrayUnique((i: MoveItemDto) => i?.id)
  @ValidateNested({ each: true }) @Type(() => MoveItemDto)
  items!: MoveItemDto[];
}

/** Units of a thing, at its price. One that has its own discount stays as it is: put with others, its percentage would round otherwise. */
const counted = (l: EnteredItem): boolean => Number.isInteger(Number(l.quantity)) && Number(l.quantity) * l.unitPriceCents === l.totalCents && !l.discount;
const sameThing = (a: EnteredItem, b: EnteredItem): boolean => a.description === b.description && a.unitPriceCents === b.unitPriceCents && a.tax === b.tax && a.activity === b.activity && !a.isModifier && !b.isModifier && !a.inPackage === !b.inPackage && sameDetails(a, b);

/** The same thing, at the same price, is one line. */
export function addLines(lines: EnteredItem[], more: EnteredItem[]): EnteredItem[] {
  const all = lines.map((l) => ({ ...l }));
  for (const line of more) {
    const same = counted(line) ? all.find((l) => counted(l) && sameThing(l, line)) : undefined;
    if (!same) all.push({ ...line });
    else Object.assign(same, { quantity: String(Number(same.quantity) + Number(line.quantity)), totalCents: same.totalCents + line.totalCents });
  }
  return all;
}

/**
 * All the parts of a shared dish are back on one addition: it is the dish again, at its price. `dishes`: what was on the
 * additions before they were split. A menu can have a « Pizza (1/2) » of its own, which is not half of anything.
 */
export function joinShares(lines: EnteredItem[], dishes: string[]): EnteredItem[] {
  for (const first of lines) {
    const of = PART.exec(first.description)?.[1];
    const dish = of && dishes.find((d) => partOf(d, Number(of)) === first.description);
    if (!dish || !counted(first)) continue;
    // The parts of one dish differ by a cent at most.
    const near = lines.filter((l) => counted(l) && !l.isModifier && l.description === first.description && l.tax === first.tax && l.activity === first.activity && !l.inPackage === !first.inPackage && sameDetails(l, first) && Math.abs(l.unitPriceCents - first.unitPriceCents) <= 1);
    const prices = near.map((l) => l.unitPriceCents);
    if (Math.max(...prices) - Math.min(...prices) > 1) continue;
    const units = near.reduce((n, l) => n + Number(l.quantity), 0) / Number(of);
    const total = near.reduce((sum, l) => sum + l.totalCents, 0);
    if (!Number.isInteger(units) || total % units) continue;
    const whole: EnteredItem = { ...first, description: dish, quantity: String(units), unitPriceCents: total / units, totalCents: total };
    const at = lines.findIndex((l) => near.includes(l));
    const rest = lines.filter((l) => !near.includes(l));
    // Again: a part can itself have been shared, and the same dish may already be there.
    return joinShares([...addLines(rest.slice(0, at), [whole]), ...rest.slice(at)], dishes);
  }
  return lines;
}

/** The discount on the whole of an addition, written on the items that it was given on: the same amounts, tax by tax. */
function onItems({ items, changes: { discount } }: Entered): EnteredItem[] {
  const worth = items.map((i) => (i.inPackage ? 0 : saleLines([i]).reduce((s, l) => s + l.totalCents, 0)));
  const less = items.map((i, at) => (i.inPackage ? 0 : i.totalCents - worth[at]));
  for (const off of saleLines(items, { discount }).filter((l) => l.kind === LineKind.DISCOUNT && l.ofLine === undefined)) {
    const of = items.flatMap((i, at) => (i.tax === off.tax && i.activity === off.activity && worth[at] ? [at] : []));
    shareOut(-off.totalCents, of.map((at) => worth[at])).shares.forEach((cents, k) => { less[of[k]] += cents; });
  }
  return items.map((i, at) => ({ ...i, discount: less[at] ? { cents: less[at] } : undefined }));
}

/** Several additions made one. The first one takes the others in. */
export function together(bills: Entered[]): Entered {
  const { servicePercent } = bills[0].changes;
  const discounts = bills.map((b) => b.changes.discount);
  const all = (of: (b: Entered) => EnteredItem[]) => bills.slice(1).reduce((items, b) => addLines(items, of(b)), of(bills[0]));
  const items = all((b) => b.items);
  const percent = discounts[0]?.percent;
  if (discounts.every((d) => d?.percent === percent && !d?.cents)) return { items, changes: { discount: percent ? { percent } : undefined, servicePercent } };
  const cents = discounts.reduce((s, d) => s + (d?.cents ?? 0), 0);
  if (discounts.every((d) => !d?.percent) && netByTax(items).filter((t) => t.cents > 0).length === 1) return { items, changes: { discount: { cents }, servicePercent } };
  return { items: all(onItems), changes: { servicePercent } };
}

/** What leaves an addition, and what stays on it. */
export function takeOut(items: Array<{ id: string }>, lines: EnteredItem[], asked: MoveItemDto[]): { moved: EnteredItem[]; left: EnteredItem[] } {
  const wanted = new Map(asked.map((a) => [a.id, a]));
  const unknown = asked.find((a) => !items.some((i) => i.id === a.id));
  if (unknown) throw new BadRequestException(`${unknown.id} is not an item of this addition`);
  const moved: EnteredItem[] = [];
  const left: EnteredItem[] = [];
  lines.forEach((line, i) => {
    const item = wanted.get(items[i].id);
    const units = unitsOf(line);
    const taken = item ? item.units ?? units : 0;
    if (taken > units) throw new BadRequestException(`item ${items[i].id}: there are only ${units} of it`);
    const cents = line.discount?.cents;
    const gone = cents ? shareOf(cents, taken, units) : 0; // an amount off goes with the units that it is for
    const some = (n: number, less: number): EnteredItem => (n === units ? line : { ...line, quantity: String(n), totalCents: n * line.unitPriceCents, ...(cents ? { discount: less ? { cents: less } : undefined } : {}) });
    if (taken) moved.push(some(taken, gone));
    if (taken < units) left.push(some(units - taken, (cents ?? 0) - gone));
  });
  return { moved, left };
}

@Injectable()
export class GroupService {
  constructor(private readonly prisma: PrismaService, private readonly txs: TransactionsService, private readonly audit: AuditLogService, private readonly splits: SplitService) {}

  /** The open additions that this one can be grouped with, or exchange items with, by table. `byTax`, `discount` and `servicePercent`: what the page needs to show the totals before. */
  async others(user: AuthUser, id: string) {
    const bill = await this.txs.loadOwned(user.operatorId, id);
    const open = await this.prisma.transaction.findMany({
      where: { operatorId: user.operatorId, awaitsClosing: true, documentKind: DocumentKind.ADDITION, transactionMode: bill.transactionMode, id: { not: id } },
      orderBy: [{ createdAt: 'asc' }, { deviceSeq: 'asc' }],
      take: 300,
      select: { id: true, noTrans: true, tableNumber: true, totalCents: true, printedAt: true, sentAt: true, items: { orderBy: { sortOrder: 'asc' } } },
    });
    const byTable = new Intl.Collator('fr-CA', { numeric: true });
    return open.sort((a, b) => byTable.compare(a.tableNumber ?? '\uffff', b.tableNumber ?? '\uffff')).map(({ items, printedAt, sentAt, ...o }) => {
      const entered = enteredOf(this.txs.linesOf({ items }));
      return { ...o, given: !!(printedAt ?? sentAt), byTax: netByTax(entered.items), ...entered.changes };
    });
  }

  private async load(user: AuthUser, id: string): Promise<TxWithItems> {
    const bill = await this.txs.loadReferenceable(user.operatorId, id);
    if (!isVersion(bill) || bill.documentKind !== DocumentKind.ADDITION) throw new BadRequestException('Only additions are grouped, or exchange items');
    return bill;
  }

  async group(user: AuthUser, id: string, b: GroupBillsDto, request?: SameRequest): Promise<Issued> {
    const into = await this.load(user, id);
    const others = await Promise.all(b.with.map((o) => this.load(user, o)));
    const all = [into, ...others];
    if (others.some((o) => firstOf(o) === firstOf(into))) throw new BadRequestException('An addition is not grouped with itself');
    if (others.some((o) => o.transactionMode !== into.transactionMode)) throw new BadRequestException('A training addition is not grouped with a real one');
    const given = all.find((x) => x.printFormat !== PrintFormat.NON);
    const covers = all.reduce((sum, x) => sum + (x.numberOfCovers ?? 0), 0);
    const { items, changes } = together(all.map((x) => enteredOf(this.txs.linesOf(x))));
    const issued = await this.txs.issue({
      request,
      operatorId: user.operatorId,
      deviceId: into.deviceId,
      userId: user.sub,
      externalRef: into.externalRef,
      ...(await this.taking(into, others)),
      draft: {
        ...this.txs.contentOf(into),
        modImpr: 'FAC',
        formImpr: b.printFormat ?? (given ?? into).printFormat,
        nbClint: covers || undefined,
        lines: saleLines(await this.whole(all, items), changes),
        taxOverride: undefined,
        replaces: all.reduce((n, x) => n + x.replaces + 1, 0),
      },
    });
    await this.trace(user, issued.transaction, 'billsGrouped', `transactions ${others.map((o) => o.noTrans).join(', ')} grouped with transaction ${into.noTrans}`);
    return issued;
  }

  /** The parts of a dish that `bills` shared are the dish again, when they are all there. */
  private async whole(bills: Transaction[], lines: EnteredItem[]): Promise<EnteredItem[]> {
    if (!lines.some((l) => PART.test(l.description))) return lines;
    const roots = (await Promise.all(bills.map((x) => splitRoot(this.prisma, x)))).filter((r) => r !== null);
    const firsts = { OR: [{ id: { in: roots } }, { splitFromId: { in: roots } }] };
    const items = await this.prisma.transactionItem.findMany({ where: { transaction: { OR: [firsts, { related: firsts, replaces: { gt: 0 } }] } }, distinct: ['description'], select: { description: true } });
    return joinShares(lines, items.map((i) => i.description));
  }

  /** What a version of `into` that takes in `others` refers to, and what is checked and noted in the same database transaction. */
  async taking(into: Transaction, others: Transaction[]) {
    const own = await revisionOf(this.prisma, into);
    const theirs = await Promise.all(others.map(async (o) => {
      const { relatedTransactionId, alsoRefersTo } = await revisionOf(this.prisma, o);
      return [await this.prisma.transaction.findUniqueOrThrow({ where: { id: relatedTransactionId } }), ...alsoRefersTo];
    }));
    return {
      relatedTransactionId: own.relatedTransactionId,
      alsoRefersTo: [...own.alsoRefersTo, ...theirs.flat()],
      alsoLocks: others.map((o) => o.deviceId),
      before: [into, ...others].map((x) => x.id),
      inTx: async (tx: Prisma.TransactionClient, row: Transaction) => {
        await assertOpen(tx, into, row.id);
        for (const o of others) {
          await assertOpen(tx, o, row.id);
          await tx.transaction.update({ where: { id: firstOf(o) }, data: { groupedIntoId: row.id } });
        }
      },
    };
  }

  async move(user: AuthUser, id: string, b: MoveItemsDto, request?: SameRequest): Promise<Issued> {
    const [from, to] = await Promise.all([this.load(user, id), this.load(user, b.to)]);
    if (firstOf(from) === firstOf(to)) throw new BadRequestException('The items are already on this addition');
    if (from.transactionMode !== to.transactionMode) throw new BadRequestException('Items do not go from a training addition to a real one, nor back');
    const [here, there] = [from, to].map((x) => enteredOf(this.txs.linesOf(x)));
    const { moved, left } = takeOut(from.items.filter((i) => !i.kind), here.items, b.items);
    if (!left.length) throw new BadRequestException('Nothing would be left: group the two additions instead');
    const revised = async (bill: TxWithItems, lines: SaleLine[]) => ({
      deviceId: bill.deviceId,
      externalRef: bill.externalRef,
      ...(await revisionOf(this.prisma, bill)),
      draft: { ...this.txs.contentOf(bill), modImpr: 'FAC' as const, formImpr: bill.printFormat, lines, taxOverride: undefined, replaces: bill.replaces + 1 },
      inTx: (tx: Prisma.TransactionClient, row: Transaction) => assertOpen(tx, bill, row.id),
    });
    const issued = await this.txs.issue({
      request,
      operatorId: user.operatorId,
      userId: user.sub,
      ...(await revised(from, saleLines(left, here.changes))),
      together: [await revised(to, saleLines(await this.whole([from, to], addLines(there.items, moved)), there.changes))],
      before: [from.id, to.id],
    });
    await this.trace(user, issued.transaction, 'itemsMoved', `items moved from transaction ${from.noTrans} (now ${issued.transaction.noTrans}) to transaction ${to.noTrans} (now ${issued.others[0].noTrans})`);
    return issued;
  }

  /** The two additions, where they stand now. */
  async rowsOf(operatorId: string, ids: string[]) {
    return (await Promise.all(ids.map(async (id) => this.splits.rowOf(await readBill(this.prisma, await this.txs.loadOwned(operatorId, id)))))).flat();
  }

  private trace(user: AuthUser, on: Transaction, action: AuditAction, description: string) {
    return this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.TRANSACTION_MODIFIED, userId: user.sub, deviceId: on.deviceId, entityId: on.id, entityType: 'Transaction', description, metadata: { action } });
  }
}

@Controller('transactions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF)
export class GroupController {
  constructor(private readonly groups: GroupService, private readonly txs: TransactionsService, private readonly receipts: ReceiptService) {}

  @Get(':id/others')
  async others(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return { bills: await this.groups.others(u, id) };
  }

  /** The same answer as POST /api/transactions: the addition that bills them all. */
  @Post(':id/group')
  async group(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: GroupBillsDto, @RequestKey() request?: SameRequest) {
    return this.answer(u, await this.txs.once(u.operatorId, request, () => this.groups.group(u, id, b, request)));
  }

  /** Answers the addition that the items left, as POST /api/transactions does, and `bills`: this one, then the one that has them now. */
  @Post(':id/move')
  async move(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: MoveItemsDto, @RequestKey() request?: SameRequest) {
    const r = await this.txs.once(u.operatorId, request, () => this.groups.move(u, id, b, request));
    return { ...(await this.answer(u, r)), bills: await this.groups.rowsOf(u.operatorId, [id, b.to]) };
  }

  private async answer(u: AuthUser, r: Issued) {
    return { ...r.transaction, warnings: r.warnings, receipt: await this.receipts.build(r.transaction.id, u.operatorId) };
  }
}
