/**
 * Temporary password for one user, from the server: the way back in when the only admin of a business has lost theirs
 * (an admin does it for everyone else on the « Équipe » page). Coolify: terminal of the backend service.
 *
 *   node dist/cli/temporary-password.js <username>
 *
 * Needs DATABASE_URL. Prints the password once and stores only its hash; the user changes it at the next sign-in, their
 * older sessions end, their two-step sign-in is turned off, and the change is audited (never the password).
 */
import { AuditEventType, LogSeverity, PrismaClient } from '@prisma/client';
import { randomInt } from 'crypto';
import { AuthService } from '../auth/auth';
import { NO_PIN } from '../auth/pin';
import { NO_TWO_STEPS } from '../auth/two-steps';

/** No 0/O, 1/l/i: it is read aloud or copied by hand. 16 characters of 31: about 79 bits. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function randomPassword(): string {
  return Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-');
}

export async function giveTemporaryPassword(prisma: PrismaClient, username: string): Promise<string> {
  const user = await prisma.sEVUser.findUnique({ where: { username } });
  if (!user) throw new Error('no user with this username');
  if (!user.passwordHash) throw new Error('a system account cannot sign in');
  if (!user.isActive) throw new Error('the access of this user was removed: an admin of the business gives it back first');
  const password = randomPassword();
  const passwordHash = await AuthService.hash(password);
  await prisma.$transaction([
    prisma.sEVUser.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: true, ...NO_PIN, ...NO_TWO_STEPS } }),
    prisma.auditLog.create({
      data: { operatorId: user.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, severity: LogSeverity.WARNING, entityId: user.id, entityType: 'SEVUser', description: 'temporary password given from the server (command line); sessions ended', metadata: { action: 'passwordReset' } },
    }),
  ]);
  return password;
}

async function main(): Promise<void> {
  const username = process.argv[2];
  if (!username) throw new Error('usage: node dist/cli/temporary-password.js <username>');
  const prisma = new PrismaClient({ errorFormat: 'minimal' });
  try {
    const password = await giveTemporaryPassword(prisma, username);
    process.stdout.write(`Temporary password of ${username}: ${password}\nThey choose their own at the next sign-in.\n`);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  void main().catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? e.message.split('\n')[0] : 'failed'}\n`);
    process.exitCode = 1;
  });
}
