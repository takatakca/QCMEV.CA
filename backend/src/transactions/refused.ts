/**
 * What MEV-WEB refused. Revenu Québec does not have it, it is never sent again as it is, and the signature chain goes on. The
 * public pages do not say what follows (SPEC_GAPS #44), so nothing is left to chance: it stays on the dashboard until
 *  - it is done again, in one gesture or by the usual way: the same content, a new number, signed now, with a reference to what
 *    MEV-WEB has of the same sale. From then on, only the new one counts in the totals;
 *  - or a manager says what became of it, which the activity log keeps with their name.
 * One case is dangerous: it had been sent before, and the answer was lost (Transaction.maybeReceived). The refusal may then mean
 * that Revenu Québec has it already, and doing it again would declare the sale twice. PROVEN (« Consultation des données »):
 * « Mon dossier pour les entreprises » shows the transactions of the last four months. A manager looks there first.
 */
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, HttpCode, HttpException, Injectable, Param, Post, UseGuards } from '@nestjs/common';
import { AuditEventType, DocumentKind, LogSeverity, MevStatus, PrintMode, Transaction } from '@prisma/client';
import { IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard, STAFF } from '../auth/auth';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReceiptService } from '../receipts/receipt.service';
import type { TransCore } from '../mev-web/mev-web.types';
import { assertOpen, isVersion, readBill, refreshBill } from './bill-state';
import { assertNotCorrected } from './corrections';
import { GroupService } from './group';
import { refundAccepted } from './refunds';
import { isClosing, settle, TO_SETTLE } from './refused-state';
import { RequestKey, SameRequest } from './same-request';
import { splitRoot } from './split';
import { PaymentCode, SaleRuleError } from './trans-builder';
import { IssueRequest, Issued, IssueResult, LocationNotReadyError, TransactionsService, TxWithItems } from './transactions.service';

/** Choices, not free text: what is written in the activity log is kept for good. */
const HOW = {
  /** Seen in « Mon dossier », or confirmed by them: it becomes an accepted document like any other. */
  RECEIVED: 'refusedReceived',
  /** Typed again by hand, in another sale: that one counts. */
  REENTERED: 'refusedReentered',
  /** A trial, a copy that nobody needs: it does not count. */
  NOTHING_TO_SEND: 'refusedNothingToSend',
} as const satisfies Record<string, AuditAction>;

export class RedoDto {
  /** A manager looked in « Mon dossier », and it is not there. Needed when an earlier sending got no answer. */
  @IsOptional() @IsBoolean()
  notReceived?: boolean;
}

/** Each one is signed and sent: a few at a time, well within the time a browser waits. */
export const REDO_AT_ONCE = 20;

export class RedoAllDto {
  /** `next` of the answer before. */
  @IsOptional() @IsUUID('4')
  after?: string;
}

export class SettleDto {
  @IsIn(Object.keys(HOW), { message: `how must be one of ${Object.keys(HOW).join(', ')}` })
  how!: keyof typeof HOW;
}

const refusal = (error: string, message: string, on?: { id: string }) => new ConflictException({ statusCode: 409, error, message, id: on?.id });

@Injectable()
export class RefusedService {
  constructor(private readonly prisma: PrismaService, private readonly txs: TransactionsService, private readonly audit: AuditLogService, private readonly groups: GroupService) {}

  async redo(user: AuthUser, id: string, b: RedoDto, request?: SameRequest): Promise<Issued> {
    const refused = await this.load(user, id);
    if (await this.txs.isFromFoodHub(refused)) throw refusal('issued_elsewhere', 'Food Hub issued this sale: do it again there');
    const manager = MANAGERS.some((r) => r === user.role);
    if (refused.maybeReceived && !(manager && b.notReceived)) throw refusal('maybe_received', 'An earlier sending got no answer: a manager must first look for it in « Mon dossier pour les entreprises »');
    const again = await this.issueAgain(user, refused, manager, request);
    await this.trace(user, refused, 'refusedRedone', `done again as transaction ${again.transaction.noTrans} of ${again.transaction.civilDate}`);
    return again;
  }

  /**
   * After an outage or a wrong setting, everything may have been refused: all that can be done again as it is, the oldest first
   * (a sale comes before its refund). What needs a person is left, with the sales of a device that cannot sign. It stops when
   * MEV-WEB refuses again (the cause comes first) or does not answer (each one would wait for it).
   */
  async redoAll(user: AuthUser, after?: string) {
    const from = after ? await this.txs.loadOwned(user.operatorId, after) : null;
    const some = await this.prisma.transaction.findMany({
      where: { operatorId: user.operatorId, ...TO_SETTLE, maybeReceived: false, ...(from ? { OR: [{ createdAt: { gt: from.createdAt } }, { createdAt: from.createdAt, id: { gt: from.id } }] } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: REDO_AT_ONCE,
      select: { id: true, deviceId: true },
    });
    const next = some.length === REDO_AT_ONCE ? some[some.length - 1].id : null;
    const notReady = new Map<string, LocationNotReadyError>();
    let done = 0;
    for (const { id, deviceId } of some) {
      if (notReady.has(deviceId)) continue;
      try {
        const { transaction: again } = await this.redo(user, id, {});
        if (again.mevStatus === MevStatus.REJECTED) return { done, next: null, refusedAgain: { id: again.id, noTrans: again.noTrans }, offline: false };
        done++;
        if (again.mevStatus === MevStatus.OFFLINE_PENDING) return { done, next: null, refusedAgain: null, offline: true };
      } catch (e) {
        if (e instanceof LocationNotReadyError && e.field !== 'usersReady') notReady.set(deviceId, e);
        else if (!(e instanceof SaleRuleError || (e instanceof HttpException && e.getStatus() < 500))) throw e;
      }
    }
    const [why] = notReady.values();
    if (why && !done && !next) throw why;
    return { done, next, refusedAgain: null, offline: false };
  }

  /** As it was, for the same sale: each kind of document keeps the rules of the usual way of issuing it. */
  private async issueAgain(user: AuthUser, refused: TxWithItems, manager: boolean, request?: SameRequest): Promise<IssueResult> {
    const by = { operatorId: user.operatorId, userId: user.sub, request, redoOf: refused.id };
    const issue = async (on: string | null, inTx?: IssueRequest['inTx'], replaces = 0, others: Pick<IssueRequest, 'alsoRefersTo' | 'alsoLocks'> = {}) => this.txs.issue({
      ...by,
      deviceId: refused.deviceId,
      externalRef: refused.externalRef,
      occurredAt: refused.occurredAt ?? refused.createdAt,
      relatedTransactionId: on,
      splitFromId: on || !isVersion(refused) ? null : await splitRoot(this.prisma, refused), // it stays with the other additions of its table
      draft: { ...this.txs.contentOf(refused), modImpr: refused.printMode, formImpr: refused.printFormat, replaces },
      inTx,
      ...others,
      before: [refused.id], // the kitchen may have got its slip from the refused one
    });

    const related = refused.relatedTransactionId ? await this.txs.loadOwned(user.operatorId, refused.relatedTransactionId) : null;
    if (!related) return issue(null);
    if (isVersion(refused) || isClosing(refused, related)) {
      // What MEV-WEB has of this bill. Something newer: the bill went on without this document, whose content may be out of date.
      const bill = await this.openSince(user.operatorId, related, refused);
      if (!isVersion(refused)) return bill ? issue(bill.id, (tx, row) => assertOpen(tx, bill, row.id)) : issue(null);
      const grouped = await this.prisma.transaction.findMany({ where: { groupedIntoId: refused.id }, orderBy: [{ createdAt: 'asc' }, { deviceSeq: 'asc' }] });
      const taken = await Promise.all(grouped.map((g) => this.openSince(user.operatorId, g, refused)));
      if (!bill && !grouped.length) return issue(null); // nothing: this document starts the sale
      if (!bill || taken.includes(null)) throw refusal('redo_by_hand', 'MEV-WEB has nothing of one of the additions that it grouped: group them again');
      // It bills what several additions had: each must still be as it was, and not taken by another one since.
      const bills = taken as TxWithItems[];
      const { relatedTransactionId, inTx, ...others } = await this.groups.taking(bill, bills);
      const initials = (list: Array<{ noTrans: string; datTrans: string }>) => list.map((r) => `${r.datTrans}/${r.noTrans}`).sort().join();
      const own = await this.txs.loadOwned(user.operatorId, relatedTransactionId);
      if (initials([own, ...others.alsoRefersTo]) !== initials((refused.requestJson as unknown as TransCore).refs ?? [])) throw refusal('bill_replaced', 'One of the additions that it grouped went on without it', bill);
      return issue(relatedTransactionId, inTx, [bill, ...bills].reduce((n, x) => n + x.replaces + 1, 0), others);
    }

    const original = await this.inForce(user.operatorId, related);
    if (refused.printMode === PrintMode.RPR || refused.printMode === PrintMode.DUP) return this.txs.reprint({ ...by, originalId: original.id, mode: refused.printMode, printFormat: refused.printFormat });
    if (!manager) throw new ForbiddenException('Only a manager gives back or corrects a sale');
    if (refused.documentKind !== DocumentKind.CREDIT_NOTE) return issue(original.id, (tx, row) => assertNotCorrected(tx, original.id, row.id));
    const note = await this.prisma.transactionModification.findFirst({ where: { resultTransactionId: refused.id }, select: { reason: true, modificationType: true } });
    return this.txs.creditNote({
      ...by,
      originalId: original.id,
      full: false,
      items: refused.items.map((i) => {
        const place = related.items.findIndex((sold) => sold.id === i.refundsItemId);
        if (place < 0) throw refusal('redo_by_hand', 'This credit note does not say which items it gives back: make it again from the sale', original);
        return { id: original.items[place].id, quantity: i.quantity }; // the sale done again has the same items, in the same order
      }),
      modPai: refused.paymentMode as PaymentCode,
      byHand: refused.adjustCents !== null,
      formImpr: refused.printFormat,
      creditedTo: refused.creditedTo,
      reason: note?.reason,
      modificationType: note?.modificationType,
    });
  }

  /** The version of a bill that MEV-WEB has, still open and not touched since `refused` was made of it. Null: MEV-WEB has none. */
  private async openSince(operatorId: string, of: Transaction, refused: TxWithItems): Promise<TxWithItems | null> {
    const { latest, closedBy, groupedInto } = await readBill(this.prisma, of);
    if (closedBy) throw refusal('bill_closed', `The bill was closed by transaction ${closedBy.noTrans}`, closedBy);
    if (groupedInto) throw refusal('bill_grouped', `The bill was grouped into transaction ${groupedInto.noTrans}`, groupedInto);
    const bill = latest && (await this.txs.loadOwned(operatorId, latest.id));
    if (bill && (bill.deviceId === refused.deviceId ? bill.deviceSeq > refused.deviceSeq : bill.createdAt > refused.createdAt)) throw refusal('bill_replaced', `Transaction ${bill.noTrans} is the version in force`, bill);
    return bill;
  }

  /** What the refused document referred to, as MEV-WEB has it: that document, or the one that did it again. */
  private async inForce(operatorId: string, related: TxWithItems): Promise<TxWithItems> {
    let tx = related;
    while (tx.mevStatus === MevStatus.REJECTED) {
      const again = await this.prisma.transaction.findUnique({ where: { redoOfId: tx.id } });
      if (!again && tx.settledAt) throw refusal('redo_by_hand', `Transaction ${tx.noTrans}, which this one refers to, was settled by hand: make this one again from the sale that replaces it`);
      if (!again) throw refusal('redo_first', `MEV-WEB also refused transaction ${tx.noTrans}, which this one refers to: do that one again first`, tx);
      tx = await this.txs.loadOwned(operatorId, again.id);
    }
    return tx;
  }

  async settle(user: AuthUser, id: string, how: keyof typeof HOW): Promise<void> {
    const refused = await this.load(user, id);
    if (how === 'RECEIVED') {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Device" WHERE id = ${refused.deviceId} FOR UPDATE`; // as issue() does: see bill-state.ts
        await settle(tx, id, { mevStatus: MevStatus.ACCEPTED, maybeReceived: false });
        await refreshBill(tx, id);
        await refundAccepted(tx, id);
      });
    } else {
      await settle(this.prisma, id);
    }
    await this.trace(user, refused, HOW[how], 'settled by a manager');
  }

  private async load(user: AuthUser, id: string): Promise<TxWithItems> {
    const tx = await this.txs.loadOwned(user.operatorId, id);
    if (tx.settledAt) throw refusal('already_settled', 'This refused document is already settled');
    if (tx.mevStatus !== MevStatus.REJECTED) throw new BadRequestException('MEV-WEB did not refuse this document');
    return tx;
  }

  private trace(user: AuthUser, refused: TxWithItems, action: AuditAction, what: string) {
    return this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.TRANSACTION_MODIFIED, severity: LogSeverity.WARNING, userId: user.sub, deviceId: refused.deviceId, entityId: refused.id, entityType: 'Transaction', description: `transaction ${refused.noTrans} of ${refused.civilDate}, refused by MEV-WEB: ${what}`, metadata: { action } });
  }
}

@Controller('transactions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF)
export class RefusedController {
  constructor(private readonly refused: RefusedService, private readonly txs: TransactionsService, private readonly receipts: ReceiptService) {}

  /** To call again with `next`, until it is null. */
  @Post('redo-refused')
  @HttpCode(200)
  @Roles(...MANAGERS)
  redoAll(@CurrentUser() u: AuthUser, @Body() b: RedoAllDto) {
    return this.refused.redoAll(u, b.after);
  }

  /** The same answer as POST /api/transactions. */
  @Post(':id/redo')
  async redo(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: RedoDto, @RequestKey() request?: SameRequest) {
    const r = await this.txs.once(u.operatorId, request, () => this.refused.redo(u, id, b, request));
    return { ...r.transaction, warnings: r.warnings, receipt: await this.receipts.build(r.transaction.id, u.operatorId) };
  }

  @Post(':id/settle')
  @HttpCode(204)
  @Roles(...MANAGERS)
  settle(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: SettleDto) {
    return this.refused.settle(u, id, b.how);
  }
}
