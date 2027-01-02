/**
 * The people of an operator (dashboard page « Équipe »): who can sign in, with which role, and who no longer can.
 * ADMIN only. The list (GET /operators/users, also open to a MANAGER) and the creation are in operators.ts.
 *
 *  - Nobody changes their own role or access, and the caller is checked again as an active admin while the operator's
 *    admins are locked: whatever happens at the same time, the business always keeps at least one admin.
 *  - Access is closed here first (no sign-in, open sessions end at once, no sale), then MEV-WEB is told (UTL SUP) when it
 *    can be: an employee who leaves is locked out even while MEV-WEB is unreachable or before any certificate exists.
 *  - A temporary password is changed at the next sign-in (auth.ts) and is never logged or returned.
 *  - System accounts (FOODHUB-AUTO) belong to their integration: they cannot be changed here.
 */
import { Body, ConflictException, Controller, ForbiddenException, HttpCode, Injectable, Logger, NotFoundException, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AuditEventType, Prisma, UserRole } from '@prisma/client';
import { AuthService, AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth';
import { NO_PIN } from '../auth/pin';
import { NO_TWO_STEPS } from '../auth/two-steps';
import { UserRoleDto, UtlDto } from '../auth/dto/create-user.dto';
import { TemporaryPasswordDto } from '../auth/dto/password.dto';
import { TIME_ZONE } from '../common/time';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import type { Modif } from '../mev-web/mev-web.types';
import { PrismaService } from '../prisma/prisma.service';
import { OperatorsService } from './operators';

const conflict = (error: string, message: string) => new ConflictException({ statusCode: 409, error, message });

@Injectable()
export class TeamService {
  private readonly logger = new Logger('Team');

  constructor(private readonly prisma: PrismaService, private readonly operators: OperatorsService, private readonly audit: AuditLogService) {}

  async setRole(admin: AuthUser, id: string, role: UserRole) {
    const before = await this.change(admin, id, { role });
    if (before.role !== role) await this.log(admin, id, 'role', `role changed: ${before.role} → ${role}`);
    return this.operators.getUser(admin.operatorId, id);
  }

  async setTemporaryPassword(admin: AuthUser, id: string, password: string) {
    const passwordHash = await AuthService.hash(password);
    await this.change(admin, id, { passwordHash, mustChangePassword: true, ...NO_PIN, ...NO_TWO_STEPS }, true);
    await this.log(admin, id, 'passwordReset', 'temporary password given; sessions ended');
    return this.operators.getUser(admin.operatorId, id);
  }

  async removeAccess(admin: AuthUser, id: string) {
    const before = await this.change(admin, id, { isActive: false });
    if (before.isActive) await this.log(admin, id, 'accessRemoved', 'access removed; sessions ended');
    const mevWeb = await this.operators.removeFromMevWeb(admin.operatorId, id);
    return { ...(await this.operators.getUser(admin.operatorId, id)), mevWeb };
  }

  /** Also reopens an account that was closed (closure.ts). */
  async giveAccessBack(admin: AuthUser, id: string) {
    const before = await this.change(admin, id, { isActive: true, closedAt: null });
    if (!before.isActive) await this.log(admin, id, 'accessGivenBack', before.closedAt ? 'account reopened: access given back' : 'access given back');
    // No certified device yet, or MEV-WEB unreachable: registered later (new certificate, « Synchroniser »).
    if (!before.mevRegisteredAt && before.mevUserName) await this.operators.registerSevUser(admin.operatorId, id, 'AJO').catch(() => undefined);
    return this.operators.getUser(admin.operatorId, id);
  }

  /** UTL asked by hand: AJO (add) or VAL (check). SUP (remove) is removing the access, with the same rules. */
  async utl(admin: AuthUser, id: string, modif: Modif) {
    return modif === 'SUP' ? this.removeAccess(admin, id) : this.operators.registerSevUser(admin.operatorId, id, modif);
  }

  /** What MEV-WEB could not be told earlier (sales still queued, expired certificate, no connection). After the 03:00 renewals. */
  @Cron('30 3 * * *', { name: 'team-mev-removals', timeZone: TIME_ZONE })
  async finishRemovals(): Promise<string[]> {
    const removed = await this.operators.finishRemovals();
    if (removed.length) this.logger.log(`${removed.length} user(s) removed from MEV-WEB (UTL SUP)`);
    return removed;
  }

  /** Changes one person, and returns them as they were. See the rules above. */
  private async change(admin: AuthUser, id: string, data: Prisma.SEVUserUpdateInput, activeOnly = false) {
    return this.prisma.$transaction(async (tx) => {
      const admins = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "SEVUser"
        WHERE "operatorId" = ${admin.operatorId} AND role = 'ADMIN' AND "isActive" AND "passwordHash" IS NOT NULL
        ORDER BY id FOR UPDATE`;
      if (!admins.some((a) => a.id === admin.sub)) throw new ForbiddenException('Your role cannot do this');
      const person = await tx.sEVUser.findFirst({ where: { id, operatorId: admin.operatorId } });
      if (!person) throw new NotFoundException('User not found');
      if (person.id === admin.sub) throw conflict('own_account', 'Ask another admin to change your own role or access; your password is changed with PUT /api/auth/password');
      if (person.role === UserRole.SYSTEM) throw conflict('system_account', 'This account belongs to an integration');
      if (person.erasedAt) throw conflict('identity_erased', 'The identity of this account has been erased: create a new account');
      if (activeOnly && !person.isActive) throw conflict('no_access', 'Give this person their access back first');
      await tx.sEVUser.update({ where: { id }, data });
      return person;
    });
  }

  /** The person is `entityId`: the audit trail does not repeat names. */
  private log(admin: AuthUser, id: string, action: AuditAction, description: string) {
    return this.audit.log({ operatorId: admin.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, userId: admin.sub, entityId: id, entityType: 'SEVUser', description, metadata: { action } });
  }
}

@Controller('operators/users/:id')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Put('role')
  setRole(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: UserRoleDto) {
    return this.team.setRole(u, id, body.role);
  }

  @Put('password')
  setTemporaryPassword(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: TemporaryPasswordDto) {
    return this.team.setTemporaryPassword(u, id, body.password);
  }

  @Post('remove-access')
  @HttpCode(200)
  removeAccess(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.removeAccess(u, id);
  }

  @Post('give-access')
  @HttpCode(200)
  giveAccessBack(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.giveAccessBack(u, id);
  }

  @Post('register')
  @HttpCode(200)
  utl(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: UtlDto) {
    return this.team.utl(u, id, body?.modif ?? 'AJO');
  }
}
