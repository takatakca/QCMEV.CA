/**
 * From the order to its closing receipt, and the sales that come to nothing. What Revenu Québec publishes (PROVEN: « Types de
 * transactions », « Modes d'impression », « Modes de paiement », « Utilisation de références », « Remise de la facture » for
 * restaurants):
 *  - at a table, the order is recorded and sent as soon as it is taken, and again with each extra item, without printing; at
 *    the end of the meal it is sent once more and printed: the addition;
 *  - an addition or an estimate is always followed by a closing receipt that references it; a quote, when it is accepted;
 *  - the customer is given that receipt, unless they have the addition and only the payment mode is added to it;
 *  - any of the three can be revised before that: « FACTURE RÉVISÉE » (« ESTIMATION RÉVISÉE », « SOUMISSION RÉVISÉE »), the
 *    number of documents it replaces, and a reference to the initial transaction;
 *  - the customer leaves without paying or refuses to pay: a closing receipt in mode PSP, payment « Aucun paiement ».
 *    Everything is sent, nothing is printed for the customer; a copy kept by the merchant says « PAIEMENT NON REÇU »;
 *  - an estimate is refused, or a bill was a mistake: a closing receipt in mode ANN, « ESTIMATION ANNULÉE » or « FACTURE
 *    ANNULÉE », with the reason (« Description suffisamment détaillée… », descriptions.ts);
 *  - an entry is abandoned midway: what was already entered is sent, in mode ANN.
 * What it does not publish, and waits for SW-73 (SPEC_GAPS #36): the type of an abandoned entry (a closing receipt here, so
 * that nothing is left to close), the amounts of a cancellation (those of the bill here, #46), and the print support of PSP
 * and ANN (NON here). For a revision (SPEC_GAPS #39): the words
 * around the number, whether it counts the versions that were never printed (it does here), and which version its closing
 * receipt references (the last one here: the one that is paid).
 */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuditEventType, LogSeverity, MevStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard, STAFF } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { Tidy } from '../receipts/establishment.dto';
import { ReceiptService } from '../receipts/receipt.service';
import { assertOpen, groupedIn, isVersion, linkTo, readBill, revisionOf } from './bill-state';
import { cancellationLine } from './descriptions';
import { EnteredItemDto, PriceChangesDto, PRINT_FORMATS, SERVICE_TYPES } from './dto/transaction.dto';
import { assertGiven, paidInCash, PAYMENT_CODES, PaymentCode, SaleDraft, SaleRuleError, supportAfter } from './trans-builder';
import { RequestKey, SameRequest } from './same-request';
import { SplitService } from './split';
import { enteredLines } from './transactions.controller';
import { Issued, IssueResult, TransactionsService } from './transactions.service';

/** POST /api/transactions/:id/close */
export class CloseBillDto {
  /** PAID; UNPAID: left without paying, or refuses to pay; REFUSED: an estimate the customer turned down; CANCELLED: a mistake, nobody has to pay it (managers). */
  @IsIn(['PAID', 'UNPAID', 'REFUSED', 'CANCELLED'], { message: 'outcome must be PAID, UNPAID, REFUSED or CANCELLED' })
  outcome!: 'PAID' | 'UNPAID' | 'REFUSED' | 'CANCELLED';

  /** With CANCELLED only: why. Revenu Québec receives it. */
  @Tidy() @ValidateIf((b: CloseBillDto) => b.outcome === 'CANCELLED') @IsString() @IsNotEmpty({ message: 'reason is required' }) @MaxLength(80)
  reason?: string;

  /** With PAID only, like the two fields below. */
  @ValidateIf((b: CloseBillDto) => b.outcome === 'PAID') @IsIn(PAYMENT_CODES, { message: `paymentMode must be one of ${PAYMENT_CODES.join(', ')}` })
  paymentMode?: PaymentCode;

  @IsOptional() @IsInt({ message: 'tipCents must be an integer (cents)' }) @Min(0)
  tipCents?: number | null;

  /** Default: the support of the bill; on paper when it was only recorded. */
  @IsOptional() @IsIn(PRINT_FORMATS, { message: `printFormat must be one of ${PRINT_FORMATS.join(', ')}` })
  printFormat?: (typeof PRINT_FORMATS)[number];
}

/** POST /api/transactions/:id/revise: the whole bill as it is now. A field left out keeps its value. */
export class ReviseBillDto extends PriceChangesDto {
  /** Left out: an order that was only recorded, as it is, this time for the customer. */
  @IsOptional() @IsArray() @ArrayMinSize(1, { message: 'items is required' }) @ArrayMaxSize(500)
  @ValidateNested({ each: true }) @Type(() => EnteredItemDto)
  items?: EnteredItemDto[];

  @IsOptional() @IsIn(SERVICE_TYPES, { message: `serviceType must be one of ${SERVICE_TYPES.join(', ')}` })
  serviceType?: (typeof SERVICE_TYPES)[number];

  /** "" and 0: none any more. */
  @IsOptional() @IsString() @MaxLength(10)
  tableNumber?: string;

  @IsOptional() @IsInt() @Min(0) @Max(1000)
  numberOfCovers?: number;

  @IsOptional() @IsIn(PRINT_FORMATS, { message: `printFormat must be one of ${PRINT_FORMATS.join(', ')}` })
  printFormat?: (typeof PRINT_FORMATS)[number];
}

/** POST /api/transactions/without-payment: a sale entered, but not paid and not billed before. */
export class WithoutPaymentDto extends PriceChangesDto {
  /** UNPAID: the customer left without paying. ABANDONED: the entry was given up; what was entered is sent. */
  @IsIn(['UNPAID', 'ABANDONED'], { message: 'outcome must be UNPAID or ABANDONED' })
  outcome!: 'UNPAID' | 'ABANDONED';

  @IsUUID('4', { message: 'deviceId must be a device id' })
  deviceId!: string;

  @IsArray() @ArrayMinSize(1, { message: 'items is required' }) @ArrayMaxSize(500)
  @ValidateNested({ each: true }) @Type(() => EnteredItemDto)
  items!: EnteredItemDto[];

  @IsOptional() @IsIn(SERVICE_TYPES, { message: `serviceType must be one of ${SERVICE_TYPES.join(', ')}` })
  serviceType?: (typeof SERVICE_TYPES)[number];

  @IsOptional() @IsString() @MaxLength(10)
  tableNumber?: string;

  @IsOptional() @IsInt() @Min(0) @Max(1000)
  numberOfCovers?: number;

  @IsOptional() @IsBoolean()
  training?: boolean;
}

@Injectable()
export class BillsService {
  constructor(private readonly prisma: PrismaService, private readonly txs: TransactionsService, private readonly audit: AuditLogService, private readonly splits: SplitService) {}

  /** The additions and estimates still to close, the oldest first (the dashboard shows 20; the list has them all). `table`: its own. */
  async open(operatorId: string, table?: string) {
    const where = { operatorId, awaitsClosing: true, tableNumber: table };
    const [count, bills] = await Promise.all([
      this.prisma.transaction.count({ where }),
      this.prisma.transaction.findMany({
        where, orderBy: [{ createdAt: 'asc' }, { deviceSeq: 'asc' }], take: 20,
        select: { id: true, noTrans: true, documentKind: true, createdAt: true, tableNumber: true, numberOfCovers: true, totalCents: true, printedAt: true, sentAt: true, device: { select: { name: true, serialNumber: true } } },
      }),
    ]);
    return { count, bills: bills.map(({ device, printedAt, sentAt, ...b }) => ({ ...b, given: !!(printedAt ?? sentAt), device: device.name ?? device.serialNumber })) };
  }

  /** For the page of one transaction: can it be closed or revised, what closed it, what replaced it, which bill it closes, and the other bills of its table. */
  async settlement(operatorId: string, id: string) {
    const tx = await this.prisma.transaction.findFirst({ where: { id, operatorId }, include: { related: true } });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (!isVersion(tx)) {
      const bill = tx.transactionType === 'RFER' && tx.printMode !== 'RPR' && tx.printMode !== 'DUP' && tx.related && isVersion(tx.related) ? tx.related : null;
      return { canClose: false, closedBy: null, replacedBy: null, revises: null, closes: bill && linkTo(bill), split: bill && (await this.splits.billsOf(bill)), groupedInto: null, groups: [], refused: null };
    }
    const { versions, latest, closedBy, groupedInto } = await readBill(this.prisma, tx);
    const place = (v: string | undefined) => versions.findIndex((x) => x.id === v);
    const last = versions.at(-1)!;
    return {
      /** It waits for a closing receipt (a quote: only if it is accepted), and can still be revised. */
      canClose: latest?.id === tx.id && !closedBy && !groupedInto,
      closedBy,
      replacedBy: place(latest?.id) > place(tx.id) ? latest : null,
      revises: tx.replaces ? versions[0] : null,
      closes: null,
      split: await this.splits.billsOf(tx),
      /** The addition that took this one in, and bills it; the ones that this one took in. */
      groupedInto,
      groups: (await groupedIn(this.prisma, tx)).map(linkTo),
      /** MEV-WEB refused the last thing done to this bill, which is still to settle: paid as it is, it would be without it. */
      refused: last.mevStatus === MevStatus.REJECTED ? await this.prisma.transaction.findFirst({ where: { id: last.id, settledAt: null } }).then((t) => t && linkTo(t)) : null,
    };
  }

  /** What a closing receipt or a revision starts from. assertOpen() then checks, under the lock, that it is the version in force. */
  private async loadBill(user: AuthUser, id: string) {
    const bill = await this.txs.loadReferenceable(user.operatorId, id);
    if (!isVersion(bill)) throw new BadRequestException('Only an addition, an estimate or a quote is closed or revised');
    return bill;
  }

  /** The closing receipt: same items, same taxes, a reference to the bill. One only, even against another screen. */
  async close(user: AuthUser, id: string, b: CloseBillDto, request?: SameRequest): Promise<IssueResult> {
    const bill = await this.loadBill(user, id);
    if (b.outcome === 'REFUSED' && bill.documentKind !== 'ESTIMATE') throw new BadRequestException('Only an estimate is closed as refused: a refused quote needs nothing, and an unpaid addition is UNPAID');
    if ((b.outcome === 'UNPAID' || b.outcome === 'CANCELLED') && bill.documentKind === 'QUOTE') throw new BadRequestException('A quote that is not accepted needs nothing');
    // Cancelling what a customer has paid in cash is a known fraud: a manager answers for it, by name.
    if (b.outcome === 'CANCELLED' && !MANAGERS.some((r) => r === user.role)) throw new ForbiddenException('Only a manager cancels a bill');
    const paid = b.outcome === 'PAID';
    const free = bill.totalCents === 0; // « Aucun paiement », whatever the form says
    if (paid && b.paymentMode === 'AUC' && !free) throw new SaleRuleError('payment.mode', 'no payment was received: close it as UNPAID');
    const formImpr = b.printFormat ?? supportAfter(bill);
    const lines = this.txs.linesOf(bill);
    // What the customer has in hand, not what was meant for them: the printer may have failed. A tip is more than the payment mode.
    if (paid) assertGiven(formImpr, bill.documentKind === 'ADDITION' && !!(bill.printedAt ?? bill.sentAt) && !b.tipCents);
    return this.txs.issue({
      request,
      operatorId: user.operatorId,
      deviceId: bill.deviceId,
      userId: user.sub,
      relatedTransactionId: bill.id,
      externalRef: bill.externalRef,
      draft: paidInCash({
        documentKind: 'RECEIPT',
        typTrans: 'RFER',
        modImpr: paid ? 'FAC' : b.outcome === 'UNPAID' ? 'PSP' : 'ANN',
        formImpr: paid ? formImpr : 'NON',
        modTrans: bill.transactionMode,
        typServ: bill.serviceType ?? undefined,
        noTabl: bill.tableNumber ?? undefined,
        nbClint: bill.numberOfCovers ?? undefined,
        ecommerce: bill.ecommerce,
        modPai: paid && !free ? (b.paymentMode as PaymentCode) : 'AUC',
        lines: paid || b.outcome === 'UNPAID' ? lines : [...lines, cancellationLine(b.reason ?? 'refusée par le client', lines)],
        taxOverride: { tpsCents: bill.tpsCents, tvqCents: bill.tvqCents },
        tipCents: paid ? b.tipCents ?? null : null,
      }),
      inTx: (tx, row) => assertOpen(tx, bill, row.id),
    });
  }

  /** A new version of the bill: it replaces the one before it, and is the only one left to close. */
  async revise(user: AuthUser, id: string, b: ReviseBillDto, request?: SameRequest): Promise<IssueResult> {
    const bill = await this.loadBill(user, id);
    if (!b.items && bill.printFormat !== 'NON') throw new BadRequestException('items is required: this bill was issued for the customer, and a further copy is a reproduction');
    const result = await this.txs.issue({
      request,
      operatorId: user.operatorId,
      deviceId: bill.deviceId,
      userId: user.sub,
      ...(await revisionOf(this.prisma, bill)),
      externalRef: bill.externalRef,
      draft: {
        documentKind: bill.documentKind as SaleDraft['documentKind'],
        typTrans: bill.transactionType,
        modImpr: 'FAC',
        formImpr: b.printFormat ?? bill.printFormat,
        modTrans: bill.transactionMode,
        typServ: b.serviceType ?? bill.serviceType ?? undefined,
        noTabl: (b.tableNumber ?? bill.tableNumber) || undefined,
        nbClint: (b.numberOfCovers ?? bill.numberOfCovers) || undefined,
        ecommerce: bill.ecommerce,
        modPai: 'AUC',
        lines: b.items ? enteredLines({ ...b, items: b.items }, await this.txs.activityOf(user.operatorId, bill.deviceId)) : this.txs.linesOf(bill),
        replaces: bill.replaces + 1,
      },
      inTx: (tx, row) => assertOpen(tx, bill, row.id),
    });
    // A bill that goes down once it is recorded: the owner can find out who did it.
    if (result.transaction.totalCents < bill.totalCents) {
      await this.audit.log({
        operatorId: user.operatorId,
        eventType: AuditEventType.TRANSACTION_MODIFIED,
        severity: LogSeverity.WARNING,
        userId: user.sub,
        deviceId: bill.deviceId,
        entityId: result.transaction.id,
        entityType: 'Transaction',
        description: `transaction ${result.transaction.noTrans} replaces transaction ${bill.noTrans} for a lower amount (${bill.totalCents} → ${result.transaction.totalCents} cents)`,
        metadata: { action: 'billReduced' satisfies AuditAction },
      });
    }
    return result;
  }

  async withoutPayment(user: AuthUser, b: WithoutPaymentDto, request?: SameRequest): Promise<IssueResult> {
    return this.txs.issue({
      request,
      operatorId: user.operatorId,
      deviceId: b.deviceId,
      userId: user.sub,
      draft: {
        documentKind: 'RECEIPT',
        typTrans: 'RFER',
        modImpr: b.outcome === 'UNPAID' ? 'PSP' : 'ANN',
        formImpr: 'NON',
        modTrans: b.training === true ? 'FOR' : 'OPE',
        typServ: b.serviceType ?? 'CMP',
        noTabl: b.tableNumber,
        nbClint: b.numberOfCovers,
        ecommerce: false,
        modPai: 'AUC',
        lines: enteredLines(b, await this.txs.activityOf(user.operatorId, b.deviceId)),
      },
    });
  }
}

/** Registered before TransactionsController: `open` is not an id. */
@Controller('transactions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF)
export class BillsController {
  constructor(private readonly bills: BillsService, private readonly receipts: ReceiptService, private readonly txs: TransactionsService) {}

  @Get('open')
  open(@CurrentUser() u: AuthUser, @Query('table') table?: unknown) {
    return this.bills.open(u.operatorId, typeof table === 'string' && table ? table : undefined);
  }

  @Get(':id/settlement')
  settlement(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.bills.settlement(u.operatorId, id);
  }

  @Post(':id/close')
  async close(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: CloseBillDto, @RequestKey() request?: SameRequest) {
    return this.answer(u, await this.txs.once(u.operatorId, request, () => this.bills.close(u, id, b, request)));
  }

  @Post(':id/revise')
  async revise(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: ReviseBillDto, @RequestKey() request?: SameRequest) {
    return this.answer(u, await this.txs.once(u.operatorId, request, () => this.bills.revise(u, id, b, request)));
  }

  @Post('without-payment')
  async withoutPayment(@CurrentUser() u: AuthUser, @Body() b: WithoutPaymentDto, @RequestKey() request?: SameRequest) {
    return this.answer(u, await this.txs.once(u.operatorId, request, () => this.bills.withoutPayment(u, b, request)));
  }

  /** The same answer as POST /api/transactions. */
  private async answer(u: AuthUser, r: Issued) {
    return { ...r.transaction, warnings: r.warnings, receipt: await this.receipts.build(r.transaction.id, u.operatorId) };
  }
}
