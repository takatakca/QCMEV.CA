/**
 * A mistake on a receipt that is already paid. PROVEN (« Types de transactions », « Utilisation de références »): a credit note
 * refers to the sale that it gives back, and a closing receipt that corrects another one refers to it and says « Facture
 * corrigée ». PROVEN (Règlement sur la TVQ, 350.60.4R5, 2°): it also identifies the transaction that reversed the wrong one
 * (transactions.service.ts, sign). Both are issued by one request: the credit note for all that is left of the wrong receipt, then the right one,
 * whose content is checked before anything is credited. Managers only, like every credit note.
 */
import { BadRequestException, Body, ConflictException, Controller, Injectable, Param, Post, UseGuards } from '@nestjs/common';
import { DocumentKind, MevStatus, Prisma, PrintMode } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';
import { TidyOrNull } from '../receipts/establishment.dto';
import { ReceiptService } from '../receipts/receipt.service';
import { EnteredItemDto, PriceChangesDto, PRINT_FORMATS, SERVICE_TYPES } from './dto/transaction.dto';
import { CORRECTING } from './refunds';
import { RequestKey, SameRequest } from './same-request';
import { assertGiven, assertSaleRules, paidInCash, PAYMENT_CODES, PaymentCode, SaleDraft, saleTotals, supportAfter } from './trans-builder';
import { enteredLines } from './transactions.controller';
import { Issued, TransactionsService, TxWithItems } from './transactions.service';

/** POST /api/transactions/:id/correct: the whole receipt as it should have been. A field left out keeps its value. */
export class CorrectDto extends PriceChangesDto {
  @IsArray() @ArrayMinSize(1, { message: 'items is required' }) @ArrayMaxSize(500)
  @ValidateNested({ each: true }) @Type(() => EnteredItemDto)
  items!: EnteredItemDto[];

  /** How the customer paid, in the end. The credit note says how the wrong receipt was paid. */
  @IsIn(PAYMENT_CODES, { message: `paymentMode must be one of ${PAYMENT_CODES.join(', ')}` })
  paymentMode!: PaymentCode;

  @IsOptional() @IsInt({ message: 'tipCents must be an integer (cents)' }) @Min(0)
  tipCents?: number | null;

  @IsOptional() @IsIn(SERVICE_TYPES, { message: `serviceType must be one of ${SERVICE_TYPES.join(', ')}` })
  serviceType?: (typeof SERVICE_TYPES)[number];

  /** "" and 0: none any more. */
  @IsOptional() @IsString() @MaxLength(10)
  tableNumber?: string;

  @IsOptional() @IsInt() @Min(0) @Max(1000)
  numberOfCovers?: number;

  /** Of both documents. */
  @IsOptional() @IsIn(PRINT_FORMATS, { message: `printFormat must be one of ${PRINT_FORMATS.join(', ')}` })
  printFormat?: (typeof PRINT_FORMATS)[number];

  /** « Crédité à », on the credit note (CreditNoteDto). */
  @TidyOrNull() @IsOptional() @IsString() @MaxLength(100)
  customerName?: string | null;
}

/** One correction for each receipt. Once `issuing` exists, the wrong receipt is locked: another screen may be correcting it. */
export async function assertNotCorrected(db: Prisma.TransactionClient, wrongId: string, issuing?: string): Promise<void> {
  if (issuing) await db.$queryRaw`SELECT id FROM "Transaction" WHERE id = ${wrongId} FOR UPDATE`;
  const by = await db.transaction.findFirst({ where: { relatedTransactionId: wrongId, ...CORRECTING, id: { not: issuing } } });
  if (by) throw new ConflictException({ statusCode: 409, error: 'already_corrected', message: `Already corrected by transaction ${by.noTrans}`, id: by.id });
}

/** Why its credit note was issued, in the history of the wrong receipt. */
const REASON = 'Facture corrigée';

@Injectable()
export class CorrectionsService {
  constructor(private readonly prisma: PrismaService, private readonly txs: TransactionsService) {}

  async correct(user: AuthUser, id: string, b: CorrectDto, request?: SameRequest): Promise<Issued> {
    const wrong = await this.txs.loadReferenceable(user.operatorId, id);
    if (wrong.documentKind !== DocumentKind.RECEIPT || wrong.printMode !== PrintMode.FAC) throw new BadRequestException('Only an original receipt can be corrected');
    const formImpr = b.printFormat ?? supportAfter(wrong); // both documents are for the customer
    assertGiven(formImpr);
    const draft: SaleDraft = paidInCash({
      documentKind: 'RECEIPT',
      typTrans: 'RFER',
      modImpr: 'FAC',
      formImpr,
      modTrans: wrong.transactionMode,
      typServ: b.serviceType ?? wrong.serviceType ?? undefined,
      noTabl: (b.tableNumber ?? wrong.tableNumber) || undefined,
      nbClint: (b.numberOfCovers ?? wrong.numberOfCovers) || undefined,
      ecommerce: wrong.ecommerce,
      modPai: b.paymentMode,
      lines: enteredLines(b, await this.txs.activityOf(user.operatorId, wrong.deviceId)),
      tipCents: b.tipCents ?? null,
    });
    assertSaleRules(draft, saleTotals(draft));
    await assertNotCorrected(this.prisma, id);
    await this.giveBack(user, wrong, formImpr, b.customerName);
    return this.txs.issue({
      request,
      operatorId: user.operatorId,
      deviceId: wrong.deviceId,
      userId: user.sub,
      relatedTransactionId: wrong.id,
      externalRef: wrong.externalRef,
      draft,
      inTx: (tx, row) => assertNotCorrected(tx, wrong.id, row.id),
    });
  }

  /** The credit note for what is left of the wrong receipt. Nothing when it is done already: the request is sent again, or the sale was refunded before. */
  private async giveBack(user: AuthUser, wrong: TxWithItems, formImpr: SaleDraft['formImpr'], creditedTo?: string | null): Promise<void> {
    const { left } = await this.txs.linksOf(wrong);
    if (left && left.totalCents <= 0) return;
    const items = (left ?? wrong).items.filter((i) => Number(i.quantity) > 0).map(({ id }) => ({ id }));
    const { transaction } = await this.txs.creditNote({ operatorId: user.operatorId, originalId: wrong.id, userId: user.sub, full: false, items, byHand: true, formImpr, creditedTo, reason: REASON });
    if (transaction.mevStatus === MevStatus.REJECTED) throw new ConflictException({ statusCode: 409, error: 'credit_note_refused', message: `MEV-WEB refused the credit note ${transaction.noTrans}: nothing is corrected`, id: transaction.id });
  }

  /** The credit note issued with this corrected receipt: both are handed to the customer. Null: the sale was refunded before. */
  async creditNoteOf(receipt: { relatedTransactionId: string | null }) {
    const made = await this.prisma.transactionModification.findFirst({ where: { transactionId: receipt.relatedTransactionId ?? '', reason: REASON }, orderBy: { performedAt: 'desc' } });
    return made?.resultTransactionId ? this.prisma.transaction.findUnique({ where: { id: made.resultTransactionId }, select: { id: true, noTrans: true } }) : null;
  }
}

@Controller('transactions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGERS)
export class CorrectionsController {
  constructor(private readonly corrections: CorrectionsService, private readonly txs: TransactionsService, private readonly receipts: ReceiptService) {}

  /** Answers the corrected receipt, and the credit note that goes with it. */
  @Post(':id/correct')
  async correct(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: CorrectDto, @RequestKey() request?: SameRequest) {
    await this.txs.loadOwned(u.operatorId, id); // someone else's sale: 404, whatever the key
    const r = await this.txs.once(u.operatorId, request, () => this.corrections.correct(u, id, b, request));
    return { ...r.transaction, warnings: r.warnings, creditNote: await this.corrections.creditNoteOf(r.transaction), receipt: await this.receipts.build(r.transaction.id, u.operatorId) };
  }
}
