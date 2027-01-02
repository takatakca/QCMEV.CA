/** The name and the address typed on the site: spaces tidied, « h2x1y4 » → « H2X 1Y4 », an emptied field → null. */
import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

const tidy = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);
export const Tidy = () => Transform(({ value }) => tidy(value));
export const TidyOrNull = () => Transform(({ value }) => (tidy(value) === '' ? null : tidy(value)));
/** A text of several lines, each one tidied; the empty ones go. */
export const TidyLines = () => Transform(({ value }) => (typeof value === 'string' ? value.split(/\r?\n/).map(tidy).filter(Boolean).join('\n') || null : value));

/** Canadian: a letter, a digit, a letter, a space, a digit, a letter, a digit. */
export const PostalCode = () => applyDecorators(
  Matches(/^[A-Z]\d[A-Z] \d[A-Z]\d$/, { message: 'postalCode must be a Canadian postal code' }),
  Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s/g, '').toUpperCase().replace(/^(...)(...)$/, '$1 $2') || null : value)),
);

/** `establishment` of PUT /api/devices/:id. */
export class EstablishmentDto {
  /** BUSINESS: the address of the business. OWN: another one. TRUCK: a food truck has none on its invoices. */
  @IsIn(['BUSINESS', 'OWN', 'TRUCK'], { message: 'place must be BUSINESS, OWN or TRUCK' })
  place!: 'BUSINESS' | 'OWN' | 'TRUCK';

  /** Trade name, when it is not that of the business. */
  @TidyOrNull() @IsOptional() @IsString() @MaxLength(200)
  name?: string | null;

  /** Alcohol is sold there under a bar permit. Left out: as it was. Never in a truck. */
  @IsOptional() @IsBoolean()
  barPermit?: boolean;

  /** With OWN only, and then the three together. */
  @Tidy() @ValidateIf((e: EstablishmentDto) => e.place === 'OWN') @IsString() @IsNotEmpty() @MaxLength(300)
  address?: string;

  @Tidy() @ValidateIf((e: EstablishmentDto) => e.place === 'OWN') @IsString() @IsNotEmpty() @MaxLength(100)
  city?: string;

  @ValidateIf((e: EstablishmentDto) => e.place === 'OWN') @PostalCode()
  postalCode?: string;
}
