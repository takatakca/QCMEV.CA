/**
 * GET /api/operators/mev-status: can this business invoice right now, and what needs someone. Read by the dashboard and
 * by the banner of every page. Codes, counts and dates only: the site has the words (FR/EN/ES). MEV-WEB is not called.
 *
 * A device is `ready` when TransactionsService.issue() would sign on it; test/integration/mev-status.spec.ts tries a sale
 * in every state.
 */
import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Post, UseGuards } from '@nestjs/common';
import { AuditEventType, CertificateType, LogSeverity, MevStatus, UserRole } from '@prisma/client';
import { IsISO8601 } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard } from '../auth/auth';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { MevWebService } from '../mev-web/mev-web.service';
import { DEADLINE_LEVELS, deadlineLevel } from '../offline/offline-watch.service';
import { PrismaService } from '../prisma/prisma.service';
import { isComplete } from '../receipts/establishment';
import { TO_SETTLE } from '../transactions/refused-state';

const DAY = 86_400_000;
const WAITING: MevStatus[] = [MevStatus.PENDING, MevStatus.OFFLINE_PENDING, MevStatus.RETRY_BATCH];
/** A signed sale must be sent within 48 hours. */
const LIMIT_MS = Math.max(...DEADLINE_LEVELS.map((l) => l.hours)) * 3_600_000;
/** An addition or an estimate is always followed by a closing receipt: after this long, it was forgotten. */
export const BILL_HOURS = 12;

/** In the order issue() checks them: the first that applies. */
export type DeviceState = 'inactive' | 'incomplete' | 'wrongEnvironment' | 'noCertificate' | 'certificateExpired' | 'ready';

/** Most urgent first, within a level. */
export const ATTENTION_CODES = [
  'wrongEnvironment',
  'salesOverdue',
  'certificateExpired',
  'lastSaleRefused',
  'salesWaiting',
  'certificateExpiring',
  'deviceIncomplete',
  'certificateMissing',
  'addressMissing',
  'peopleNotRegistered',
  'billsOpen',
  'salesRefused',
  'batchToCheck',
  'noDevice',
] as const;
export type AttentionCode = (typeof ATTENTION_CODES)[number];

export interface Attention {
  code: AttentionCode;
  level: 'critical' | 'warning';
  device?: { id: string; name: string };
  count?: number;
  /** sales…: the 48-hour limit of the oldest one. certificate…: its expiry. …Refused: the last refusal. billsOpen: the oldest. batchToCheck: the last batch. */
  at?: Date;
  /** peopleNotRegistered: the person who asks is one of them. */
  you?: boolean;
}

/** What is known about one device. */
export interface DeviceFacts {
  id: string;
  name: string;
  state: DeviceState;
  certificateValidUntil: Date | null;
  waiting: number;
  oldestWaiting: Date | null;
  /** Refused by MEV-WEB, and nobody has settled them yet. */
  refused: number;
  lastRefused: Date | null;
  /** The last sale MEV-WEB answered was refused. The next ones may be too: each signature contains the previous one. */
  refusing: boolean;
}

export function deviceState(
  d: { isActive: boolean; fileNumber: string | null; authorizationCodeEnc: string | null; mevDeviceId: string | null; certificates: Array<{ type: CertificateType; validUntil: Date | null }> },
  sameEnvironment: boolean,
  now: number,
): DeviceState {
  const sev = d.certificates.find((c) => c.type === CertificateType.SEV);
  const certified = !!d.mevDeviceId && !!sev && d.certificates.some((c) => c.type === CertificateType.MEV_WEB);
  if (!d.isActive) return 'inactive';
  if (!d.fileNumber || (!certified && !d.authorizationCodeEnc)) return 'incomplete';
  if (!sameEnvironment) return 'wrongEnvironment';
  if (!certified) return 'noCertificate';
  return sev.validUntil && sev.validUntil.getTime() < now ? 'certificateExpired' : 'ready';
}

/**
 * What needs someone, most urgent first. `renewalDays`: the nightly renewal starts that long before the expiry. `lastBatch`:
 * PROVEN (« Transmission des renseignements exigés »): the errors of a batch are shown only in « Mon dossier pour les
 * entreprises »; until someone says that they looked there.
 */
export function attentionFor(devices: DeviceFacts[], people: { notRegistered: number; you: boolean }, bills: { forgotten: number; oldest: Date | null }, renewalDays: number, now: number, addressMissing = false, lastBatch?: Date): Attention[] {
  const list: Attention[] = [];
  const inUse = devices.filter((d) => d.state !== 'inactive');
  if (!inUse.length) list.push({ code: 'noDevice', level: 'warning' });
  if (inUse.some((d) => d.state === 'wrongEnvironment')) list.push({ code: 'wrongEnvironment', level: 'critical' });
  // Two nights of renewal have gone by without a new certificate.
  const late = now + Math.max(renewalDays - 2, 1) * DAY;
  for (const d of devices) {
    const device = { id: d.id, name: d.name };
    const expiry = d.certificateValidUntil ?? undefined;
    if (d.state === 'certificateExpired') list.push({ code: 'certificateExpired', level: 'critical', device, at: expiry });
    if (d.state === 'noCertificate') list.push({ code: 'certificateMissing', level: 'warning', device });
    if (d.state === 'incomplete') list.push({ code: 'deviceIncomplete', level: 'warning', device });
    if (d.state === 'ready' && expiry && expiry.getTime() < late) list.push({ code: 'certificateExpiring', level: expiry.getTime() < now + 3 * DAY ? 'critical' : 'warning', device, at: expiry });
    // Same steps as the alerts of the log: 6, 24 and 48 hours. Before that, the waiting sales go out by themselves.
    const delay = d.oldestWaiting && deadlineLevel(d.oldestWaiting, now);
    if (d.oldestWaiting && delay) {
      const limit = new Date(d.oldestWaiting.getTime() + LIMIT_MS);
      list.push({ code: limit.getTime() <= now ? 'salesOverdue' : 'salesWaiting', level: delay.severity === LogSeverity.CRITICAL ? 'critical' : 'warning', device, count: d.waiting, at: limit });
    }
    if (d.refused) list.push({ code: d.refusing ? 'lastSaleRefused' : 'salesRefused', level: d.refusing ? 'critical' : 'warning', device, count: d.refused, at: d.lastRefused ?? undefined });
  }
  if (addressMissing) list.push({ code: 'addressMissing', level: 'warning' });
  // Nobody can be registered before the first certificate: registration follows it.
  if (people.notRegistered && devices.some((d) => d.state === 'ready')) list.push({ code: 'peopleNotRegistered', level: 'warning', count: people.notRegistered, you: people.you });
  if (bills.forgotten) list.push({ code: 'billsOpen', level: 'warning', count: bills.forgotten, at: bills.oldest ?? undefined });
  if (lastBatch) list.push({ code: 'batchToCheck', level: 'warning', at: lastBatch });
  const rank = (a: Attention) => (a.level === 'critical' ? 0 : ATTENTION_CODES.length) + ATTENTION_CODES.indexOf(a.code);
  return list.sort((a, b) => rank(a) - rank(b) || (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0));
}

@Injectable()
export class MevStatusService {
  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
    private readonly mevWeb: MevWebService,
    private readonly audit: AuditLogService,
  ) {}

  async status(operatorId: string, userId?: string, now = Date.now()) {
    const [operator, devices, waiting, refused, notRegistered, bills, batch] = await Promise.all([
      this.prisma.operator.findUnique({ where: { id: operatorId }, select: { environment: true, closedAt: true, address: true, city: true, postalCode: true, batchesCheckedAt: true } }),
      this.prisma.device.findMany({
        where: { operatorId },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true, serialNumber: true, name: true, deviceType: true, isActive: true, fileNumber: true, authorizationCodeEnc: true, mevDeviceId: true, offlineMode: true, offlineSince: true, lastSyncAt: true, address: true, foodTruck: true,
          certificates: { where: { isActive: true }, orderBy: { createdAt: 'desc' }, select: { type: true, validUntil: true } },
        },
      }),
      this.prisma.transaction.groupBy({ by: ['deviceId'], where: { operatorId, mevStatus: { in: WAITING } }, _count: { _all: true }, _min: { createdAt: true } }),
      this.prisma.transaction.groupBy({ by: ['deviceId'], where: { operatorId, ...TO_SETTLE }, _count: { _all: true }, _max: { createdAt: true } }),
      this.prisma.sEVUser.findMany({ where: { operatorId, isActive: true, role: { not: UserRole.SYSTEM }, mevRegisteredAt: null }, select: { id: true } }),
      this.prisma.transaction.aggregate({ where: { operatorId, awaitsClosing: true, createdAt: { lt: new Date(now - BILL_HOURS * 3_600_000) } }, _count: { _all: true }, _min: { createdAt: true } }),
      this.prisma.auditLog.findFirst({ where: { operatorId, eventType: AuditEventType.BATCH_SUBMITTED, metadata: { path: ['sent'], gt: 1 } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    if (!operator) throw new NotFoundException('Operator not found');
    const refusing = new Set(
      (await Promise.all(refused.map((r) => this.prisma.transaction.findFirst({ where: { deviceId: r.deviceId, mevStatus: { in: [MevStatus.ACCEPTED, MevStatus.REJECTED] } }, orderBy: { deviceSeq: 'desc' }, select: { deviceId: true, mevStatus: true } }))))
        .filter((t) => t?.mevStatus === MevStatus.REJECTED)
        .map((t) => t?.deviceId),
    );
    const facts = devices.map((d): DeviceFacts => {
      const w = waiting.find((x) => x.deviceId === d.id);
      const r = refused.find((x) => x.deviceId === d.id);
      return {
        id: d.id,
        name: d.name ?? d.serialNumber,
        state: deviceState(d, operator.environment === this.cfg.mevEnvironment, now),
        certificateValidUntil: d.certificates.find((c) => c.type === CertificateType.SEV)?.validUntil ?? null,
        waiting: w?._count._all ?? 0,
        oldestWaiting: w?._min.createdAt ?? null,
        refused: r?._count._all ?? 0,
        lastRefused: r?._max.createdAt ?? null,
        refusing: refusing.has(d.id),
      };
    });
    /** The invoices of these devices say the address of the business (receipts/establishment.ts), and it is not complete. */
    const addressMissing = !isComplete(operator) && devices.some((d) => d.isActive && !d.foodTruck && !d.address);
    const lastBatch = batch && !(operator.batchesCheckedAt && operator.batchesCheckedAt >= batch.createdAt) ? batch.createdAt : undefined;
    const oldest = facts.map((f) => f.oldestWaiting?.getTime()).filter((t): t is number => t !== undefined).sort((a, b) => a - b)[0];
    return {
      environment: this.cfg.mevEnvironment,
      certified: this.cfg.certified,
      closed: !!operator.closedAt,
      /** A closed business keeps its devices, without certificates: nothing is left to do. */
      attention: operator.closedAt ? [] : attentionFor(facts, { notRegistered: notRegistered.length, you: notRegistered.some((p) => p.id === userId) }, { forgotten: bills._count._all, oldest: bills._min.createdAt }, this.cfg.certRenewalDays, now, addressMissing, lastBatch),
      waiting: { count: facts.reduce((n, f) => n + f.waiting, 0), deadline: oldest === undefined ? null : new Date(oldest + LIMIT_MS) },
      // Never the file number nor the authorization code: only whether something is missing (state).
      devices: devices.map((d, i) => ({
        id: d.id, name: facts[i].name, serialNumber: d.serialNumber, deviceType: d.deviceType, mevDeviceId: d.mevDeviceId,
        state: facts[i].state, certificateValidUntil: facts[i].certificateValidUntil, waiting: facts[i].waiting,
        offlineMode: d.offlineMode, offlineSince: d.offlineSince, lastSyncAt: d.lastSyncAt,
      })),
      ...this.mevWeb.reachability(),
    };
  }

  /** Someone looked for the errors of every batch up to `at`, the last one they were shown: a later one is still to check. */
  async batchesChecked(user: AuthUser, at: Date): Promise<void> {
    if (!(at.getTime() <= Date.now())) throw new BadRequestException('at must not be in the future');
    const { count } = await this.prisma.operator.updateMany({ where: { id: user.operatorId, OR: [{ batchesCheckedAt: null }, { batchesCheckedAt: { lt: at } }] }, data: { batchesCheckedAt: at } });
    if (count) await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, userId: user.sub, entityId: user.operatorId, entityType: 'Operator', description: `errors of the batches looked for in « Mon dossier pour les entreprises », up to ${at.toISOString()}`, metadata: { action: 'batchesChecked' satisfies AuditAction } });
  }
}

export class BatchesCheckedDto {
  @IsISO8601({ strict: true }, { message: 'at must be a date and time (ISO 8601)' })
  at!: string;
}

@Controller('operators/mev-status')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MevStatusController {
  constructor(private readonly mev: MevStatusService) {}

  @Get()
  status(@CurrentUser() u: AuthUser) {
    return this.mev.status(u.operatorId, u.sub);
  }

  /** « Mon dossier » is the manager's: nobody else can look there. */
  @Post('batches-checked')
  @HttpCode(204)
  @Roles(...MANAGERS)
  batchesChecked(@CurrentUser() u: AuthUser, @Body() b: BatchesCheckedDto) {
    return this.mev.batchesChecked(u, new Date(b.at));
  }
}
