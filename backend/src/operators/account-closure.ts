/**
 * Closing the business account, by one of its admins (POST /api/operators/me/close).
 *
 * Closed means READ ONLY, never deleted: the sales, reports and transmission records stay (tax records), the admins can
 * still sign in to read and export, every other account is refused, and nothing can be written any more (auth.ts,
 * JwtAuthGuard). It starts the retention period (cli/retention.ts). Reversible by an admin (POST …/me/reopen).
 *
 * Refused while something at Revenu Québec is still open:
 *  - a signed transaction still waiting to be sent: it must reach MEV-WEB first (48-hour limit);
 *  - a device still holding an active SEV certificate: it could go on signing, and the nightly job would renew it.
 *    Deactivating a certificate is a separate, explicit gesture (POST /api/certificates/:id/revoke). That one is local:
 *    the removal at Revenu Québec (CRT SUP) is not built, it waits for SW-73.
 * No rule is guessed here: how long a closed account is kept is Matt's decision (docs/COMPTES.md).
 */
import { Body, ConflictException, Controller, ForbiddenException, Get, Header, HttpCode, Injectable, NotFoundException, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuditEventType, CertificateType, LogSeverity, MevStatus, Prisma, UserRole } from '@prisma/client';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { AllowedWhile, AuthService, AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth';
import { PASSWORD_THROTTLE } from '../common/throttle';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';

/** Signed, and not settled by MEV-WEB yet. */
const WAITING: MevStatus[] = [MevStatus.PENDING, MevStatus.OFFLINE_PENDING, MevStatus.RETRY_BATCH];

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

const sameName = (a: string, b: string) => a.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase() === b.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

@Injectable()
export class AccountClosureService {
  constructor(private readonly prisma: PrismaService, private readonly auth: AuthService, private readonly audit: AuditLogService) {}

  /** What stands in the way, and what the closure keeps. */
  async status(operatorId: string) {
    const op = await this.prisma.operator.findUnique({ where: { id: operatorId }, select: { name: true, closedAt: true, contactErasedAt: true } });
    if (!op) throw new NotFoundException('Operator not found');
    const [blockers, rejectedTransactions, activeStaff, transactions, last] = await Promise.all([
      this.blockers(this.prisma, operatorId),
      this.prisma.transaction.count({ where: { operatorId, mevStatus: MevStatus.REJECTED } }),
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
      /** Refused by MEV-WEB, never settled: to be looked at before closing. They do not block the closure. */
      rejectedTransactions,
      activeStaff,
      kept: { transactions, lastTransactionAt: last?.createdAt ?? null },
    };
  }

  async close(actor: AuthUser, body: CloseAccountDto) {
    await this.auth.assertPassword(actor, body.password, 'closure of the business account');
    await this.prisma.$transaction(async (tx) => {
      const op = await this.lock(tx, actor);
      if (op.closedAt) throw new ConflictException('This business account is already closed');
      if (!sameName(body.confirm, op.name)) throw new ConflictException({ statusCode: 409, error: 'confirm_mismatch', message: 'Type the exact name of the business to confirm' });
      // A sale being signed holds its device row: wait for it, so that it is counted below.
      await tx.$queryRaw`SELECT id FROM "Device" WHERE "operatorId" = ${actor.operatorId} ORDER BY id FOR UPDATE`;
      const blockers = await this.blockers(tx, actor.operatorId);
      if (blockers.waitingTransactions || blockers.activeCertificates.length) {
        throw new ConflictException({ statusCode: 409, error: 'closure_blocked', message: 'Something is still open with Revenu Québec: see blockers', blockers });
      }
      await tx.operator.update({ where: { id: actor.operatorId }, data: { closedAt: new Date() } });
    });
    await this.trace(actor, 'businessClosed', 'business account closed: read only for its admins, nothing deleted, retention period started');
    return this.status(actor.operatorId);
  }

  async reopen(actor: AuthUser, body: ReopenAccountDto) {
    await this.auth.assertPassword(actor, body.password, 'reopening of the business account');
    await this.prisma.$transaction(async (tx) => {
      const op = await this.lock(tx, actor);
      if (!op.closedAt) throw new ConflictException('This business account is not closed');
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
  @AllowedWhile('closedOperator')
  @Throttle(PASSWORD_THROTTLE)
  reopen(@CurrentUser() u: AuthUser, @Body() body: ReopenAccountDto) {
    return this.closure.reopen(u, body);
  }
}
