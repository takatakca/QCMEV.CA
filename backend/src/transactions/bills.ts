/**
 * From the bill to its closing receipt, and the sales that come to nothing. What Revenu Québec publishes (PROVEN: « Types de
 * transactions », « Modes d'impression », « Modes de paiement », « Utilisation de références »):
 *  - an addition or an estimate is always followed by a closing receipt that references it; a quote, when it is accepted;
 *  - the customer leaves without paying or refuses to pay: a closing receipt in mode PSP, payment « Aucun paiement ».
 *    Everything is sent, nothing is printed for the customer; a copy kept by the merchant says « PAIEMENT NON REÇU »;
 *  - an estimate is refused: a closing receipt in mode ANN;
 *  - an entry is abandoned midway: what was already entered is sent, in mode ANN.
 * What it does not publish, and waits for SW-73 (SPEC_GAPS #36): the type of an abandoned entry (a closing receipt here, so
 * that nothing is left to close), and the print support of PSP and ANN (NON here).
 */
import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard, STAFF } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';
import { ReceiptService } from '../receipts/receipt.service';
import { CLOSING } from './bill-state';
import { PRINT_FORMATS, SERVICE_TYPES, TransactionItemDto } from './dto/transaction.dto';
import { PAYMENT_CODES, PaymentCode, SaleRuleError } from './trans-builder';
import { RequestKey, SameRequest } from './same-request';
import { toLine } from './transactions.controller';
import { Issued, IssueResult, TransactionsService } from './transactions.service';

/** POST /api/transactions/:id/close */
export class CloseBillDto {
  /** PAID; UNPAID: left without paying, or refuses to pay; REFUSED: an estimate the customer turned down. */
  @IsIn(['PAID', 'UNPAID', 'REFUSED'], { message: 'outcome must be PAID, UNPAID or REFUSED' })
  outcome!: 'PAID' | 'UNPAID' | 'REFUSED';

  /** With PAID only, like the two fields below. */
  @ValidateIf((b: CloseBillDto) => b.outcome === 'PAID') @IsIn(PAYMENT_CODES, { message: `paymentMode must be one of ${PAYMENT_CODES.join(', ')}` })
  paymentMode?: PaymentCode;

  @IsOptional() @IsInt({ message: 'tipCents must be an integer (cents)' }) @Min(0)
  tipCents?: number | null;

  /** Default: the support of the bill. */
  @IsOptional() @IsIn(PRINT_FORMATS, { message: `printFormat must be one of ${PRINT_FORMATS.join(', ')}` })
  printFormat?: (typeof PRINT_FORMATS)[number];
}

/** POST /api/transactions/without-payment: a sale entered, but not paid and not billed before. */
export class WithoutPaymentDto {
  /** UNPAID: the customer left without paying. ABANDONED: the entry was given up; what was entered is sent. */
  @IsIn(['UNPAID', 'ABANDONED'], { message: 'outcome must be UNPAID or ABANDONED' })
  outcome!: 'UNPAID' | 'ABANDONED';

  @IsUUID('4', { message: 'deviceId must be a device id' })
  deviceId!: string;

  @IsArray() @ArrayMinSize(1, { message: 'items is required' }) @ArrayMaxSize(500)
  @ValidateNested({ each: true }) @Type(() => TransactionItemDto)
  items!: TransactionItemDto[];

  @IsOptional() @IsIn(SERVICE_TYPES, { message: `serviceType must be one of ${SERVICE_TYPES.join(', ')}` })
  serviceType?: (typeof SERVICE_TYPES)[number];

  @IsOptional() @IsString() @MaxLength(10)
  tableNumber?: string;

  @IsOptional() @IsInt() @Min(0) @Max(1000)
  numberOfCovers?: number;

  @IsOptional() @IsBoolean()
  training?: boolean;
}

const LINK = { id: true, noTrans: true, datTrans: true, documentKind: true, printMode: true, mevStatus: true } as const;

@Injectable()
export class BillsService {
  constructor(private readonly prisma: PrismaService, private readonly txs: TransactionsService) {}

  /** The additions and estimates still to close, the oldest first (the dashboard shows 20; the list has them all). */
  async open(operatorId: string) {
    const where = { operatorId, awaitsClosing: true };
    const [count, bills] = await Promise.all([
      this.prisma.transaction.count({ where }),
      this.prisma.transaction.findMany({
        where, orderBy: { createdAt: 'asc' }, take: 20,
        select: { id: true, noTrans: true, documentKind: true, createdAt: true, tableNumber: true, numberOfCovers: true, totalCents: true, device: { select: { name: true, serialNumber: true } } },
      }),
    ]);
    return { count, bills: bills.map(({ device, ...b }) => ({ ...b, device: device.name ?? device.serialNumber })) };
  }

  /** For the page of one transaction: can it be closed, which receipt closed it, which bill it closes. */
  async settlement(operatorId: string, id: string) {
    const tx = await this.prisma.transaction.findFirst({ where: { id, operatorId }, select: { transactionType: true, printMode: true, documentKind: true, mevStatus: true, related: { select: { ...LINK, transactionType: true } } } });
    if (!tx) throw new NotFoundException('Transaction not found');
    const closedBy = tx.transactionType === 'RFER' ? null : await this.prisma.transaction.findFirst({ where: { relatedTransactionId: id, operatorId, ...CLOSING }, orderBy: { createdAt: 'asc' }, select: LINK });
    const isBill = tx.transactionType !== 'RFER' && tx.printMode === 'FAC' && tx.mevStatus !== 'REJECTED';
    return {
      /** A closing receipt can be issued: required for an addition or an estimate, only if accepted for a quote. */
      canClose: isBill && !closedBy,
      closedBy,
      closes: tx.transactionType === 'RFER' && tx.printMode !== 'RPR' && tx.printMode !== 'DUP' && tx.related && tx.related.transactionType !== 'RFER' ? { ...tx.related, transactionType: undefined } : null,
    };
  }

  /** The closing receipt: same items, same taxes, a reference to the bill. One only, even against another screen. */
  async close(user: AuthUser, id: string, b: CloseBillDto, request?: SameRequest): Promise<IssueResult> {
    const bill = await this.txs.loadReferenceable(user.operatorId, id);
    if (bill.transactionType === 'RFER' || bill.printMode !== 'FAC') throw new BadRequestException('Only an addition, an estimate or a quote is closed');
    if (b.outcome === 'REFUSED' && bill.documentKind !== 'ESTIMATE') throw new BadRequestException('Only an estimate is closed as refused: a refused quote needs nothing, and an unpaid addition is UNPAID');
    if (b.outcome === 'UNPAID' && bill.documentKind === 'QUOTE') throw new BadRequestException('A quote that is not accepted needs nothing');
    const paid = b.outcome === 'PAID';
    const free = bill.totalCents === 0; // « Aucun paiement », whatever the form says
    if (paid && b.paymentMode === 'AUC' && !free) throw new SaleRuleError('payment.mode', 'no payment was received: close it as UNPAID');
    return this.txs.issue({
      request,
      operatorId: user.operatorId,
      deviceId: bill.deviceId,
      userId: user.sub,
      relatedTransactionId: bill.id,
      externalRef: bill.externalRef,
      draft: {
        documentKind: 'RECEIPT',
        typTrans: 'RFER',
        modImpr: paid ? 'FAC' : b.outcome === 'UNPAID' ? 'PSP' : 'ANN',
        formImpr: paid ? b.printFormat ?? bill.printFormat : 'NON',
        modTrans: bill.transactionMode,
        typServ: bill.serviceType ?? undefined,
        noTabl: bill.tableNumber ?? undefined,
        nbClint: bill.numberOfCovers ?? undefined,
        ecommerce: bill.ecommerce,
        modPai: paid && !free ? (b.paymentMode as PaymentCode) : 'AUC',
        lines: this.txs.linesOf(bill),
        taxOverride: { tpsCents: bill.tpsCents, tvqCents: bill.tvqCents },
        tipCents: paid ? b.tipCents ?? null : null,
      },
      // Two receipts for one bill never overlap: both are signed by its device, whose row issue() keeps locked until the end.
      inTx: async (tx, row) => {
        const other = await tx.transaction.findFirst({ where: { relatedTransactionId: bill.id, id: { not: row.id }, ...CLOSING }, select: { id: true, noTrans: true } });
        if (other) throw new ConflictException({ statusCode: 409, error: 'bill_closed', message: `Already closed by transaction ${other.noTrans}`, closedBy: other.id });
        await tx.transaction.update({ where: { id: bill.id }, data: { awaitsClosing: false } });
      },
    });
  }

  withoutPayment(user: AuthUser, b: WithoutPaymentDto, request?: SameRequest): Promise<IssueResult> {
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
        lines: b.items.map(toLine),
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
  open(@CurrentUser() u: AuthUser) {
    return this.bills.open(u.operatorId);
  }

  @Get(':id/settlement')
  settlement(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.bills.settlement(u.operatorId, id);
  }

  @Post(':id/close')
  async close(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: CloseBillDto, @RequestKey() request?: SameRequest) {
    return this.answer(u, await this.txs.once(u.operatorId, request, () => this.bills.close(u, id, b, request)));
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
