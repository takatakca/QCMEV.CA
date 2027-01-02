/**
 * The codes of an authenticator application, RFC 6238 (TOTP) with the parameters that all of them read: SHA-1, six digits, a new
 * code every 30 seconds. They come out of a secret and of the time: nothing is asked of anyone, nothing is sent.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

const PERIOD_MS = 30_000;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; // base32, RFC 4648

export function toBase32(bytes: Buffer): string {
  let out = '', bits = 0, held = 0;
  for (const byte of bytes) {
    held = (held << 8) | byte;
    bits += 8;
    for (; bits >= 5; bits -= 5) out += ALPHABET[(held >>> (bits - 5)) & 31];
    held &= (1 << bits) - 1;
  }
  return bits ? out + ALPHABET[(held << (5 - bits)) & 31] : out;
}

export function fromBase32(text: string): Buffer {
  const out: number[] = [];
  let bits = 0, held = 0;
  for (const letter of text) {
    const value = ALPHABET.indexOf(letter);
    if (value < 0) throw new Error('not base32');
    held = (held << 5) | value;
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((held >>> bits) & 255); held &= (1 << bits) - 1; }
  }
  return Buffer.from(out);
}

/** 160 bits, the length that RFC 4226 recommends. */
export const newSecret = (): string => toBase32(randomBytes(20));

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const from = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(from) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Which 30 seconds this code belongs to: now, or just before or after for a clock that is a little off. Null: a wrong code. */
export function stepOf(secret: string, code: string, now = Date.now()): number | null {
  const step = Math.floor(now / PERIOD_MS);
  const typed = Buffer.from(code.padEnd(6).slice(0, 6));
  return [step, step - 1, step + 1].find((s) => timingSafeEqual(Buffer.from(codeAt(secret, s)), typed)) ?? null;
}

/** What the QR code says to the application: whose code it is, and the secret. */
export const keyUri = (secret: string, username: string): string =>
  `otpauth://totp/${encodeURIComponent(`Takatak MEV:${username}`)}?secret=${secret}&issuer=${encodeURIComponent('Takatak MEV')}&algorithm=SHA1&digits=6&period=30`;
