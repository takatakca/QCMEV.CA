/**
 * Closing a register at the end of a shift: what it took in since the last time, what should be in the drawer, what was counted.
 *
 *  GET  /api/closings/current?deviceId=   the shift in progress. A cashier is not told what should be there before they count.
 *  POST /api/closings                     the count. It covers exactly what the page showed (`from`, `upTo`): a sale made meanwhile
 *                                         is in the next closing, and two people who close at once make one closing.
 *  PUT  /api/closings/:id                 the last closing of the register counted again: a typing mistake. The page keeps the first count.
 *  GET  /api/closings, /api/closings/:id  all of them for a manager, their own for a cashier.
 *
 * For the business only. It reads the transactions and changes none; nothing is sent to MEV-WEB (reports/ does that).
 */
import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AuditEventType, LogSeverity, MevStatus, Prisma, RegisterClosing } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard, STAFF } from '../auth/auth';
import { mevAmount } from '../common/money';
import { civilTime } from '../common/time';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { TidyOrNull } from '../receipts/establishment.dto';
import { TO_SETTLE } from '../transactions/refused-state';
import { renderClosing } from './closing-renderer';
import { COUNTED, ROW, Row, summarize, Summary } from './summary';

const HOUR = 3600_000;
const CENTS_MAX = 100_000_000;
const PAGE = 20;
const WAITING: MevStatus[] = [MevStatus.PENDING, MevStatus.OFFLINE_PENDING, MevStatus.RETRY_BATCH];

export class CountDto {
  /** In the drawer when the shift began. */
  @IsInt({ message: 'floatCents must be an integer (cents)' }) @Min(0) @Max(CENTS_MAX)
  floatCents!: number;

  @IsInt({ message: 'countedCents must be an integer (cents)' }) @Min(0) @Max(CENTS_MAX)
  countedCents!: number;

  /** Taken out during the shift: tips handed to the staff, a purchase. */
  @IsOptional() @IsInt({ message: 'paidOutCents must be an integer (cents)' }) @Min(0) @Max(CENTS_MAX)
  paidOutCents?: number;

  /** What stays in the drawer for the next shift. The rest is to be deposited. */
  @IsInt({ message: 'leftCents must be an integer (cents)' }) @Min(0) @Max(CENTS_MAX)
  leftCents!: number;

  @TidyOrNull() @IsOptional() @IsString() @MaxLength(300)
  note?: string | null;
}

export class CloseRegisterDto extends CountDto {
  @IsUUID('4')
  deviceId!: string;

  /** What the page showed (GET current). */
  @IsInt() @Min(0)
  from!: number;

  @IsInt() @Min(0)
  upTo!: number;
}

export class ClosingsQuery {
  @IsOptional() @IsUUID('4')
  deviceId?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10_000)
  page?: number;
}

const conflict = (error: string, message: string) => new ConflictException({ statusCode: 409, error, message });
const isManager = (u: AuthUser) => (MANAGERS as string[]).includes(u.role);
const nameOf = (d: { name: string | null; serialNumber: string }) => d.name ?? d.serialNumber;
const PERSON = { select: { id: true, firstName: true, lastName: true, username: true, erasedAt: true } } as const;
const personName = (u: { firstName: string; lastName: string; username: string; erasedAt: Date | null }) => (u.erasedAt ? 'Identité effacée' : `${u.firstName} ${u.lastName}`.trim() || u.username);
/** Four in the morning: a register that was never closed starts its first shift there, not at midnight in the middle of an evening. */
function dayStart(now: Date): string {
  const at = civilTime(now).datTrans;
  return `${at.slice(8, 10) < '04' ? civilTime(new Date(now.getTime() - 24 * HOUR)).civilDate : at.slice(0, 8)}040000`;
}

@Injectable()
export class ClosingsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditLogService) {}

  async current(user: AuthUser, deviceId: string, now = new Date()) {
    const device = await this.device(user.operatorId, deviceId);
    const last = await this.latest(this.prisma, deviceId);
    const from = last?.toSeq ?? (await this.firstSeq(deviceId, now));
    const [summary, openBills, waiting, refused] = await Promise.all([
      this.summaryOf(this.prisma, deviceId, from, device.lastSeq),
      this.prisma.transaction.count({ where: { deviceId, awaitsClosing: true } }),
      this.prisma.transaction.count({ where: { deviceId, mevStatus: { in: WAITING } } }),
      this.prisma.transaction.count({ where: { deviceId, deviceSeq: { gt: from, lte: device.lastSeq }, ...COUNTED, ...TO_SETTLE } }),
    ]);
    return {
      device: { id: device.id, name: nameOf(device) },
      from,
      upTo: device.lastSeq,
      since: last?.closedAt ?? null,
      floatCents: last?.leftCents ?? 0,
      receipts: summary.receipts,
      creditNotes: summary.creditNotes,
      mixedCents: summary.modes.MIX?.inCents ?? 0,
      openBills,
      waiting,
      refused,
      ...(isManager(user) ? { summary } : {}),
    };
  }

  async close(user: AuthUser, b: CloseRegisterDto, now = new Date()) {
    await this.device(user.operatorId, b.deviceId);
    const closing = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Device" WHERE "id" = ${b.deviceId} FOR UPDATE`; // as the signature of a sale does
      const { lastSeq } = await tx.device.findUniqueOrThrow({ where: { id: b.deviceId }, select: { lastSeq: true } });
      const last = await this.latest(tx, b.deviceId);
      // The first closing starts at the beginning of the day; the page may have been opened just before that moment.
      const from = last ? [last.toSeq] : [await this.firstSeq(b.deviceId, now), await this.firstSeq(b.deviceId, new Date(now.getTime() - 6 * HOUR))];
      if (!from.includes(b.from)) throw conflict('closed_meanwhile', 'This register was closed from another screen');
      if (b.upTo < b.from || b.upTo > lastSeq) throw new BadRequestException('upTo: not a transaction of this shift');
      const summary = await this.summaryOf(tx, b.deviceId, b.from, b.upTo);
      return tx.registerClosing.create({
        data: { operatorId: user.operatorId, deviceId: b.deviceId, userId: user.sub, number: (last?.number ?? 0) + 1, fromSeq: b.from, toSeq: b.upTo, summary: summary as unknown as Prisma.InputJsonObject, ...this.count(b, summary), closedAt: now },
      });
    }, { maxWait: 10_000, timeout: 30_000 });
    await this.trace(user, closing, 'registerClosed', '');
    return this.read(user, closing.id);
  }

  async recount(user: AuthUser, id: string, b: CountDto) {
    const before = await this.owned(user, id);
    const after = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Device" WHERE "id" = ${before.deviceId} FOR UPDATE`;
      const last = await this.latest(tx, before.deviceId);
      if (last?.id !== id) throw conflict('not_last', 'Only the last closing of a register can be counted again');
      return tx.registerClosing.update({ where: { id }, data: { ...this.count(b, last.summary as unknown as Summary), recountedAt: new Date(), firstCountedCents: last.firstCountedCents ?? last.countedCents } });
    });
    await this.trace(user, after, 'registerRecounted', `; before: counted ${mevAmount(before.countedCents)}, expected ${mevAmount(before.expectedCents)}`);
    return this.read(user, id);
  }

  async list(user: AuthUser, q: ClosingsQuery) {
    const where = { ...this.visibleTo(user), deviceId: q.deviceId };
    const skip = ((q.page ?? 1) - 1) * PAGE;
    const [total, rows] = await Promise.all([
      this.prisma.registerClosing.count({ where }),
      this.prisma.registerClosing.findMany({ where, orderBy: [{ closedAt: 'desc' }, { id: 'desc' }], skip, take: PAGE, include: { device: true, user: PERSON } }),
    ]);
    return {
      total,
      pageSize: PAGE,
      items: rows.map((c) => ({ id: c.id, number: c.number, register: nameOf(c.device), closedAt: c.closedAt, closedBy: personName(c.user), salesCents: (c.summary as unknown as Summary).totalCents, countedCents: c.countedCents, differenceCents: c.countedCents - c.expectedCents })),
    };
  }

  async read(user: AuthUser, id: string) {
    const c = await this.owned(user, id);
    const edge = { select: { noTrans: true, datTrans: true }, where: { deviceId: c.deviceId, deviceSeq: { gt: c.fromSeq, lte: c.toSeq } } } satisfies Prisma.TransactionFindFirstArgs;
    const summary = c.summary as unknown as Summary;
    const [device, operator, closedBy, first, last, previous, latest, people] = await Promise.all([
      this.prisma.device.findUniqueOrThrow({ where: { id: c.deviceId } }),
      this.prisma.operator.findUniqueOrThrow({ where: { id: c.operatorId }, select: { name: true } }),
      this.prisma.sEVUser.findUniqueOrThrow({ where: { id: c.userId }, ...PERSON }),
      this.prisma.transaction.findFirst({ ...edge, orderBy: { deviceSeq: 'asc' } }),
      this.prisma.transaction.findFirst({ ...edge, orderBy: { deviceSeq: 'desc' } }),
      this.prisma.registerClosing.findUnique({ where: { deviceId_number: { deviceId: c.deviceId, number: c.number - 1 } }, select: { leftCents: true } }),
      this.latest(this.prisma, c.deviceId),
      isManager(user) ? this.prisma.sEVUser.findMany({ where: { id: { in: summary.people.map((p) => p.userId) } }, ...PERSON }) : null,
    ]);
    const { floatCents, paidOutCents, expectedCents, countedCents, leftCents, note } = c;
    return {
      id, number: c.number, device: { id: device.id, name: nameOf(device) }, closedAt: c.closedAt, closedBy: personName(closedBy), recountedAt: c.recountedAt,
      floatCents, paidOutCents, expectedCents, countedCents, leftCents, note,
      differenceCents: countedCents - expectedCents,
      depositCents: countedCents - leftCents,
      canRecount: latest?.id === id,
      text80mm: renderClosing({
        business: device.tradeName ?? operator.name, register: nameOf(device), number: c.number, closedAt: civilTime(c.closedAt).datTrans, closedBy: personName(closedBy), recounted: c.recountedAt && { at: civilTime(c.recountedAt).datTrans, firstCountedCents: c.firstCountedCents ?? countedCents },
        first, last, summary, previousLeftCents: previous?.leftCents ?? null, floatCents, paidOutCents, expectedCents, countedCents, leftCents, note,
        people: people && new Map(people.map((p) => [p.id, personName(p)])),
      }),
    };
  }

  private count(b: CountDto, summary: Summary) {
    if (b.leftCents > b.countedCents) throw new BadRequestException('leftCents: more than what was counted');
    const paidOutCents = b.paidOutCents ?? 0;
    return { floatCents: b.floatCents, paidOutCents, countedCents: b.countedCents, leftCents: b.leftCents, note: b.note ?? null, expectedCents: b.floatCents + summary.cashCents - paidOutCents };
  }

  /** The first document of each sale and of each refund says in which shift its money moved; the one in force says how much. */
  private async summaryOf(db: Prisma.TransactionClient, deviceId: string, from: number, upTo: number): Promise<Summary> {
    const select = { ...ROW, settledAt: true, redoneBy: { select: { id: true } } } satisfies Prisma.TransactionSelect;
    const rows: Row[] = [];
    for (const first of await db.transaction.findMany({ where: { deviceId, deviceSeq: { gt: from, lte: upTo }, redoOfId: null, ...COUNTED }, select, orderBy: { deviceSeq: 'asc' } })) {
      let inForce: typeof first | null = first;
      while (inForce?.settledAt) inForce = inForce.redoneBy && (await db.transaction.findUnique({ where: { id: inForce.redoneBy.id }, select }));
      // Whoever did it again, it is the sale of the first person.
      if (inForce) rows.push({ ...inForce, userId: first.userId, related: inForce.related && { ...inForce.related, userId: first.related?.userId ?? inForce.related.userId } });
    }
    return summarize(rows);
  }

  private latest(db: Prisma.TransactionClient, deviceId: string): Promise<RegisterClosing | null> {
    return db.registerClosing.findFirst({ where: { deviceId }, orderBy: { number: 'desc' } });
  }

  private async firstSeq(deviceId: string, now: Date): Promise<number> {
    const before = await this.prisma.transaction.findFirst({ where: { deviceId, datTrans: { lt: dayStart(now) } }, orderBy: { deviceSeq: 'desc' }, select: { deviceSeq: true } });
    return before?.deviceSeq ?? 0;
  }

  private async device(operatorId: string, id: string) {
    const device = await this.prisma.device.findFirst({ where: { id, operatorId } });
    if (!device) throw new NotFoundException('Device not found');
    return device;
  }

  private visibleTo = (user: AuthUser) => ({ operatorId: user.operatorId, ...(isManager(user) ? {} : { userId: user.sub }) });

  private async owned(user: AuthUser, id: string): Promise<RegisterClosing> {
    const closing = await this.prisma.registerClosing.findFirst({ where: { id, ...this.visibleTo(user) } });
    if (!closing) throw new NotFoundException('Closing not found');
    return closing;
  }

  private async trace(user: AuthUser, c: RegisterClosing, action: 'registerClosed' | 'registerRecounted', more: string): Promise<void> {
    await this.audit.log({
      operatorId: user.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, severity: action === 'registerRecounted' ? LogSeverity.WARNING : LogSeverity.INFO, userId: user.sub, deviceId: c.deviceId, entityId: c.id, entityType: 'RegisterClosing',
      description: `closing ${c.number}: counted ${mevAmount(c.countedCents)}, expected ${mevAmount(c.expectedCents)}${more}`,
      metadata: { action: action satisfies AuditAction },
    });
  }
}

@Controller('closings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF)
export class ClosingsController {
  constructor(private readonly closings: ClosingsService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: ClosingsQuery) {
    return this.closings.list(u, q);
  }

  @Get('current')
  current(@CurrentUser() u: AuthUser, @Query('deviceId') deviceId: string) {
    return this.closings.current(u, String(deviceId));
  }

  @Get(':id')
  read(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.closings.read(u, id);
  }

  @Post()
  close(@CurrentUser() u: AuthUser, @Body() b: CloseRegisterDto) {
    return this.closings.close(u, b);
  }

  @Put(':id')
  recount(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: CountDto) {
    return this.closings.recount(u, id, b);
  }
}
