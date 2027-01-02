/**
 * The menus that are kept. PROVEN (« Description suffisamment détaillée de chaque repas, bien ou service », restaurants): an
 * invoice may say « menu du jour n° 1 » or « table d'hôte n° 2 » only if the business keeps a copy of its menus: the food and the
 * drinks that these words stand for, and the prices at each date. Buffets are exempted. How long, and in what form, is not
 * published (SPEC_GAPS #47): nothing is erased here.
 *  - each time an item changes, what it said before is kept, with its dates; an item that is removed leaves its versions;
 *  - `keepVersions` compares the menu with what is kept instead of following each gesture: whatever changed the menu, the previous
 *    release after a rollback included, is caught up with before the next change, and before anyone looks.
 *
 *  GET /api/menu/history?on=AAAA-MM-JJ          managers: the menu as it was that day
 *  GET /api/menu/history/export?from=…&to=…     managers: every version over a period, for a spreadsheet
 */
import { BadRequestException, Controller, Get, Header, Injectable, Query, Res, UseGuards } from '@nestjs/common';
import { MenuItemVersion, Prisma } from '@prisma/client';
import { Matches } from 'class-validator';
import type { Response } from 'express';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard } from '../auth/auth';
import { civilTime, startOfDay } from '../common/time';
import { PrismaService } from '../prisma/prisma.service';
import { civilDay, csvMoney, csvText } from '../transactions/sales';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export class MenuOfDayDto {
  @Matches(ISO_DATE, { message: 'on must be a date: AAAA-MM-JJ' })
  on!: string;
}
export class MenuPeriodDto {
  @Matches(ISO_DATE, { message: 'from must be a date: AAAA-MM-JJ' })
  from!: string;

  @Matches(ISO_DATE, { message: 'to must be a date: AAAA-MM-JJ' })
  to!: string;
}

/** To run with the row of the business locked (changingMenu), so that an item never has two versions in force. */
export async function keepVersions(tx: Prisma.TransactionClient, operatorId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE "MenuItemVersion" v
    SET "until" = GREATEST(v."from", COALESCE((SELECT m."updatedAt" FROM "MenuItem" m WHERE m."id" = v."itemId"), timezone('utc', now())))
    WHERE v."operatorId" = ${operatorId} AND v."until" IS NULL AND NOT EXISTS (
      SELECT 1 FROM "MenuItem" m WHERE m."id" = v."itemId"
      AND (m."name", m."contents", m."drinks", m."category", m."unitPriceCents", m."tax", m."alcohol") IS NOT DISTINCT FROM (v."name", v."contents", v."drinks", v."category", v."unitPriceCents", v."tax", v."alcohol"))`;
  await tx.$executeRaw`
    INSERT INTO "MenuItemVersion" ("id", "operatorId", "itemId", "name", "contents", "drinks", "category", "unitPriceCents", "tax", "alcohol", "from")
    SELECT gen_random_uuid()::text, m."operatorId", m."id", m."name", m."contents", m."drinks", m."category", m."unitPriceCents", m."tax", m."alcohol", m."updatedAt"
    FROM "MenuItem" m
    WHERE m."operatorId" = ${operatorId} AND NOT EXISTS (SELECT 1 FROM "MenuItemVersion" v WHERE v."itemId" = m."id" AND v."until" IS NULL)`;
}

/** One change of the whole menu at a time, and what it said before is kept. The lock lets sales go on: they only read the row of the business. */
export function changingMenu<T>(prisma: PrismaService, operatorId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Operator" WHERE "id" = ${operatorId} FOR NO KEY UPDATE`;
    await keepVersions(tx, operatorId);
    const done = await fn(tx);
    await keepVersions(tx, operatorId);
    return done;
  }, { timeout: 30_000 });
}

const isoDay = (at: Date) => civilTime(at).iso.slice(0, 10);
const dayAfter = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
/** « 14:05 » */
const clock = (at: Date) => civilTime(at).iso.slice(11, 16);

const TAX_LABEL = { FP: 'TPS et TVQ', F: 'TPS seulement', P: 'TVQ seulement', NON: 'Sans taxe' } as const;
const COLUMNS: Array<[string, (v: MenuItemVersion) => string]> = [
  ['Du', (v) => `${isoDay(v.from)} ${clock(v.from)}`],
  ['Au', (v) => (v.until ? `${isoDay(v.until)} ${clock(v.until)}` : '')],
  ['Article', (v) => csvText(v.name)],
  ['Comprend', (v) => csvText(v.contents?.replace(/\n/g, ', '))],
  ['Boissons', (v) => (v.drinks ? String(v.drinks) : '')],
  ['Catégorie', (v) => csvText(v.category)],
  ['Prix avant taxes', (v) => csvMoney(v.unitPriceCents)],
  ['Taxe', (v) => `${TAX_LABEL[v.tax]}${v.alcohol ? ', taxe spécifique comprise' : ''}`],
];

@Injectable()
export class MenuHistoryService {
  constructor(private readonly prisma: PrismaService) {}

  /** In force at any time from the first day to the last one, included. */
  private async between(operatorId: string, first: string, last: string): Promise<MenuItemVersion[]> {
    const [from, to] = [startOfDay(first), startOfDay(dayAfter(last))];
    await changingMenu(this.prisma, operatorId, async () => undefined);
    return this.prisma.menuItemVersion.findMany({
      where: { operatorId, from: { lt: to }, OR: [{ until: null }, { until: { gt: from } }] },
      orderBy: [{ category: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }, { itemId: 'asc' }, { from: 'asc' }],
    });
  }

  async ofDay(operatorId: string, on: string) {
    civilDay(on, 'on');
    if (on > isoDay(new Date())) throw new BadRequestException('on must not be in the future');
    const versions = await this.between(operatorId, on, on);
    const first = await this.prisma.menuItemVersion.findFirst({ where: { operatorId }, orderBy: { from: 'asc' }, select: { from: true } });
    return {
      on,
      /** Nothing is known before. */
      since: first && isoDay(first.from),
      items: versions.map(({ id, itemId, name, contents, drinks, category, unitPriceCents, tax, alcohol, from, until }) => ({
        id, itemId, name, contents, drinks, category, unitPriceCents, tax, alcohol,
        /** The time, when it changed that day. */
        from: isoDay(from) === on ? clock(from) : null,
        until: until && isoDay(until) === on ? clock(until) : null,
      })),
    };
  }

  async csv(operatorId: string, { from, to }: MenuPeriodDto): Promise<string> {
    if (civilDay(from, 'from') > civilDay(to, 'to')) throw new BadRequestException('from must not be after to');
    const rows = (await this.between(operatorId, from, to)).sort((a, b) => a.from.getTime() - b.from.getTime());
    return `\uFEFF${[COLUMNS.map(([title]) => title), ...rows.map((v) => COLUMNS.map(([, cell]) => cell(v)))].map((cells) => `${cells.join(';')}\r\n`).join('')}`;
  }
}

@Controller('menu/history')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGERS)
export class MenuHistoryController {
  constructor(private readonly history: MenuHistoryService) {}

  @Get()
  ofDay(@CurrentUser() u: AuthUser, @Query() { on }: MenuOfDayDto) {
    return this.history.ofDay(u.operatorId, on);
  }

  @Get('export')
  @Header('Cache-Control', 'no-store')
  async export(@CurrentUser() u: AuthUser, @Query() period: MenuPeriodDto, @Res() res: Response): Promise<void> {
    const text = await this.history.csv(u.operatorId, period);
    res.type('text/csv; charset=utf-8').attachment(`menus-${period.from}-au-${period.to}.csv`).send(text);
  }
}
