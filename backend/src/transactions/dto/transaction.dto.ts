/**
 * Request bodies of the staff transaction routes (class-validator; unknown fields are stripped by the global
 * ValidationPipe). A malformed body answers 400 with the list of problems; the sale rules (e-commerce payment, $0
 * receipt, credit amounts…) are checked afterwards by trans-builder and answer 422.
 * Amounts are integer cents, quantities decimal strings (max 3 decimals), codes are Revenu Québec's (PROVEN names).
 */
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Tidy, TidyLines, TidyOrNull } from '../../receipts/establishment.dto';
import { PAYMENT_CODES } from '../trans-builder';

export const TAX_CODES = ['FP', 'F', 'P', 'NON'] as const;
export const ACTIVITIES = ['RES', 'BAR', 'NON'] as const;
export const DOCUMENT_KINDS = ['RECEIPT', 'ADDITION', 'ESTIMATE', 'QUOTE'] as const;
export const SERVICE_TYPES = ['CMP', 'LVR', 'LVT', 'TBL'] as const;
export const PRINT_FORMATS = ['PAP', 'ELE', 'PEL', 'NON'] as const;
const QUANTITY = /^(?=.*[1-9])\d{1,6}(\.\d{1,3})?$/; // not zero
const PERCENT = /^(?=.*[1-9])(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/; // more than 0, 100 at most
const toText = ({ value }: { value: unknown }) => (value === undefined || value === null ? value : String(value));

/** « Rabais »: a percentage, or an amount before taxes (descriptions.ts). */
export class DiscountDto {
  @IsOptional() @Transform(toText) @Matches(PERCENT, { message: 'percent must be more than 0 and at most 100 (2 decimals)' })
  percent?: string;

  @IsOptional() @IsInt({ message: 'cents must be an integer' }) @Min(1)
  cents?: number;
}

/** What changes the price of a whole sale. */
export class PriceChangesDto {
  @IsOptional() @ValidateNested() @Type(() => DiscountDto)
  discount?: DiscountDto;

  /** « Frais de service »: a percentage of the subtotal, after the discounts. */
  @IsOptional() @Transform(toText) @Matches(PERCENT, { message: 'servicePercent must be more than 0 and at most 100 (2 decimals)' })
  servicePercent?: string;
}

export class TransactionItemDto {
  @IsString() @IsNotEmpty() @MaxLength(100)
  description!: string;

  /** Decimal string ("1", "0.5"); a number is accepted and converted. Default "1". */
  @IsOptional() @Transform(toText) @Matches(QUANTITY, { message: 'quantity must be a positive decimal (max 3 decimals)' })
  quantity?: string;

  @IsInt({ message: 'unitPriceCents must be an integer (cents)' }) @Min(0)
  unitPriceCents!: number;

  @IsOptional() @IsIn(TAX_CODES, { message: `tax must be one of ${TAX_CODES.join(', ')}` })
  tax?: (typeof TAX_CODES)[number];

  /** An alcoholic drink: its price includes the specific tax, and the invoice says so. */
  @IsOptional() @IsBoolean()
  alcohol?: boolean;

  /** NON: neither a meal nor a drink, not covered by the measures. Anything else: the sub-sector is that of the register. */
  @IsOptional() @IsIn(ACTIVITIES, { message: `activity must be one of ${ACTIVITIES.join(', ')}` })
  activity?: (typeof ACTIVITIES)[number];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** « Contrat »: the agreement that set the price, for catering or a group event (item-details.ts). */
export class ContractDto {
  /** The number of the agreement, or the customer's name when it is verbal. « Contrat avec … : … » fits in a description. */
  @Tidy() @IsString() @IsNotEmpty() @MaxLength(39)
  reference!: string;

  @IsOptional() @IsBoolean()
  verbal?: boolean;

  /** « Service de traiteur », « Événement de groupe » */
  @Tidy() @IsString() @IsNotEmpty() @MaxLength(45)
  about!: string;

  @Matches(ISO_DATE, { message: 'suppliedOn must be a date: AAAA-MM-JJ' })
  suppliedOn!: string;

  /** Actual, or agreed on. */
  @IsInt() @Min(1) @Max(100_000)
  people!: number;

  /** When the last instalment is due, unless it was the day of the agreement. */
  @IsOptional() @Matches(ISO_DATE, { message: 'payableOn must be a date: AAAA-MM-JJ' })
  payableOn?: string | null;
}

/** An item of a sale being entered. Its name on the invoice is that of the contract, when there is one. */
export class EnteredItemDto extends TransactionItemDto {
  /** On this item only. */
  @IsOptional() @ValidateNested() @Type(() => DiscountDto)
  discount?: DiscountDto;

  /** Included in a package that is paid elsewhere (« FORFAIT »). */
  @IsOptional() @IsBoolean()
  inPackage?: boolean;

  /** Printed under it, one per line: « Sans oignon ». */
  @TidyLines() @IsOptional() @IsString() @MaxLength(500)
  details?: string | null;

  /** How many drinks each one gives the right to. Then `details` describes them. */
  @IsOptional() @IsInt() @Min(0) @Max(50)
  drinks?: number | null;

  @IsOptional() @ValidateNested() @Type(() => ContractDto)
  contract?: ContractDto | null;
}

/** POST /api/transactions */
export class CreateTransactionDto extends PriceChangesDto {
  @IsUUID('4', { message: 'deviceId must be a device id' })
  deviceId!: string;

  @IsArray() @ArrayMinSize(1, { message: 'items is required' }) @ArrayMaxSize(500)
  @ValidateNested({ each: true }) @Type(() => EnteredItemDto)
  items!: EnteredItemDto[];

  @IsIn(PAYMENT_CODES, { message: `paymentMode must be one of ${PAYMENT_CODES.join(', ')}` })
  paymentMode!: string;

  @IsOptional() @IsIn(DOCUMENT_KINDS, { message: `documentKind must be one of ${DOCUMENT_KINDS.join(', ')}` })
  documentKind?: (typeof DOCUMENT_KINDS)[number];

  @IsOptional() @IsIn(SERVICE_TYPES, { message: `serviceType must be one of ${SERVICE_TYPES.join(', ')}` })
  serviceType?: (typeof SERVICE_TYPES)[number];

  @IsOptional() @IsIn(PRINT_FORMATS, { message: `printFormat must be one of ${PRINT_FORMATS.join(', ')}` })
  printFormat?: (typeof PRINT_FORMATS)[number];

  /** pourb: only when the restaurant keeps the tip. */
  @IsOptional() @IsInt({ message: 'tipCents must be an integer (cents)' }) @Min(0)
  tipCents?: number | null;

  @IsOptional() @IsString() @MaxLength(10)
  tableNumber?: string;

  @IsOptional() @IsInt() @Min(0) @Max(1000)
  numberOfCovers?: number;

  @IsOptional() @IsBoolean()
  ecommerce?: boolean;

  /** modTrans FOR (training mode). */
  @IsOptional() @IsBoolean()
  training?: boolean;

  /** Free text printed on the receipt (e.g. an order number). */
  @IsOptional() @IsString() @MaxLength(60)
  externalRef?: string;

  /**
   * « Facture corrigée »: a new receipt that references an earlier receipt of this operator which has been credited
   * (fully or partly). The reference (refs: noTrans, datTrans, avantTax) is fixed at signing time.
   */
  @IsOptional() @IsUUID('4')
  relatedTransactionId?: string;
}

export class RefundedItemDto {
  @IsUUID('4')
  id!: string;

  /** A part of the quantity sold ("1", "0.5"). By default, all that is left of it. */
  @IsOptional() @Transform(toText) @Matches(QUANTITY, { message: 'quantity must be a positive decimal (max 3 decimals)' })
  quantity?: string;
}

/** POST /api/transactions/:id/credit-note: the whole sale, or `items` (or `itemIds`: all that is left of each one). */
export class CreditNoteDto {
  @IsOptional() @IsBoolean()
  full?: boolean;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ArrayUnique((i?: RefundedItemDto) => i?.id)
  @ValidateNested({ each: true }) @Type(() => RefundedItemDto)
  items?: RefundedItemDto[];

  @IsOptional() @IsArray() @ArrayMaxSize(500) @ArrayUnique() @IsUUID('4', { each: true })
  itemIds?: string[];

  /** How the customer gets the money back. By default, how they paid. */
  @IsOptional() @IsIn(PAYMENT_CODES, { message: `paymentMode must be one of ${PAYMENT_CODES.join(', ')}` })
  paymentMode?: string;

  /** By default, that of the sale. */
  @IsOptional() @IsIn(PRINT_FORMATS, { message: `printFormat must be one of ${PRINT_FORMATS.join(', ')}` })
  printFormat?: (typeof PRINT_FORMATS)[number];

  /** « Crédité à ». Without it, the paper has a line to write it by hand: an electronic credit note needs it. */
  @TidyOrNull() @IsOptional() @IsString() @MaxLength(100)
  customerName?: string | null;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

/** POST /api/transactions/:id/cancel and the post-invoice removal. */
export class ReasonDto {
  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

/** POST /api/transactions/:id/reprint */
export class ReprintDto {
  @IsOptional() @IsIn(['RPR', 'DUP'], { message: 'mode must be RPR or DUP' })
  mode?: 'RPR' | 'DUP';

  /** The support of the copy itself: a paper copy of an electronic invoice is PAP. By default, that of the original. */
  @IsOptional() @IsIn(PRINT_FORMATS, { message: `printFormat must be one of ${PRINT_FORMATS.join(', ')}` })
  printFormat?: (typeof PRINT_FORMATS)[number];
}

/** POST /api/transactions/:id/printed */
export class PrintedDto {
  /** Nothing came out of the printer: print the same document again (written in the activity log). */
  @IsOptional() @IsBoolean()
  again?: boolean;
}

/** POST /api/transactions/:id/sent */
export class SentDto {
  /** The e-mail address or the phone number it went to. Kept masked. */
  @IsString() @MaxLength(200) @Matches(/^\s*([^\s@]+@[^\s@]+\.[^\s@]+|(\D{0,2}\d){10,15})\s*$/, { message: 'to must be an e-mail address or a phone number' })
  to!: string;

  /** It never left, or went to a wrong address: the same document is sent again (written in the activity log). */
  @IsOptional() @IsBoolean()
  again?: boolean;
}

/** POST /api/transactions/:id/items (post-invoice addition: a new referenced receipt). */
export class AddItemAfterInvoiceDto extends TransactionItemDto {
  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

/** POST /api/transactions/:id/items/:itemId/price (credit note for the old line + new receipt). */
export class ModifyPriceDto {
  @IsInt({ message: 'newUnitPriceCents must be an integer (cents)' }) @Min(0)
  newUnitPriceCents!: number;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}
