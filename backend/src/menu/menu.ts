/**
 * The menu: what the restaurant sells, so that a sale is entered by choosing items instead of typing them. An invoice keeps its
 * own copy of every line (description, price, tax): changing or removing an item here changes no sale that is already issued, and
 * a line can still be typed or changed by hand on the sale. What the menu said before each change is kept (menu-history.ts).
 *
 *  GET    /api/menu                 everyone who sells
 *  PUT    /api/menu/:id/available   everyone: « sold out » is known in the kitchen first
 *  POST   /api/menu                 managers: one item or a whole list; an item that is already there, by its name, is updated
 *  PUT    /api/menu/:id, DELETE /api/menu/:id, PUT /api/menu/order   managers
 * Every route answers with the whole menu. Who added, changed or removed items is written in the activity log.
 */
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, NotFoundException, Param, Post, Put, UseGuards } from '@nestjs/common';
import { AuditEventType, MenuItem, Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard, STAFF } from '../auth/auth';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { Tidy, TidyLines, TidyOrNull } from '../receipts/establishment.dto';
import { assertAlcohol, assertDescription, assertDetails } from '../transactions/descriptions';
import { TAX_CODES } from '../transactions/dto/transaction.dto';
import { changingMenu } from './menu-history';

/** More than any restaurant sells; a list without end would only slow every sale. */
export const MENU_MAX = 1000;
const PRICE_MAX = 10_000_000; // cents
const CONTENTS_MAX = 500;
const DRINKS_MAX = 50;
const isGiven = (_: unknown, value: unknown) => value !== undefined;

export class MenuItemDto {
  @Tidy() @IsString() @IsNotEmpty({ message: 'name is required' }) @MaxLength(100)
  name!: string;

  @IsInt({ message: 'unitPriceCents must be an integer (cents)' }) @Min(0) @Max(PRICE_MAX)
  unitPriceCents!: number;

  /** Left out: FP, or what the item already has. */
  @IsOptional() @IsIn(TAX_CODES, { message: `tax must be one of ${TAX_CODES.join(', ')}` })
  tax?: (typeof TAX_CODES)[number];

  /** An alcoholic drink: its price includes the specific tax, and the invoice says so. Left out: no, or what the item already says. */
  @IsOptional() @IsBoolean()
  alcohol?: boolean;

  /** Neither a meal nor a drink: its sales are « Fourniture non visée par les mesures ». Left out: no, or what the item already says. */
  @IsOptional() @IsBoolean()
  notCovered?: boolean;

  /** "" or null: none. Left out: none, or what the item already has. */
  @TidyOrNull() @IsOptional() @IsString() @MaxLength(40)
  category?: string | null;

  /** What it includes, when its name does not say it. Like the category: "" or null, none. */
  @TidyLines() @IsOptional() @IsString() @MaxLength(CONTENTS_MAX)
  contents?: string | null;

  /** How many drinks it gives the right to (a door fee, an evening): the invoice says so, and describes them with `contents`. */
  @IsOptional() @IsInt() @Min(0) @Max(DRINKS_MAX)
  drinks?: number;
}

export class AddToMenuDto {
  @IsArray() @ArrayMinSize(1, { message: 'items is required' }) @ArrayMaxSize(MENU_MAX)
  @ValidateNested({ each: true }) @Type(() => MenuItemDto)
  items!: MenuItemDto[];
}

/** PUT /api/menu/:id: a field left out keeps its value. */
export class ChangeMenuItemDto {
  @Tidy() @ValidateIf(isGiven) @IsString() @IsNotEmpty() @MaxLength(100)
  name?: string;

  @ValidateIf(isGiven) @IsInt({ message: 'unitPriceCents must be an integer (cents)' }) @Min(0) @Max(PRICE_MAX)
  unitPriceCents?: number;

  @ValidateIf(isGiven) @IsIn(TAX_CODES, { message: `tax must be one of ${TAX_CODES.join(', ')}` })
  tax?: (typeof TAX_CODES)[number];

  @ValidateIf(isGiven) @IsBoolean()
  alcohol?: boolean;

  @ValidateIf(isGiven) @IsBoolean()
  notCovered?: boolean;

  @TidyOrNull() @IsOptional() @IsString() @MaxLength(40)
  category?: string | null;

  @TidyLines() @IsOptional() @IsString() @MaxLength(CONTENTS_MAX)
  contents?: string | null;

  /** How many drinks it gives the right to (a door fee, an evening): the invoice says so, and describes them with `contents`. */
  @IsOptional() @IsInt() @Min(0) @Max(DRINKS_MAX)
  drinks?: number;
}

export class AvailableDto {
  @IsBoolean()
  available!: boolean;
}

export class MenuOrderDto {
  /** Every item of the menu, in its new order. */
  @IsArray() @ArrayMaxSize(MENU_MAX) @ArrayUnique() @IsUUID('4', { each: true })
  ids!: string[];
}

const keyOf = (name: string) => name.normalize('NFC').toLowerCase();
const shown = (cents: number) => (cents / 100).toFixed(2);
const conflict = (error: string, message: string) => new ConflictException({ statusCode: 409, error, message });
const missing = () => new NotFoundException('Menu item not found');
/** What an item says of itself; a field left out changes nothing. */
const fields = ({ name, unitPriceCents, tax, alcohol, notCovered, category, contents, drinks }: ChangeMenuItemDto) => ({ name, unitPriceCents, tax, alcohol, notCovered, category, contents, drinks });
const differs = (old: MenuItem, b: ChangeMenuItemDto) => (['name', 'unitPriceCents', 'tax', 'alcohol', 'notCovered', 'category', 'contents', 'drinks'] as const).some((k) => b[k] !== undefined && b[k] !== old[k]);
/** What goes on the invoice, once `b` is written over what the item already has. */
function assertOnInvoice(b: ChangeMenuItemDto, old: Partial<MenuItem> | undefined, item = ''): void {
  if (b.name) assertDescription(b.name, `${item}name`);
  const [drinks, contents] = [b.drinks ?? old?.drinks, b.contents === undefined ? old?.contents : b.contents];
  if (drinks) assertDetails({ drinks, details: contents }, '1', item);
  assertAlcohol(b.alcohol ?? old?.alcohol, b.tax ?? old?.tax ?? 'FP', item);
}

@Injectable()
export class MenuService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditLogService) {}

  async read(operatorId: string, db: Prisma.TransactionClient = this.prisma) {
    return {
      items: await db.menuItem.findMany({
        where: { operatorId },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, contents: true, drinks: true, category: true, unitPriceCents: true, tax: true, alcohol: true, notCovered: true, available: true },
      }),
    };
  }

  /** New items go at the end, in the order of the list. */
  async add(user: AuthUser, items: MenuItemDto[]) {
    const wanted = new Map(items.map((i) => [keyOf(i.name), i]));
    if (wanted.size !== items.length) throw new BadRequestException('items: the same name is there twice');
    const done = await changingMenu(this.prisma, user.operatorId, async (tx) => {
      const before = await tx.menuItem.findMany({ where: { operatorId: user.operatorId } });
      items.forEach((i, at) => assertOnInvoice(i, before.find((old) => old.nameKey === keyOf(i.name)), `items[${at}].`));
      const known = new Set(before.map((i) => i.nameKey));
      const added = [...wanted].filter(([key]) => !known.has(key));
      if (before.length + added.length > MENU_MAX) throw conflict('menu_full', `A menu has at most ${MENU_MAX} items`);
      const updated = before.filter((old) => wanted.has(old.nameKey) && differs(old, wanted.get(old.nameKey)!));
      for (const { id, nameKey } of updated) await tx.menuItem.update({ where: { id }, data: fields(wanted.get(nameKey)!) });
      const last = Math.max(0, ...before.map((i) => i.position));
      await tx.menuItem.createMany({ data: added.map(([nameKey, item], n) => ({ ...fields(item), name: item.name, unitPriceCents: item.unitPriceCents, operatorId: user.operatorId, nameKey, position: last + n + 1 })) });
      return { added: added.length, updated: updated.length };
    });
    if (done.added + done.updated) {
      const [only] = items.length === 1 ? items : [];
      await this.trace(user, only ? `${only.name}: ${done.added ? 'added' : 'changed'}, ${shown(only.unitPriceCents)}` : `${done.added} added, ${done.updated} changed`);
    }
    return { ...(await this.read(user.operatorId)), ...done };
  }

  async edit(user: AuthUser, id: string, b: ChangeMenuItemDto) {
    const old = await this.owned(user.operatorId, id);
    assertOnInvoice(b, old);
    if (!differs(old, b)) return this.read(user.operatorId);
    await changingMenu(this.prisma, user.operatorId, (tx) => tx.menuItem.update({ where: { id }, data: { ...fields(b), nameKey: b.name && keyOf(b.name) } })).catch((e) => {
      const code = e instanceof Prisma.PrismaClientKnownRequestError ? e.code : null;
      throw code === 'P2002' ? conflict('item_taken', 'Another item of the menu has this name') : code === 'P2025' ? missing() : e;
    });
    const price = b.unitPriceCents !== undefined && b.unitPriceCents !== old.unitPriceCents ? `, ${shown(old.unitPriceCents)} → ${shown(b.unitPriceCents)}` : '';
    await this.trace(user, `${old.name}${b.name && b.name !== old.name ? ` → ${b.name}` : ''}: changed${price}`);
    return this.read(user.operatorId);
  }

  async setAvailable(operatorId: string, id: string, available: boolean) {
    const { count } = await this.prisma.menuItem.updateMany({ where: { id, operatorId }, data: { available } });
    if (!count) throw missing();
    return this.read(operatorId);
  }

  async remove(user: AuthUser, id: string) {
    const old = await this.owned(user.operatorId, id);
    const { count } = await changingMenu(this.prisma, user.operatorId, (tx) => tx.menuItem.deleteMany({ where: { id } }));
    if (count) await this.trace(user, `${old.name}: removed, ${shown(old.unitPriceCents)}`);
    return this.read(user.operatorId);
  }

  async order(operatorId: string, ids: string[]) {
    return changingMenu(this.prisma, operatorId, async (tx) => {
      const now = await tx.menuItem.findMany({ where: { operatorId }, select: { id: true } });
      const wanted = new Set(ids);
      if (now.length !== ids.length || now.some((i) => !wanted.has(i.id))) throw conflict('menu_changed', 'The menu was changed from another screen: read it again');
      await tx.$executeRaw`UPDATE "MenuItem" m SET "position" = v."n" FROM unnest(${ids}::text[]) WITH ORDINALITY AS v("id", "n") WHERE m."id" = v."id" AND m."operatorId" = ${operatorId}`;
      return this.read(operatorId, tx);
    });
  }

  private async owned(operatorId: string, id: string): Promise<MenuItem> {
    const item = await this.prisma.menuItem.findFirst({ where: { id, operatorId } });
    if (!item) throw missing();
    return item;
  }

  private trace(user: AuthUser, description: string): Promise<void> {
    return this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, userId: user.sub, description, metadata: { action: 'menuChanged' satisfies AuditAction } });
  }
}

@Controller('menu')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF)
export class MenuController {
  constructor(private readonly menu: MenuService) {}

  @Get()
  read(@CurrentUser() u: AuthUser) {
    return this.menu.read(u.operatorId);
  }

  @Post()
  @Roles(...MANAGERS)
  add(@CurrentUser() u: AuthUser, @Body() b: AddToMenuDto) {
    return this.menu.add(u, b.items);
  }

  @Put('order')
  @Roles(...MANAGERS)
  order(@CurrentUser() u: AuthUser, @Body() b: MenuOrderDto) {
    return this.menu.order(u.operatorId, b.ids);
  }

  @Put(':id')
  @Roles(...MANAGERS)
  edit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: ChangeMenuItemDto) {
    return this.menu.edit(u, id, b);
  }

  @Put(':id/available')
  available(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: AvailableDto) {
    return this.menu.setAvailable(u.operatorId, id, b.available);
  }

  @Delete(':id')
  @Roles(...MANAGERS)
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.menu.remove(u, id);
  }
}
