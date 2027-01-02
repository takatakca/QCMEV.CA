/**
 * Retention of personal information (Loi 25): what may be erased, and when.
 *
 * NO DURATION IS CHOSEN HERE. How long a closed account and the access log are kept is the owner's decision (questions Q-5
 * and Q-6 of the Loi 25 file). Without a duration, a category is counted and nothing in it is ever due. There is no
 * default, no environment variable and no scheduled job: only cli/retention.ts calls this, with durations typed in full.
 *
 *  - closedAccountMonths: counted from the closure of the staff account, or of the whole business if that came first.
 *      Staff account: name, username, password hash, integration link and last sign-in are erased, the row stays (sales
 *      point to it). The nomUtil stays when a tax record carries it (a sale or a user report): that record was sent to
 *      Revenu Québec under that name. Otherwise it is erased from the account as well.
 *      Closed business: its phone and email. Its name, address, NEQ and tax numbers are on the invoices: they stay.
 *  - accessLogMonths: audit entries about sign-ins and accounts (isAccessEntry). Every other entry documents a sale, a
 *      certificate or a transmission and is never touched.
 * Never touched, whatever the durations: sales, reports, certificates, devices, and the exchanges with MEV-WEB
 * (MevRequestLog), which keep the registered name of everyone who was registered there, even without a single sale.
 *
 * "Erased" is the word on purpose: this removes the identifying fields. It does not claim to be an « anonymisation »
 * within the meaning of Québec's regulation, which has its own conditions.
 */
import { AuditEventType, LogSeverity, Prisma, PrismaClient, UserRole } from '@prisma/client';
import { NO_PIN } from '../auth/pin';
import { NO_TWO_STEPS } from '../auth/two-steps';

export interface RetentionPolicy {
  closedAccountMonths?: number;
  accessLogMonths?: number;
}

/** Every audit event type, classified. A new one does not compile until someone decides where it belongs. */
export const AUDIT_CLASS: Record<AuditEventType, 'access' | 'account' | 'record'> = {
  AUTH_LOGIN: 'access',
  AUTH_LOGIN_FAILED: 'access',
  // Settings of the business or of a device are records; those about an account are not (ACCOUNT_ENTITIES).
  SETTINGS_CHANGED: 'account',
  USER_REGISTERED: 'record', // who was registered with MEV-WEB, and when
  TRANSACTION_CREATED: 'record',
  TRANSACTION_MODIFIED: 'record',
  TRANSACTION_CREDITED: 'record',
  TRANSACTION_REPRINTED: 'record',
  CERTIFICATE_REQUESTED: 'record',
  CERTIFICATE_RECEIVED: 'record',
  CERTIFICATE_REVOKED: 'record',
  USER_REPORT_GENERATED: 'record',
  OFFLINE_MODE_ACTIVATED: 'record',
  OFFLINE_MODE_DEACTIVATED: 'record',
  OFFLINE_DEADLINE_WARNING: 'record',
  BATCH_SUBMITTED: 'record',
  MEV_ERROR: 'record',
  INTEGRATION_SALE: 'record',
  INTEGRATION_REJECTED: 'record',
  SYSTEM_ERROR: 'record',
};
/** SETTINGS_CHANGED entries about an account: team.ts, closure.ts, auth.ts, and the Loi 25 self-service (privacy.ts). */
export const ACCOUNT_ENTITIES = ['SEVUser', 'PrivacyExport', 'PrivacyRectification'];

const typesOf = (c: 'access' | 'account') => (Object.keys(AUDIT_CLASS) as AuditEventType[]).filter((t) => AUDIT_CLASS[t] === c);
const ACCESS_LOG: Prisma.AuditLogWhereInput = { OR: [{ eventType: { in: typesOf('access') } }, { eventType: { in: typesOf('account') }, entityType: { in: ACCOUNT_ENTITIES } }] };

export const MAX_MONTHS = 600;
export function assertPolicy(p: RetentionPolicy): void {
  for (const [name, v] of Object.entries(p)) {
    if (v !== undefined && (!Number.isInteger(v) || v < 1 || v > MAX_MONTHS)) throw new Error(`${name} must be a whole number of months, from 1 to ${MAX_MONTHS}`);
  }
}

/** The same day `months` earlier (UTC), or the last day of a shorter month: something is never due before its time. */
export function monthsBefore(at: Date, months: number): Date {
  const d = new Date(at.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/** What replaces the username: unique, and it names nobody. */
export const erasedUsername = (id: string) => `efface-${id}`;

const closedStaff: Prisma.SEVUserWhereInput = { role: { not: UserRole.SYSTEM }, erasedAt: null, OR: [{ closedAt: { not: null } }, { operator: { closedAt: { not: null } } }] };
const dueStaff = (cutoff: Date): Prisma.SEVUserWhereInput => ({ role: { not: UserRole.SYSTEM }, erasedAt: null, OR: [{ closedAt: { lte: cutoff } }, { operator: { closedAt: { lte: cutoff } } }] });
/** An open business can still tell MEV-WEB that the person is gone (UTL SUP still due: operators.ts), and needs the nomUtil for that: the identity waits. */
const waitsForMev: Prisma.SEVUserWhereInput = { mevUserId: { not: null }, operator: { closedAt: null } };
const dueContacts = (cutoff: Date): Prisma.OperatorWhereInput => ({ closedAt: { lte: cutoff }, contactErasedAt: null });

export interface RetentionPlan {
  at: string;
  policy: { closedAccountMonths: number | null; accessLogMonths: number | null };
  /** What exists today, whatever the durations. */
  inventory: { closedBusinesses: number; closedStaffAccounts: number; oldestClosure: string | null; erasedStaffAccounts: number; accessLogEntries: number; oldestAccessLogEntry: string | null };
  /** What the durations given make due now. null: no duration, so nothing is due. */
  due: {
    staffAccounts: { erase: number; waitingForMevRemoval: number } | null;
    businessContacts: { erase: number } | null;
    accessLogEntries: { delete: number } | null;
  };
}

export async function planRetention(prisma: PrismaClient, policy: RetentionPolicy, now = new Date()): Promise<RetentionPlan> {
  assertPolicy(policy);
  const accounts = policy.closedAccountMonths ? monthsBefore(now, policy.closedAccountMonths) : null;
  const log = policy.accessLogMonths ? monthsBefore(now, policy.accessLogMonths) : null;
  const [closedBusinesses, closedStaffAccounts, firstStaff, firstBusiness, erasedStaffAccounts, accessLogEntries, firstEntry] = await Promise.all([
    prisma.operator.count({ where: { closedAt: { not: null } } }),
    prisma.sEVUser.count({ where: closedStaff }),
    prisma.sEVUser.aggregate({ where: { erasedAt: null }, _min: { closedAt: true } }),
    prisma.operator.aggregate({ where: { contactErasedAt: null }, _min: { closedAt: true } }),
    prisma.sEVUser.count({ where: { erasedAt: { not: null } } }),
    prisma.auditLog.count({ where: ACCESS_LOG }),
    prisma.auditLog.aggregate({ where: ACCESS_LOG, _min: { createdAt: true } }),
  ]);
  const closures = [firstStaff._min.closedAt, firstBusiness._min.closedAt].filter((d): d is Date => !!d).map((d) => d.getTime());
  return {
    at: now.toISOString(),
    policy: { closedAccountMonths: policy.closedAccountMonths ?? null, accessLogMonths: policy.accessLogMonths ?? null },
    inventory: {
      closedBusinesses,
      closedStaffAccounts,
      oldestClosure: closures.length ? new Date(Math.min(...closures)).toISOString() : null,
      erasedStaffAccounts,
      accessLogEntries,
      oldestAccessLogEntry: firstEntry._min.createdAt?.toISOString() ?? null,
    },
    due: {
      staffAccounts: accounts
        ? {
            erase: await prisma.sEVUser.count({ where: { AND: [dueStaff(accounts), { NOT: waitsForMev }] } }),
            waitingForMevRemoval: await prisma.sEVUser.count({ where: { AND: [dueStaff(accounts), waitsForMev] } }),
          }
        : null,
      businessContacts: accounts ? { erase: await prisma.operator.count({ where: dueContacts(accounts) }) } : null,
      accessLogEntries: log ? { delete: await prisma.auditLog.count({ where: { AND: [ACCESS_LOG, { createdAt: { lte: log } }] } }) } : null,
    },
  };
}

export interface RetentionResult {
  staffAccountsErased: number;
  /** Among them, those whose nomUtil stays because a tax record carries it. */
  nomUtilKeptForTaxRecords: number;
  businessContactsErased: number;
  accessLogEntriesDeleted: number;
}

const BATCH = 1_000;

/** Erases what is due. Safe to run again, and to interrupt: each account is done whole or not at all. */
export async function applyRetention(prisma: PrismaClient, policy: RetentionPolicy, now = new Date()): Promise<RetentionResult> {
  assertPolicy(policy);
  if (!policy.closedAccountMonths && !policy.accessLogMonths) throw new Error('no duration given: nothing can be erased');
  const result: RetentionResult = { staffAccountsErased: 0, nomUtilKeptForTaxRecords: 0, businessContactsErased: 0, accessLogEntriesDeleted: 0 };

  if (policy.closedAccountMonths) {
    const cutoff = monthsBefore(now, policy.closedAccountMonths);
    const where: Prisma.SEVUserWhereInput = { AND: [dueStaff(cutoff), { NOT: waitsForMev }] };
    for (const { id, operatorId } of await prisma.sEVUser.findMany({ where, select: { id: true, operatorId: true } })) {
      const kept = await prisma.$transaction(async (tx) => {
        // Same lock as a reactivation or a reopening: what was reopened meanwhile is no longer due.
        await tx.$queryRaw`SELECT id FROM "Operator" WHERE id = ${operatorId} FOR NO KEY UPDATE`;
        const user = await tx.sEVUser.findFirst({ where: { AND: [{ id }, where] }, select: { id: true } });
        if (!user) return null;
        const onRecord = (await tx.transaction.count({ where: { userId: id } })) > 0 || (await tx.userReport.count({ where: { userId: id } })) > 0;
        await tx.sEVUser.update({
          where: { id },
          data: {
            username: erasedUsername(id), firstName: '', lastName: '', passwordHash: null, ...NO_PIN, ...NO_TWO_STEPS, externalId: null, lastLoginAt: null,
            isActive: false, mustChangePassword: false, mevRegisteredAt: null, mevUserId: null, erasedAt: now,
            ...(onRecord ? {} : { mevUserName: null }),
          },
        });
        return onRecord;
      });
      if (kept === null) continue;
      result.staffAccountsErased += 1;
      if (kept) result.nomUtilKeptForTaxRecords += 1;
    }
    result.businessContactsErased = (await prisma.operator.updateMany({ where: dueContacts(cutoff), data: { phone: null, email: null, contactErasedAt: now } })).count;
  }

  if (policy.accessLogMonths) {
    const where: Prisma.AuditLogWhereInput = { AND: [ACCESS_LOG, { createdAt: { lte: monthsBefore(now, policy.accessLogMonths) } }] };
    for (;;) {
      const ids = (await prisma.auditLog.findMany({ where, select: { id: true }, take: BATCH })).map((r) => r.id);
      if (!ids.length) break;
      result.accessLogEntriesDeleted += (await prisma.auditLog.deleteMany({ where: { id: { in: ids } } })).count;
    }
  }

  await prisma.auditLog.create({
    data: {
      eventType: AuditEventType.SETTINGS_CHANGED,
      severity: LogSeverity.WARNING,
      entityType: 'Retention',
      description: 'retention applied',
      metadata: { closedAccountMonths: policy.closedAccountMonths ?? null, accessLogMonths: policy.accessLogMonths ?? null, ...result },
    },
  });
  return result;
}
