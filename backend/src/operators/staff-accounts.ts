/**
 * Life cycle of a staff account, decided by the operator's admins:
 *
 *   active ──deactivate──▶ inactive ──close──▶ closed ──(cli/retention.ts)──▶ erased
 *      ▲                      │                  │
 *      └──────reactivate──────┴──────────────────┘
 *
 *  - The access is cut HERE first, at once and whatever the state of MEV-WEB: sign-in and open sessions are refused from
 *    the next request on (auth.ts). Only then is the removal (UTL SUP) sent. With no certified device, an expired
 *    certificate or an outage, the account stays cut and the removal waits (mevRemovalPendingAt): it is sent again every
 *    night, after a certificate renewal, and by POST /api/operators/users/sync-mev.
 *  - inactive = cut for now (leave, doubt, incident). closed = the person left or asked for it: this starts the
 *    retention period. Both are reversible until the identity is erased; nothing is deleted here.
 *  - An admin never acts on their own account, and is checked again under a lock on the operator: whoever acts is still
 *    an active admin when it is done, so a business can never lose its last one.
 *  - A password chosen by an admin is temporary: the person must choose their own before doing anything else.
 * System users (Food Hub) belong to their integration and are refused here.
 */
import { BadRequestException, ConflictException, Controller, ForbiddenException, Body, HttpCode, Injectable, Logger, NotFoundException, Param, Post, Put, UseGuards } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Throttle } from '@nestjs/throttler';
import { AuditEventType, LogSeverity, Prisma, SEVUser, UserRole } from '@prisma/client';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { AuthService, AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth';
import { safeErrorMessage } from '../common/redact';
import { PASSWORD_THROTTLE } from '../common/throttle';
import { TIME_ZONE } from '../common/time';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { OperatorsService } from './operators';
import { STAFF_SELECT, staffView } from './staff-view';

/** What became of the account at MEV-WEB. `waiting`: cut here, to be sent again. `none`: it was never registered there. */
export type MevRemoval = 'removed' | 'waiting' | 'none';

/** How long an answer waits for MEV-WEB before saying `waiting`. The request itself goes on and records its result. */
export const MEV_ANSWER_MS = 5_000;

/** PUT /api/operators/users/:id/password */
export class ResetPasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  password!: string;
}

@Injectable()
export class StaffAccountsService {
  private readonly logger = new Logger('StaffAccounts');

  constructor(
    private readonly prisma: PrismaService,
    private readonly operators: OperatorsService,
    private readonly audit: AuditLogService,
  ) {}

  async deactivate(actor: AuthUser, userId: string) {
    await this.change(actor, userId, (t) => {
      if (!t.isActive) throw new ConflictException('This account is already inactive');
      return cut(t);
    });
    await this.trace(actor, userId, 'deactivated', 'staff account deactivated: access cut at once');
    return this.answer(userId, await this.removeFromMev(actor.operatorId, userId));
  }

  /** The person left, or asked for the closure. */
  async close(actor: AuthUser, userId: string) {
    await this.change(actor, userId, (t) => {
      if (t.closedAt) throw new ConflictException('This account is already closed');
      return { ...(t.isActive ? cut(t) : {}), closedAt: new Date() };
    });
    await this.trace(actor, userId, 'closed', 'staff account closed: access cut, retention period started');
    return this.answer(userId, await this.removeFromMev(actor.operatorId, userId));
  }

  /** From inactive or closed. The sessions open before the cut stay refused: the person signs in again. */
  async reactivate(actor: AuthUser, userId: string) {
    const user = await this.change(actor, userId, (t) => {
      if (t.isActive) throw new ConflictException('This account is already active');
      return { isActive: true, deactivatedAt: null, closedAt: null, mevRemovalPendingAt: null };
    });
    await this.trace(actor, userId, 'reactivated', 'staff account reactivated');
    // Still registered everywhere (the removal never went out): nothing to send.
    if (!user.mevRegisteredAt && user.mevUserName) {
      await answered(this.operators.registerSevUser(actor.operatorId, userId, 'AJO').catch((e: unknown) => this.logger.warn(`UTL AJO after a reactivation: ${safeErrorMessage(e)}`)), undefined);
    }
    return this.answer(userId);
  }

  /** A temporary password, typed by an admin. Every session of the account ends. */
  async resetPassword(actor: AuthUser, userId: string, password: string) {
    const passwordHash = await AuthService.hash(password);
    await this.change(actor, userId, (t) => {
      if (t.closedAt) throw new ConflictException('This account is closed: reactivate it first');
      return { passwordHash, passwordChangedAt: new Date(), mustChangePassword: true, sessionVersion: { increment: 1 } };
    });
    await this.trace(actor, userId, 'passwordReset', 'temporary password set by an admin: every session ended, the person must choose their own');
    return this.answer(userId);
  }

  /** Removals still waiting, for every operator. 03:30: after the nightly certificate renewal. */
  @Cron('30 3 * * *', { name: 'mev-user-removals', timeZone: TIME_ZONE })
  async retryRemovals(): Promise<{ removed: number; waiting: number }> {
    const operators = await this.prisma.sEVUser.findMany({ where: { isActive: false, mevRemovalPendingAt: { not: null } }, select: { operatorId: true }, distinct: ['operatorId'] });
    const total = { removed: 0, waiting: 0 };
    for (const { operatorId } of operators) {
      try {
        const r = await this.operators.sendPendingRemovals(operatorId);
        total.removed += r.removed.length;
        total.waiting += r.waiting.length;
      } catch (e) {
        this.logger.warn(`removals of operator ${operatorId}: ${safeErrorMessage(e)}`); // the other operators still get theirs
      }
    }
    if (total.removed || total.waiting) this.logger.log(`MEV-WEB user removals: ${total.removed} sent, ${total.waiting} still waiting`);
    return total;
  }

  /** One change of account at a time per operator, by someone who is still an active admin, never on their own account. */
  private async change(actor: AuthUser, userId: string, decide: (target: SEVUser) => Prisma.SEVUserUpdateInput): Promise<SEVUser> {
    return this.prisma.$transaction(async (tx) => {
      // NO KEY: the sales being recorded at the same moment (foreign keys to this row) are not held up.
      await tx.$queryRaw`SELECT id FROM "Operator" WHERE id = ${actor.operatorId} FOR NO KEY UPDATE`;
      const admin = await tx.sEVUser.findFirst({ where: { id: actor.sub, operatorId: actor.operatorId, role: UserRole.ADMIN, isActive: true }, select: { id: true } });
      if (!admin) throw new ForbiddenException('Your account can no longer do this');
      const target = await tx.sEVUser.findFirst({ where: { id: userId, operatorId: actor.operatorId } });
      if (!target) throw new NotFoundException('User not found');
      if (target.id === actor.sub) throw new ConflictException('You cannot do this to your own account: another admin does it');
      if (target.role === UserRole.SYSTEM) throw new ConflictException('This is a system account: its integration manages it');
      if (target.erasedAt) throw new ConflictException('The identity of this account has been erased: create a new account');
      return tx.sEVUser.update({ where: { id: target.id }, data: decide(target) });
    });
  }

  private async removeFromMev(operatorId: string, userId: string): Promise<MevRemoval> {
    const user = await this.prisma.sEVUser.findUniqueOrThrow({ where: { id: userId }, select: { mevRemovalPendingAt: true } });
    if (!user.mevRemovalPendingAt) return 'none';
    const removal = this.operators.registerSevUser(operatorId, userId, 'SUP').then(
      (r): MevRemoval => (r.removalPending ? 'waiting' : 'removed'),
      async (e: unknown): Promise<MevRemoval> => {
        await this.audit.log({ operatorId, eventType: AuditEventType.MEV_ERROR, severity: LogSeverity.WARNING, userId, entityId: userId, entityType: 'StaffAccount', description: 'UTL SUP not sent: the access is cut, the removal will be sent again', metadata: { reason: safeErrorMessage(e) } });
        return 'waiting';
      },
    );
    return answered(removal, 'waiting');
  }

  private async answer(userId: string, mev?: MevRemoval) {
    const user = await this.prisma.sEVUser.findUniqueOrThrow({ where: { id: userId }, select: STAFF_SELECT });
    return { ...staffView(user), ...(mev ? { mevRemoval: mev } : {}) };
  }

  private trace(actor: AuthUser, userId: string, action: AuditAction, description: string) {
    return this.audit.log({ operatorId: actor.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, severity: LogSeverity.WARNING, userId: actor.sub, entityId: userId, entityType: 'StaffAccount', description, metadata: { action } });
  }
}

/** Access cut, sessions ended, and the removal to send when MEV-WEB knows the user on at least one device. */
function cut(t: SEVUser): Prisma.SEVUserUpdateInput {
  const now = new Date();
  return { isActive: false, deactivatedAt: now, sessionVersion: { increment: 1 }, ...(t.mevRegisteredAt || t.mevUserId ? { mevRemovalPendingAt: now } : {}) };
}

/** The result if it comes within MEV_ANSWER_MS, else `otherwise` (the work goes on). */
async function answered<T>(work: Promise<T>, otherwise: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(otherwise), MEV_ANSWER_MS);
    timer.unref();
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

@Controller('operators/users/:id')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class StaffAccountsController {
  constructor(private readonly staff: StaffAccountsService) {}

  @Post('deactivate')
  @HttpCode(200)
  deactivate(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.staff.deactivate(u, id);
  }

  @Post('reactivate')
  @HttpCode(200)
  reactivate(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.staff.reactivate(u, id);
  }

  @Post('close')
  @HttpCode(200)
  close(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.staff.close(u, id);
  }

  @Put('password')
  @Throttle(PASSWORD_THROTTLE)
  password(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: ResetPasswordDto) {
    if (!body?.password) throw new BadRequestException('password is required');
    return this.staff.resetPassword(u, id, body.password);
  }
}
