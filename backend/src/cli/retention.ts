/**
 * npm run retention — what the retention periods make due, and, only with --apply, its erasure (src/retention/retention.ts).
 *
 *   npm run retention                                                            counts only: no duration, nothing due
 *   npm run retention -- --closed-account-months=N --access-log-months=N         dry run: what would be erased
 *   npm run retention -- --closed-account-months=N --access-log-months=N --apply erases it; definitive
 *
 * The durations have no default: they are the owner's decision, typed in full each time. Take a backup first
 * (scripts/db-backup.sh). Prints one JSON object: counts only, never a name.
 * Exit codes: 0 done, 64 wrong arguments (nothing read or written), 1 failure.
 */
import { PrismaClient } from '@prisma/client';
import { safeErrorMessage } from '../common/redact';
import { applyRetention, assertPolicy, planRetention, RetentionPolicy } from '../retention/retention';

const DURATIONS: Record<string, keyof RetentionPolicy> = { '--closed-account-months': 'closedAccountMonths', '--access-log-months': 'accessLogMonths' };

export class UsageError extends Error {}

export function parseArgs(argv: string[]): { policy: RetentionPolicy; apply: boolean } {
  const policy: RetentionPolicy = {};
  let apply = false;
  for (const arg of argv) {
    if (arg === '--apply') {
      apply = true;
      continue;
    }
    const [name, value] = arg.split('=', 2);
    const key = Object.prototype.hasOwnProperty.call(DURATIONS, name) ? DURATIONS[name] : undefined;
    if (!key) throw new UsageError(`unknown argument ${name}`);
    if (!/^\d{1,4}$/.test(value ?? '')) throw new UsageError(`${name} needs a whole number of months, e.g. ${name}=N`);
    if (policy[key] !== undefined) throw new UsageError(`${name} is given twice`);
    policy[key] = Number(value);
  }
  try {
    assertPolicy(policy);
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  if (apply && !Object.keys(policy).length) throw new UsageError('--apply needs at least one duration: none is chosen for you');
  return { policy, apply };
}

async function main(): Promise<void> {
  const { policy, apply } = parseArgs(process.argv.slice(2));
  const prisma = new PrismaClient({ errorFormat: 'minimal' });
  try {
    const now = new Date();
    const plan = await planRetention(prisma, policy, now);
    const done = apply ? await applyRetention(prisma, policy, now) : null;
    process.stdout.write(`${JSON.stringify({ mode: apply ? 'applied' : 'dry-run', ...plan, ...(done ? { done } : {}) }, null, 2)}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  try {
    process.loadEnvFile?.('.env');
  } catch {
    /* no .env file: the environment is used as is */
  }
  main().catch((e: unknown) => {
    process.stderr.write(`retention: ${e instanceof UsageError ? e.message : safeErrorMessage(e)}\n`);
    process.exitCode = e instanceof UsageError ? 64 : 1;
  });
}
