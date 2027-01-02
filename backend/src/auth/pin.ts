/**
 * The PIN of a person, for the stations only (stations.ts): 4 to 8 digits. So few digits are found in seconds from a stolen
 * table, whatever the hash: what is hashed is first keyed with a secret that is not in the database (keyEncryptionKey).
 */
import * as bcrypt from 'bcryptjs';
import { createHmac } from 'crypto';
import type { Prisma } from '@prisma/client';

export const PIN_FORM = /^\d{4,8}$/;
/** Given a temporary password, or their identity erased: their PIN goes too. */
export const NO_PIN = { pinHash: null, pinDigits: null, pinFailures: 0 } satisfies Prisma.SEVUserUpdateManyMutationInput;

/** « 0000 », « 1234 », « 8765 » : the first ones that anyone tries. */
export function isObvious(pin: string): boolean {
  const steps = [...pin].slice(1).map((d, i) => Number(d) - Number(pin[i]));
  return [0, 1, -1].some((step) => steps.every((s) => s === step));
}

const keyed = (key: Buffer, userId: string, pin: string) => createHmac('sha256', key).update(`qcmev-pin:${userId}:${pin}`).digest('base64');
export const hashPin = (key: Buffer, userId: string, pin: string): Promise<string> => bcrypt.hash(keyed(key, userId, pin), 10);
export const isPin = (key: Buffer, userId: string, pin: string, hash: string): Promise<boolean> => bcrypt.compare(keyed(key, userId, pin), hash);
