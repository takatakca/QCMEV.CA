/**
 * Between a sale and the replacement of its device's certificate, across connections: a sale is signed while the
 * certificate cannot change, and the certificate is replaced while no sale is being signed.
 *
 *  - Sales share the lock: they never wait for each other here. A sale that finds a replacement in progress does not wait
 *    inside its transaction (it would hold a connection that the replacement may need): it lets go and tries again
 *    (TransactionsService.issue).
 *  - A replacement, or a deactivation, waits for the sales being signed (milliseconds), and the sales that come after it
 *    let it go first.
 *
 * PostgreSQL advisory locks, released at the end of the transaction. They lock no row: storing the new certificate, from
 * another connection, updates the device.
 */
import type { Prisma } from '@prisma/client';

const keyOf = (deviceId: string) => `device-certificate:${deviceId}`;

/** false: the certificate is being replaced right now. */
export async function lockForSale(tx: Prisma.TransactionClient, deviceId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ ok: boolean }>>`SELECT pg_try_advisory_xact_lock_shared(hashtextextended(${keyOf(deviceId)}, 0)) AS ok`;
  return rows?.[0]?.ok !== false;
}

/** The transaction that holds it lasts as long as the exchange with MEV-WEB. */
export const REPLACEMENT_TRANSACTION = { maxWait: 10_000, timeout: 90_000 };

export async function lockForReplacement(tx: Prisma.TransactionClient, deviceId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${keyOf(deviceId)}, 0))`;
}
