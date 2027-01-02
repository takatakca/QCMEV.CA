/**
 * Certificate lifecycle, end to end, on the official layer:
 *   CRT (AJO for a device's first certificate, REM to replace a current one) → both certificates stored →
 *   every SEV user registered again on that device (UTL AJO), so the device can sign at once.
 *
 * Nightly renewal (03:00 America/Montreal): every active SEV certificate expiring within CERT_RENEWAL_DAYS (default 30)
 * is renewed on its own device with CRT REM, signed with the certificate being replaced, so renewal never leaves the
 * device without a working certificate and the device keeps its IDAPPRL and signature chain. One failure never blocks
 * the others; each failure is audited (CRITICAL when the certificate has already expired) and retried the next night.
 *
 * Sales first. A sale is signed by the certificate of its moment, and each signature contains the previous one: a sale
 * sent after its certificate was replaced may be refused, and then every later sale of the device with it (what our
 * simulator does; what MEV-WEB does is not documented, SW-73). So before a renewal the waiting sales are sent, and
 * while it runs no sale is signed (certificate-lock.ts). When some cannot be sent, the renewal is put off, unless the
 * certificate has expired or will before the next night: a device without a valid certificate cannot invoice at all.
 *
 * SPEC: the renewal call (REM + noSerie) and how long before expiry Revenu Québec accepts it wait for SW-73.
 */
import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AuditEventType, LogSeverity } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { safeErrorMessage } from '../common/redact';
import { TIME_ZONE } from '../common/time';
import { AuditLogService } from '../logging/audit-log.service';
import { OperatorsService } from '../operators/operators';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionsService } from '../transactions/transactions.service';
import { REPLACEMENT_TRANSACTION, lockForReplacement } from './certificate-lock';
import { CertificateIssued, CertificatesService } from './certificates.service';

export type CertificateReason = 'MANUAL' | 'RENEWAL';

export interface CertificateRequestResult extends CertificateIssued {
  reason: CertificateReason;
  usersRegistered: number;
  usersFailed: number;
}

export interface RenewalRun {
  renewed: Array<{ operatorId: string; deviceId: string; validUntil: Date }>;
  failed: Array<{ operatorId: string; deviceId: string; error: string }>;
  /** Put off until the sales signed with the current certificate have been sent. */
  postponed: Array<{ operatorId: string; deviceId: string; waitingTransactions: number }>;
}

/** The nightly job runs again in 24 hours: a certificate still valid then can wait for the sales it signed. */
const CAN_WAIT_MS = 25 * 3_600_000;

/** 409: sales signed with the current certificate could not be sent, and the certificate can wait for them. */
export class WaitingSalesError extends ConflictException {
  constructor(readonly waitingTransactions: number, validUntil: Date) {
    super({
      statusCode: 409,
      error: 'waiting_transactions',
      message: `${waitingTransactions} sale(s) signed with this certificate could not be sent to MEV-WEB yet: it is renewed after them (valid until ${validUntil.toISOString()})`,
      waitingTransactions,
    });
  }
}

@Injectable()
export class CertificateLifecycleService {
  private readonly logger = new Logger('CertificateLifecycle');
  private renewalRunning = false;
  private lastTurn: Promise<unknown> = Promise.resolve();

  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
    private readonly certificates: CertificatesService,
    private readonly operators: OperatorsService,
    private readonly transactions: TransactionsService,
    private readonly audit: AuditLogService,
  ) {}

  get renewalWindowDays(): number {
    return this.cfg.certRenewalDays;
  }

  /**
   * Certificate for one device of the operator: AJO when it has none, REM when it already has an active one.
   * Identity values (NEQ, tax numbers, file number, authorization code) always come from the database, never from a body.
   */
  async requestCertificate(operatorId: string, deviceId: string, reason: CertificateReason = 'MANUAL', nickname?: string): Promise<CertificateRequestResult> {
    const device = await this.prisma.device.findFirst({ where: { id: deviceId, operatorId }, select: { id: true } });
    if (!device) throw new NotFoundException('Device not found');
    const issued = await this.inTurn(async () =>
      (await this.certificates.hasActiveCertificate(deviceId))
        ? this.renewAfterSales(operatorId, deviceId, nickname)
        : this.certificates.requestCertificate(operatorId, deviceId, nickname),
    );
    // Users created before the certificate existed (e.g. the first admin) are registered now.
    const users = await this.operators.syncUsersToDevice(operatorId, deviceId);
    return {
      ...issued,
      reason,
      usersRegistered: users.filter((u) => u.ok).length,
      usersFailed: users.filter((u) => !u.ok).length,
    };
  }

  /**
   * One certificate at a time in this process. A replacement holds a database connection (its lock) while it works with
   * others: a few at the same moment would take them all, and every one of them would fail.
   */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.lastTurn.then(work);
    this.lastTurn = turn.catch(() => undefined);
    return turn;
  }

  /** CRT REM, once the sales signed with the current certificate have been sent. See the rules at the top. */
  private async renewAfterSales(operatorId: string, deviceId: string, nickname?: string): Promise<CertificateIssued> {
    const left = await this.sendWaitingSales(deviceId); // before the lock: a slow MEV-WEB does not hold up the next sales
    return this.prisma.$transaction(async (tx) => {
      await lockForReplacement(tx, deviceId);
      // Those signed since then. When MEV-WEB has just failed to take the others, it is not asked again here.
      const waiting = left ? await this.certificates.waitingSales(deviceId) : await this.sendWaitingSales(deviceId);
      if (waiting) {
        await this.audit.log({
          operatorId,
          eventType: AuditEventType.MEV_ERROR,
          severity: LogSeverity.CRITICAL,
          deviceId,
          entityType: 'Certificate',
          description: `certificate replaced while ${waiting} sale(s) signed with it still wait to be sent: it has expired or is about to, and no invoice can be produced without it. Check these sales`,
          metadata: { waitingTransactions: waiting },
        });
      }
      return this.certificates.renewCertificate(operatorId, deviceId, nickname);
    }, REPLACEMENT_TRANSACTION);
  }

  /** How many are left: 0, or the certificate cannot wait for them. When it can, the renewal stops here. */
  private async sendWaitingSales(deviceId: string): Promise<number> {
    if (!(await this.certificates.waitingSales(deviceId))) return 0;
    await this.transactions.submitDevice(deviceId).catch((e: unknown) => this.logger.warn(`device ${deviceId}: waiting sales not sent before the renewal: ${safeErrorMessage(e)}`));
    const waiting = await this.certificates.waitingSales(deviceId);
    const { certificateValidUntil: until } = await this.certificates.readiness(deviceId);
    if (waiting && until && until.getTime() > Date.now() + CAN_WAIT_MS) throw new WaitingSalesError(waiting, until);
    return waiting;
  }

  /** Renews now (REM) the given device, or every certified device of the operator. */
  async renewForOperator(operatorId: string, deviceId?: string): Promise<RenewalRun> {
    const certs = await this.certificates.activeForOperator(operatorId);
    const targets = certs.filter((c) => c.deviceId && (!deviceId || c.deviceId === deviceId));
    if (deviceId && !targets.length) throw new NotFoundException('No active certificate on this device');
    return this.renewAll(targets.map((c) => ({ operatorId, deviceId: c.deviceId as string, validUntil: c.validUntil })));
  }

  /** Nightly job. Also callable directly (tests, manual run). */
  @Cron('0 3 * * *', { name: 'certificate-renewal', timeZone: TIME_ZONE })
  async renewExpiringCertificates(): Promise<RenewalRun> {
    if (this.renewalRunning) {
      this.logger.warn('certificate renewal already running: skipped');
      return { renewed: [], failed: [], postponed: [] };
    }
    this.renewalRunning = true;
    try {
      const expiring = await this.certificates.expiring(null, this.renewalWindowDays);
      if (expiring.length) this.logger.log(`certificate renewal: ${expiring.length} certificate(s) within ${this.renewalWindowDays} days of expiry`);
      return await this.renewAll(expiring.map((c) => ({ operatorId: c.operatorId, deviceId: c.deviceId as string, validUntil: c.validUntil })));
    } finally {
      this.renewalRunning = false;
    }
  }

  private async renewAll(targets: Array<{ operatorId: string; deviceId: string; validUntil: Date | null }>): Promise<RenewalRun> {
    const run: RenewalRun = { renewed: [], failed: [], postponed: [] };
    for (const t of targets) {
      const expired = !!t.validUntil && t.validUntil.getTime() <= Date.now();
      try {
        const r = await this.requestCertificate(t.operatorId, t.deviceId, 'RENEWAL');
        run.renewed.push({ operatorId: t.operatorId, deviceId: t.deviceId, validUntil: r.validUntil });
      } catch (e) {
        if (e instanceof WaitingSalesError) {
          run.postponed.push({ operatorId: t.operatorId, deviceId: t.deviceId, waitingTransactions: e.waitingTransactions });
          await this.audit.log({
            operatorId: t.operatorId,
            eventType: AuditEventType.MEV_ERROR,
            severity: LogSeverity.WARNING,
            deviceId: t.deviceId,
            entityType: 'Certificate',
            description: `certificate renewal put off: ${e.waitingTransactions} sale(s) signed with it still wait to be sent`,
            metadata: { waitingTransactions: e.waitingTransactions, validUntil: t.validUntil?.toISOString() ?? null },
          });
          continue;
        }
        const error = safeErrorMessage(e);
        run.failed.push({ operatorId: t.operatorId, deviceId: t.deviceId, error });
        this.logger.error(`certificate renewal failed for device ${t.deviceId}: ${error}`);
        await this.audit.log({
          operatorId: t.operatorId,
          eventType: AuditEventType.MEV_ERROR,
          severity: expired ? LogSeverity.CRITICAL : LogSeverity.ERROR,
          deviceId: t.deviceId,
          entityType: 'Certificate',
          description: `certificate renewal (CRT REM) failed${expired ? ': CERTIFICATE EXPIRED' : ''}: ${error}`,
          metadata: { validUntil: t.validUntil?.toISOString() ?? null },
        });
      }
    }
    return run;
  }
}
