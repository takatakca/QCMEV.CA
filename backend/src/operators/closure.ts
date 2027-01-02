/**
 * Closing an account (docs/FERMETURE-ET-CONSERVATION.md): a staff member's, or the one of the whole business. Nothing is deleted, and both
 * are reversible until the identity is erased (cli/retention.ts). Closing starts the retention period; how long it lasts
 * is the owner's decision and is not written anywhere in the code.
 *
 *  Staff account: the person left, or asks for it. Their access is removed like any other (team.ts: same checks, same
 *  notice to MEV-WEB), then closedAt is set. Giving the access back reopens the account.
 *
 *  Business account: from then on its admins can read, and nobody else gets in (auth.ts). Refused while something is
 *  still open with Revenu Québec:
 *   - a signed transaction still waiting to be sent: it must reach MEV-WEB first (48-hour limit);
 *   - an active SEV certificate: it is deactivated first (POST /api/certificates/:id/revoke), a separate and deliberate
 *     gesture because a device without a certificate can no longer produce an invoice.
 *  The admin types the name of the business and their password again.
 */
import { Body, ConflictException, Controller, ForbiddenException, Get, Header, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuditEventType, CertificateType, LogSeverity, MevStatus, Prisma, UserRole } from '@prisma/client';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { AllowedWhenClosed, AuthService, AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth';
import { PASSWORD_THROTTLE } from '../common/throttle';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { TO_SETTLE } from '../transactions/refused-state';
import { OperatorsService } from './operators';
import { TeamService } from './team';

const WAITING: MevStatus[] = [MevStatus.PENDING, MevStatus.OFFLINE_PENDING, MevStatus.RETRY_BATCH];

/** active → inactive (access removed, reversible) → closed (the retention period runs) → erased (definitive). */
export type StaffState = 'active' | 'inactive' | 'closed' | 'erased';

export function staffState(u: { isActive: boolean; closedAt: Date | null; erasedAt: Date | null }): StaffState {
  if (u.erasedAt) return 'erased';
  if (u.closedAt) return 'closed';
  return u.isActive ? 'active' : 'inactive';
}

export class ReopenAccountDto {
  /** The admin's own password, typed again. */
  @IsString() @IsNotEmpty() @MaxLength(200)
  password!: string;
}

export class CloseAccountDto extends ReopenAccountDto {
  /** The business name, typed by the admin: the gesture is deliberate. */
  @IsString() @IsNotEmpty() @MaxLength(200)
  confirm!: string;
}

const conflict = (error: string, message: string, more: object = {}) => new ConflictException({ statusCode: 409, error, message, ...more });
const sameName = (a: string, b: string) => a.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase() === b.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

@Injectable()
export class AccountClosureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly audit: AuditLogService,
    private readonly team: TeamService,
    private readonly operators: OperatorsService,
  ) {}

  /** A staff account: access removed first, whatever the state of MEV-WEB, then marked closed. */
  async closeStaff(admin: AuthUser, id: string) {
    const person = await this.prisma.sEVUser.findFirst({ where: { id, operatorId: admin.operatorId }, select: { closedAt: true } });
    if (person?.closedAt) throw conflict('already_closed', 'This account is already closed');
    const { mevWeb } = await this.team.removeAccess(admin, id); // who may do it, and to whom, is decided there
    // Only an account whose access is still removed: another admin may just have given it back.
    const { count } = await this.prisma.sEVUser.updateMany({ where: { id, operatorId: admin.operatorId, isActive: false, closedAt: null, erasedAt: null }, data: { closedAt: new Date() } });
    if (!count) throw conflict('changed_meanwhile', 'This account was changed at the same moment by another admin: look at it again');
    await this.audit.log({ operatorId: admin.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, severity: LogSeverity.WARNING, userId: admin.sub, entityId: id, entityType: 'SEVUser', description: 'account closed: the retention period starts', metadata: { action: 'closed' satisfies AuditAction } });
    return { ...(await this.operators.getUser(admin.operatorId, id)), mevWeb };
  }

  /** What stands in the way, and what the closure keeps. */
  async status(operatorId: string) {
    const op = await this.prisma.operator.findUnique({ where: { id: operatorId }, select: { name: true, closedAt: true, contactErasedAt: true } });
    if (!op) throw new NotFoundException('Operator not found');
    const [blockers, rejectedTransactions, activeStaff, transactions, last] = await Promise.all([
      this.blockers(this.prisma, operatorId),
      this.prisma.transaction.count({ where: { operatorId, ...TO_SETTLE } }),
      this.prisma.sEVUser.count({ where: { operatorId, isActive: true, role: { not: UserRole.SYSTEM } } }),
      this.prisma.transaction.count({ where: { operatorId } }),
      this.prisma.transaction.findFirst({ where: { operatorId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    return {
      name: op.name,
      closed: !!op.closedAt,
      closedAt: op.closedAt,
      contactErasedAt: op.contactErasedAt,
      canClose: !op.closedAt && !blockers.waitingTransactions && !blockers.activeCertificates.length,
      blockers,
      /** Refused by MEV-WEB, and nobody has settled them: to do before closing. They do not block the closure. */
      rejectedTransactions,
      activeStaff,
      kept: { transactions, lastTransactionAt: last?.createdAt ?? null },
    };
  }

  async close(actor: AuthUser, body: CloseAccountDto) {
    await this.auth.assertPassword(actor.sub, body.password, 'closure of the business account');
    await this.prisma.$transaction(async (tx) => {
      const op = await this.lock(tx, actor);
      if (op.closedAt) throw conflict('already_closed', 'This business account is already closed');
      if (!sameName(body.confirm, op.name)) throw conflict('confirm_mismatch', 'Type the exact name of the business to confirm');
      // A sale being signed holds its device row: wait for it, so that it is counted below.
      await tx.$queryRaw`SELECT id FROM "Device" WHERE "operatorId" = ${actor.operatorId} ORDER BY id FOR UPDATE`;
      const blockers = await this.blockers(tx, actor.operatorId);
      if (blockers.waitingTransactions || blockers.activeCertificates.length) {
        throw conflict('closure_blocked', 'Something is still open with Revenu Québec: see blockers', { blockers });
      }
      await tx.operator.update({ where: { id: actor.operatorId }, data: { closedAt: new Date() } });
    });
    await this.trace(actor, 'businessClosed', 'business account closed: read only for its admins, nothing deleted, retention period started');
    return this.status(actor.operatorId);
  }

  async reopen(actor: AuthUser, body: ReopenAccountDto) {
    await this.auth.assertPassword(actor.sub, body.password, 'reopening of the business account');
    await this.prisma.$transaction(async (tx) => {
      const op = await this.lock(tx, actor);
      if (!op.closedAt) throw conflict('not_closed', 'This business account is not closed');
      await tx.operator.update({ where: { id: actor.operatorId }, data: { closedAt: null } });
    });
    await this.trace(actor, 'businessReopened', 'business account reopened');
    return this.status(actor.operatorId);
  }

  /** One closure or reopening at a time, by someone who is still an active admin. */
  private async lock(tx: Prisma.TransactionClient, actor: AuthUser) {
    await tx.$queryRaw`SELECT id FROM "Operator" WHERE id = ${actor.operatorId} FOR NO KEY UPDATE`;
    const admin = await tx.sEVUser.findFirst({ where: { id: actor.sub, operatorId: actor.operatorId, role: UserRole.ADMIN, isActive: true }, select: { id: true } });
    if (!admin) throw new ForbiddenException('Your account can no longer do this');
    return tx.operator.findUniqueOrThrow({ where: { id: actor.operatorId }, select: { name: true, closedAt: true } });
  }

  private async blockers(db: Prisma.TransactionClient, operatorId: string) {
    const [waitingTransactions, certificates] = await Promise.all([
      db.transaction.count({ where: { operatorId, mevStatus: { in: WAITING } } }),
      db.certificate.findMany({ where: { operatorId, type: CertificateType.SEV, isActive: true }, select: { id: true, validUntil: true, device: { select: { id: true, name: true, serialNumber: true } } }, orderBy: { createdAt: 'asc' } }),
    ]);
    return { waitingTransactions, activeCertificates: certificates.map((c) => ({ certificateId: c.id, deviceId: c.device?.id ?? null, device: c.device?.name ?? c.device?.serialNumber ?? null, validUntil: c.validUntil })) };
  }

  private trace(actor: AuthUser, action: AuditAction, description: string) {
    return this.audit.log({ operatorId: actor.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, severity: LogSeverity.WARNING, userId: actor.sub, entityId: actor.operatorId, entityType: 'Operator', description, metadata: { action } });
  }
}

@Controller('operators/me')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AccountClosureController {
  constructor(private readonly closure: AccountClosureService) {}

  @Get('closure')
  @Header('Cache-Control', 'no-store')
  status(@CurrentUser() u: AuthUser) {
    return this.closure.status(u.operatorId);
  }

  @Post('close')
  @HttpCode(200)
  @Throttle(PASSWORD_THROTTLE)
  close(@CurrentUser() u: AuthUser, @Body() body: CloseAccountDto) {
    return this.closure.close(u, body);
  }

  @Post('reopen')
  @HttpCode(200)
  @AllowedWhenClosed()
  @Throttle(PASSWORD_THROTTLE)
  reopen(@CurrentUser() u: AuthUser, @Body() body: ReopenAccountDto) {
    return this.closure.reopen(u, body);
  }
}

@Controller('operators/users/:id')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class StaffClosureController {
  constructor(private readonly closure: AccountClosureService) {}

  /** Reopened by giving the access back (POST /api/operators/users/:id/give-access). */
  @Post('close')
  @HttpCode(200)
  close(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.closure.closeStaff(u, id);
  }
}
