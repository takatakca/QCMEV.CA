/**
 * Reading the audit trail (GET /api/operators/audit), for the managers and admins of the operator: who did what, when.
 * It is what establishes the facts after an incident. Until now the trail was written but no route could read it.
 *
 * An entry stores the account's id, never a name (operators.ts): the name shown here is read from the account today, so an
 * erased identity disappears from the trail too. Of `metadata`, only `action` is returned (the rest is error details, meant
 * for the server owner).
 */
import { BadRequestException, Controller, Get, Header, Injectable, Query, UseGuards } from '@nestjs/common';
import { AuditEventType, Prisma } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsArray, IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard } from '../auth/auth';
import { staffState, StaffState } from '../operators/closure';
import { PrismaService } from '../prisma/prisma.service';
import { AUDIT_ACTIONS, AuditAction } from './audit-log.service';

export class AuditTrailQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200)
  take?: number;

  /** The id of the last entry received: the next page starts after it. */
  @IsOptional() @IsUUID('4')
  before?: string;

  /** Only what this account did, or what was done to it. */
  @IsOptional() @IsUUID('4')
  userId?: string;

  /** One or more event types, separated by commas. */
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value)) @IsArray() @IsEnum(AuditEventType, { each: true })
  type?: AuditEventType[];
}

interface Person {
  id: string;
  name: string | null;
  username: string | null;
  state: StaffState;
}

const actionOf = (metadata: Prisma.JsonValue): AuditAction | null => {
  const action = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata.action : null;
  return AUDIT_ACTIONS.find((a) => a === action) ?? null;
};

/** What MEV-WEB was told about a person: `userId` is that person, and nobody did it (the system did). */
const ABOUT_USER_ID = new Set<AuditAction | null>(['mevRegistered', 'mevRemoved', 'mevChecked', 'mevFailed']);

@Injectable()
export class AuditTrailService {
  constructor(private readonly prisma: PrismaService) {}

  async read(operatorId: string, q: AuditTrailQuery) {
    const take = q.take ?? 50;
    const where: Prisma.AuditLogWhereInput = { operatorId, ...(q.type?.length ? { eventType: { in: q.type } } : {}), ...(q.userId ? { OR: [{ userId: q.userId }, { entityId: q.userId }] } : {}) };
    if (q.before && !(await this.prisma.auditLog.findFirst({ where: { id: q.before, operatorId }, select: { id: true } }))) throw new BadRequestException('before: unknown entry');
    const rows = await this.prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: take + 1,
      ...(q.before ? { cursor: { id: q.before }, skip: 1 } : {}),
      select: { id: true, createdAt: true, eventType: true, severity: true, userId: true, deviceId: true, entityId: true, entityType: true, description: true, metadata: true },
    });
    const page = rows.slice(0, take);
    const ids = [...new Set(page.flatMap((r) => [r.userId, r.entityId]).filter((v): v is string => !!v))];
    const people = new Map<string, Person>(
      (await this.prisma.sEVUser.findMany({ where: { operatorId, id: { in: ids } }, select: { id: true, firstName: true, lastName: true, username: true, isActive: true, closedAt: true, erasedAt: true } })).map((u) => [
        u.id,
        { id: u.id, name: u.erasedAt ? null : `${u.firstName} ${u.lastName}`.trim() || u.username, username: u.erasedAt ? null : u.username, state: staffState(u) },
      ]),
    );
    return {
      entries: page.map(({ userId, entityId, metadata, ...r }) => {
        const action = actionOf(metadata);
        const [by, about] = ABOUT_USER_ID.has(action) ? [null, userId] : [userId, entityId === userId ? null : entityId];
        return { ...r, action, by: (by && people.get(by)) || null, about: (about && people.get(about)) || null };
      }),
      /** Pass it as `before` to get the next page; null on the last one. */
      next: rows.length > take ? page[page.length - 1].id : null,
    };
  }
}

@Controller('operators/audit')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGERS)
export class AuditTrailController {
  constructor(private readonly trail: AuditTrailService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  read(@CurrentUser() u: AuthUser, @Query() q: AuditTrailQuery) {
    return this.trail.read(u.operatorId, q);
  }
}
