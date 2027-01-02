/**
 * Loi 25 (Loi sur la protection des renseignements personnels dans le secteur privé, RLRQ c. P-39.1), self-service:
 *
 *  - GET /api/privacy/export: droit d'accès et de portabilité (art. 27): the signed-in person downloads the personal
 *    information QCMEV holds about them « dans un format technologique structuré et couramment utilisé » (JSON).
 *    Everyone gets their own account and their own activity trail. A manager or an admin also gets the business
 *    contact details given at sign-up, the staff accounts and the devices of their own operator.
 *  - PUT /api/privacy/me: droit de rectification (art. 28): the signed-in person corrects their own first and last name.
 *    The nomUtil registered with MEV-WEB (mevUserName) is NOT changed here: it lives in Revenu Québec's records and
 *    follows the UTL rules (operators.ts).
 *
 * Never exported, whoever asks: password and PIN hashes, private keys, authorization codes, file numbers, NEQ / GST / QST
 * numbers (the API never returns identity values: operators.ts), other operators' data. Sales are tax records of the
 * business and stay where they are (Transactions, Reports); the export only counts them. The closings of a register that the
 * person counted are in it: they say how right that person was.
 * Every export and every correction is written to the audit trail. No new audit event type (no migration): they are
 * SETTINGS_CHANGED entries with entityType PrivacyExport / PrivacyRectification.
 */
import { BadRequestException, Body, Controller, Get, Header, Injectable, NotFoundException, Put, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuditEventType, UserRole } from '@prisma/client';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { AllowedWhenClosed, AuthUser, CurrentUser, JwtAuthGuard } from '../auth/auth';
import { AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';

export const PRIVACY_EXPORT_FORMAT = 'qcmev-renseignements-personnels';
export const PRIVACY_EXPORT_VERSION = 1;
/** How many of the person's own audit entries, and register closings, are exported (newest first). */
export const PRIVACY_EXPORT_ACTIVITY_LIMIT = 1000;
/** An export reads several tables: 6 a minute per IP is plenty for a person and useless for scraping. */
export const PRIVACY_EXPORT_THROTTLE = { medium: { limit: 6, ttl: 60_000 } };

const NEVER_EXPORTED = [
  'mot de passe, NIP et codes de secours (gardés seulement sous forme de hachage irréversible)',
  'clé de la vérification en deux étapes (chiffrée)',
  "clés privées et codes d'autorisation de Revenu Québec (chiffrés, jamais retournés par l'API)",
  "NEQ, numéros de TPS et de TVQ, numéros de dossier (enregistrés, jamais retournés par l'API : écrire au responsable)",
  'contenu des factures (documents fiscaux de l\'entreprise : pages Transactions et Rapports)',
];

export class RectifyMeDto {
  @IsOptional() @IsString() @MaxLength(100)
  firstName?: string;

  @IsOptional() @IsString() @MaxLength(100)
  lastName?: string;
}

const ACCOUNT_FIELDS = {
  id: true, username: true, firstName: true, lastName: true, role: true, mevUserName: true, mevRegisteredAt: true,
  isActive: true, lastLoginAt: true, twoStepSince: true, createdAt: true, updatedAt: true,
} as const;

@Injectable()
export class PrivacyService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditLogService) {}

  async export(user: AuthUser) {
    const account = await this.prisma.sEVUser.findFirst({ where: { id: user.sub, operatorId: user.operatorId }, select: ACCOUNT_FIELDS });
    if (!account) throw new NotFoundException('User not found');
    const manager = user.role === UserRole.ADMIN || user.role === UserRole.MANAGER;
    const [activity, salesCount, closings] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { operatorId: user.operatorId, userId: user.sub },
        orderBy: { createdAt: 'desc' },
        take: PRIVACY_EXPORT_ACTIVITY_LIMIT,
        select: { createdAt: true, eventType: true, severity: true, description: true },
      }),
      this.prisma.transaction.count({ where: { operatorId: user.operatorId, userId: user.sub } }),
      this.prisma.registerClosing.findMany({
        where: { operatorId: user.operatorId, userId: user.sub },
        orderBy: { closedAt: 'desc' },
        take: PRIVACY_EXPORT_ACTIVITY_LIMIT,
        select: { closedAt: true, device: { select: { name: true, serialNumber: true } }, number: true, floatCents: true, paidOutCents: true, expectedCents: true, countedCents: true, leftCents: true, note: true, recountedAt: true, firstCountedCents: true },
      }),
    ]);
    const business = manager
      ? await this.prisma.operator.findUnique({
          where: { id: user.operatorId },
          select: { id: true, name: true, sector: true, address: true, city: true, province: true, postalCode: true, addressUtc: true, phone: true, email: true, environment: true, createdAt: true, updatedAt: true },
        })
      : null;
    const [staff, devices] = manager
      ? await Promise.all([
          this.prisma.sEVUser.findMany({ where: { operatorId: user.operatorId }, select: { ...ACCOUNT_FIELDS, externalId: true }, orderBy: { createdAt: 'asc' } }),
          this.prisma.device.findMany({
            where: { operatorId: user.operatorId },
            select: { id: true, name: true, serialNumber: true, deviceType: true, model: true, firmwareVersion: true, description: true, isActive: true, createdAt: true, updatedAt: true },
            orderBy: { createdAt: 'asc' },
          }),
        ])
      : [null, null];
    await this.audit.log({
      operatorId: user.operatorId,
      eventType: AuditEventType.SETTINGS_CHANGED,
      userId: user.sub,
      entityId: user.sub,
      entityType: 'PrivacyExport',
      description: `Loi 25: personal information exported by its owner (${manager ? 'account, business, staff, devices' : 'account'})`,
    });
    return {
      format: PRIVACY_EXPORT_FORMAT,
      version: PRIVACY_EXPORT_VERSION,
      generatedAt: new Date().toISOString(),
      legalBasis: 'Loi sur la protection des renseignements personnels dans le secteur privé (RLRQ, c. P-39.1), art. 27',
      policy: '/confidentialite',
      scope: manager ? 'account+business' : 'account',
      account,
      activity: { count: activity.length, truncatedAt: PRIVACY_EXPORT_ACTIVITY_LIMIT, entries: activity },
      sales: { recordedUnderThisAccount: salesCount },
      registerClosings: { count: closings.length, truncatedAt: PRIVACY_EXPORT_ACTIVITY_LIMIT, entries: closings },
      ...(manager ? { business, staff, devices } : {}),
      notIncluded: NEVER_EXPORTED,
    };
  }

  async rectify(user: AuthUser, body: RectifyMeDto) {
    const data: { firstName?: string; lastName?: string } = {};
    if (typeof body?.firstName === 'string') {
      const v = body.firstName.trim();
      if (!v) throw new BadRequestException('firstName cannot be empty');
      data.firstName = v;
    }
    if (typeof body?.lastName === 'string') data.lastName = body.lastName.trim();
    if (!Object.keys(data).length) throw new BadRequestException('Nothing to correct: send firstName and/or lastName');
    const current = await this.prisma.sEVUser.findFirst({ where: { id: user.sub, operatorId: user.operatorId }, select: { id: true } });
    if (!current) throw new NotFoundException('User not found');
    const account = await this.prisma.sEVUser.update({ where: { id: current.id }, data, select: ACCOUNT_FIELDS });
    await this.audit.log({
      operatorId: user.operatorId,
      eventType: AuditEventType.SETTINGS_CHANGED,
      userId: user.sub,
      entityId: user.sub,
      entityType: 'PrivacyRectification',
      // Field names only: the audit trail must not become a second copy of the corrected values.
      description: `Loi 25: own account corrected by its owner: ${Object.keys(data).join(', ')}`,
    });
    return account;
  }
}

@Controller('privacy')
@UseGuards(JwtAuthGuard)
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('export')
  @Throttle(PRIVACY_EXPORT_THROTTLE)
  @Header('Cache-Control', 'no-store')
  async export(@CurrentUser() u: AuthUser, @Res({ passthrough: true }) res?: Response) {
    const data = await this.privacy.export(u);
    res?.setHeader('Content-Disposition', `attachment; filename="qcmev-mes-renseignements-${data.generatedAt.slice(0, 10)}.json"`);
    return data;
  }

  /** Open when the business account is closed too: the information is still held, so the right to correct it remains. */
  @Put('me')
  @AllowedWhenClosed()
  @Header('Cache-Control', 'no-store')
  rectify(@CurrentUser() u: AuthUser, @Body() body: RectifyMeDto) {
    return this.privacy.rectify(u, body ?? {});
  }
}
