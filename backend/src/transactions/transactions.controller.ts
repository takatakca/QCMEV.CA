/**
 * Staff API for sales (JWT). Every :id route is scoped to the caller's operator: another operator's transaction,
 * item or receipt answers 404. Bodies are validated by the DTOs in ./dto (400), then by the sale rules (422).
 * Amounts are integer cents; quantities are decimal strings. A sale, a credit note or a copy sent with an
 * `Idempotency-Key` is issued once, however many times it is sent (same-request.ts).
 */
import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard, STAFF } from '../auth/auth';
import { lineTotal, TaxCode } from '../common/money';
import { PrismaService } from '../prisma/prisma.service';
import { ReceiptService } from '../receipts/receipt.service';
import { RequestKey, SameRequest } from './same-request';
import { assertAlcohol, assertDescription, assertDetails, saleLines } from './descriptions';
import { AddItemAfterInvoiceDto, CreateTransactionDto, CreditNoteDto, EnteredItemDto, ModifyPriceDto, PriceChangesDto, PrintedDto, ReasonDto, ReprintDto, SentDto, TransactionItemDto } from './dto/transaction.dto';
import { contractName, ItemDetails } from './item-details';
import { TransactionsService } from './transactions.service';
import { assertGiven, paidInCash, PaymentCode, SaleLine, supportAfter } from './trans-builder';

const KINDS = { RECEIPT: 'RFER', ADDITION: 'ADDI', ESTIMATE: 'ESTM', QUOTE: 'SOUM' } as const;

function toLine({ contract, details, drinks, ...i }: TransactionItemDto & ItemDetails, activity: 'RES' | 'BAR', field = ''): SaleLine {
  const quantity = i.quantity ?? '1';
  if (!contract) assertDescription(i.description, `${field}description`);
  assertDetails({ contract, details, drinks }, quantity, field);
  const tax = (i.tax ?? 'FP') as TaxCode;
  assertAlcohol(i.alcohol, tax, field);
  return {
    description: contract ? contractName(contract) : i.description.trim().slice(0, 100),
    quantity,
    unitPriceCents: i.unitPriceCents,
    totalCents: lineTotal(i.unitPriceCents, quantity),
    tax,
    activity: i.activity === 'NON' ? 'NON' : activity,
    details, drinks, contract, alcohol: i.alcohol,
  };
}

/** The content of a sale, as a person entered it on a register of this sub-sector (TransactionsService.activityOf). */
export const enteredLines = (b: PriceChangesDto & { items: EnteredItemDto[] }, activity: 'RES' | 'BAR'): SaleLine[] =>
  saleLines(b.items.map((i, at) => ({ ...toLine(i, activity, `items[${at}].`), discount: i.discount, inPackage: i.inPackage })), b);

@Controller('transactions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF)
export class TransactionsController {
  constructor(
    private readonly txs: TransactionsService,
    private readonly receipts: ReceiptService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query('take') take?: string) {
    return this.txs.list(u.operatorId, Number(take ?? 50) || 50);
  }

  @Get('daily-summary')
  daily(@CurrentUser() u: AuthUser, @Query('date') date?: string) {
    return this.txs.dailySummary(u.operatorId, date);
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() b: CreateTransactionDto, @RequestKey() request?: SameRequest) {
    const kind = b.documentKind ?? 'RECEIPT';
    if (b.relatedTransactionId && kind !== 'RECEIPT') throw new BadRequestException('relatedTransactionId is only allowed on a RECEIPT (facture corrigée)');
    const formImpr = b.printFormat ?? 'PAP';
    if (kind === 'RECEIPT') assertGiven(formImpr);
    const r = await this.txs.once(u.operatorId, request, async () => this.txs.issue({
      request,
      operatorId: u.operatorId,
      deviceId: b.deviceId,
      userId: u.sub,
      externalRef: b.externalRef?.slice(0, 60) ?? null,
      relatedTransactionId: b.relatedTransactionId ? await this.txs.assertCorrectable(u.operatorId, b.relatedTransactionId) : null,
      draft: paidInCash({
        documentKind: kind,
        typTrans: KINDS[kind],
        modImpr: 'FAC',
        formImpr,
        modTrans: b.training === true ? 'FOR' : 'OPE',
        typServ: b.serviceType ?? 'CMP',
        noTabl: b.tableNumber?.slice(0, 10),
        nbClint: b.numberOfCovers,
        ecommerce: b.ecommerce === true,
        // Before the closing receipt nothing is paid yet, whatever the form says (bills.ts closes it).
        modPai: kind === 'RECEIPT' ? (b.paymentMode as PaymentCode) : 'AUC',
        lines: enteredLines(b, await this.txs.activityOf(u.operatorId, b.deviceId)),
        tipCents: kind === 'RECEIPT' ? b.tipCents ?? null : null,
      }),
    }));
    return { ...r.transaction, warnings: r.warnings, receipt: await this.receipts.build(r.transaction.id, u.operatorId) };
  }

  @Get(':id')
  async get(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const tx = await this.txs.loadOwned(u.operatorId, id);
    return { ...tx, paper: await this.txs.paperState(tx), electronic: await this.txs.electronicState(tx), ...(await this.txs.linksOf(tx)) };
  }

  @Get(':id/receipt')
  receipt(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.receipts.build(id, u.operatorId);
  }

  /** The electronic document, to attach to an e-mail or a text message. */
  @Get(':id/receipt.pdf')
  async receiptPdf(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const { pdf, fileName } = await this.receipts.pdf(id, u.operatorId);
    return new StreamableFile(pdf, { type: 'application/pdf', disposition: `inline; filename="${fileName}"` });
  }

  /** The 80 mm text of the receipt, ready for a thermal printer. */
  @Get(':id/receipt/text')
  async receiptText(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const r = await this.receipts.build(id, u.operatorId);
    return { text: r.text80mm.join('\n') };
  }

  /** Full or partial credit note (RFER, negative amounts, referencing the sale). */
  @Post(':id/credit-note')
  @Roles(...MANAGERS)
  async credit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: CreditNoteDto, @RequestKey() request?: SameRequest) {
    const original = await this.txs.loadOwned(u.operatorId, id); // someone else's sale: 404, whatever the key
    const formImpr = b?.printFormat ?? supportAfter(original);
    assertGiven(formImpr);
    const items = b?.items ?? (b?.itemIds?.length ? b.itemIds.map((item) => ({ id: item })) : undefined);
    const full = b?.full !== false && !items;
    const r = await this.txs.once(u.operatorId, request, () => this.txs.creditNote({ operatorId: u.operatorId, originalId: id, userId: u.sub, full, items, byHand: true, reason: b?.reason, modPai: b?.paymentMode as PaymentCode | undefined, formImpr, creditedTo: b?.customerName, request }));
    return { ...r.transaction, warnings: r.warnings, receipt: await this.receipts.build(r.transaction.id, u.operatorId) };
  }

  /** Same as a full credit note (the dashboard's "Annuler" button; the official layer has no separate cancellation). */
  @Post(':id/cancel')
  @HttpCode(200)
  @Roles(...MANAGERS)
  cancel(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: ReasonDto, @RequestKey() request?: SameRequest) {
    return this.credit(u, id, { full: true, reason: b?.reason }, request);
  }

  /** RPR (reproduction for the customer) or DUP (merchant copy). Both are transmitted. */
  @Post(':id/reprint')
  async reprint(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: ReprintDto, @RequestKey() request?: SameRequest) {
    const r = await this.txs.once(u.operatorId, request, () => this.txs.reprint({ operatorId: u.operatorId, originalId: id, userId: u.sub, mode: b?.mode ?? 'RPR', printFormat: b?.printFormat, request }));
    return { ...r.transaction, warnings: r.warnings, receipt: await this.receipts.build(r.transaction.id, u.operatorId) };
  }

  /** Called by the dashboard just before it prints this document on paper: once per document (409 already_printed). */
  @Post(':id/printed')
  @HttpCode(200)
  printed(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: PrintedDto) {
    return this.txs.markPrinted({ operatorId: u.operatorId, id, userId: u.sub, again: b?.again === true });
  }

  /** Called by the dashboard once the electronic document has left for the customer: once per document (409 already_sent). */
  @Post(':id/sent')
  @HttpCode(200)
  sent(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: SentDto) {
    return this.txs.markSent({ operatorId: u.operatorId, id, userId: u.sub, to: b.to, again: b.again === true });
  }

  /** Post-invoice: add an item → new referenced receipt. */
  @Post(':id/items')
  @Roles(...MANAGERS)
  async addItem(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: AddItemAfterInvoiceDto) {
    const r = await this.txs.addItemAfterInvoice(u.operatorId, id, u.sub, toLine(b, await this.txs.activityOf(u.operatorId, (await this.txs.loadOwned(u.operatorId, id)).deviceId)), b.reason);
    return { ...r.transaction, warnings: r.warnings };
  }

  /** Post-invoice: remove an item → credit note for it. The item must belong to this transaction. */
  @Post(':id/items/:itemId/remove')
  @HttpCode(200)
  @Roles(...MANAGERS)
  async removeItem(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('itemId') itemId: string, @Body() b: ReasonDto) {
    const r = await this.txs.removeItemAfterInvoice(u.operatorId, id, itemId, u.sub, b?.reason);
    return { ...r.transaction, warnings: r.warnings };
  }

  /** Post-invoice: change a price → credit note for the old line + new receipt at the new price. */
  @Post(':id/items/:itemId/price')
  @HttpCode(200)
  @Roles(...MANAGERS)
  modifyPrice(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('itemId') itemId: string, @Body() b: ModifyPriceDto) {
    return this.txs.modifyPriceAfterInvoice(u.operatorId, id, itemId, u.sub, b.newUnitPriceCents, b?.reason);
  }

  @Get(':id/modifications')
  modifications(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.prisma.transactionModification.findMany({ where: { transactionId: id, transaction: { operatorId: u.operatorId } }, orderBy: { performedAt: 'asc' } });
  }
}
