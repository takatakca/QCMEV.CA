/**
 * Audit trail (who did what, when). Metadata is redacted before it is written. Name people by id (userId, entityId),
 * never in `description`: the trail outlives the accounts. Reading it: audit-trail.ts.
 */
import { Injectable, Logger } from '@nestjs/common';
import { AuditEventType, LogSeverity, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { redact, safeErrorMessage } from '../common/redact';

/** What was done to an account, as `metadata.action`: the only part of `metadata` that the trail returns (to be translated). */
export const AUDIT_ACTIONS = [
  'leftUnpaid', 'saleAbandoned', 'billCancelled', 'billReduced', // left without paying; an entry given up; a bill cancelled, or revised for less (transactions/bills.ts)
  'billSplit', // an addition shared between customers who pay apart (transactions/split.ts)
  'billsGrouped', 'itemsMoved', // additions made one, or items that go from one to another (transactions/group.ts)
  'refusedRedone', 'refusedReceived', 'refusedReentered', 'refusedNothingToSend', // what became of a sale that MEV-WEB refused (transactions/refused.ts)
  'batchesChecked', // the errors of the batches were looked for in « Mon dossier pour les entreprises » (operators/mev-status.ts)
  'stationAdded', 'stationRemoved', 'pinChosen', 'pinRemoved', // browsers that several people share, and their PINs (auth/stations.ts)
  'twoStepsOn', 'twoStepsOff', 'recoveryCodesRenewed', 'recoveryCodeUsed', // two-step sign-in (auth/two-steps.ts)
  'created', 'role', 'passwordReset', 'passwordChanged', 'accessRemoved', 'accessGivenBack', 'closed',
  'mevRegistered', 'mevRemoved', 'mevChecked', 'mevFailed', // what MEV-WEB was told about a person (UTL), on the system's own initiative
  'businessCreated', 'businessClosed', 'businessReopened',
  'salesExported', // a file of sales left the system (sales.ts)
  'printedAgain', // the same invoice printed twice, after a printer problem (transactions.service.ts)
  'sentAgain', // the same electronic invoice sent twice: it had not reached the customer
  'menuChanged', // items added, changed or removed, with their price (menu/menu.ts)
  'registerClosed', 'registerRecounted', // a drawer counted, or counted again, with the two amounts (closings/closings.ts)
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditLogEntry {
  operatorId?: string | null;
  eventType: AuditEventType;
  severity?: LogSeverity;
  userId?: string | null;
  deviceId?: string | null;
  entityId?: string | null;
  entityType?: string | null;
  description: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

@Injectable()
export class AuditLogService {
  private readonly logger = new Logger('Audit');

  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditLogEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          operatorId: entry.operatorId ?? null,
          eventType: entry.eventType,
          severity: entry.severity ?? LogSeverity.INFO,
          userId: entry.userId ?? null,
          deviceId: entry.deviceId ?? null,
          entityId: entry.entityId ?? null,
          entityType: entry.entityType ?? null,
          description: redact(entry.description),
          metadata: entry.metadata ? (redact(entry.metadata) as Prisma.InputJsonValue) : undefined,
          ipAddress: entry.ipAddress ?? null,
        },
      });
      if (entry.severity === LogSeverity.CRITICAL || entry.severity === LogSeverity.ERROR) {
        this.logger.warn(`${entry.eventType}: ${redact(entry.description)}`);
      }
    } catch (err) {
      this.logger.error(`audit write failed: ${safeErrorMessage(err)}`);
    }
  }
}
