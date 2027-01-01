/**
 * A temporary password an admin can read aloud: four groups of four, without the characters that look alike (0 o, 1 i l).
 * 31^16 possibilities, about 79 bits; drawn by the browser's cryptographic generator, each character equally likely.
 */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function temporaryPassword(): string {
  const limit = 256 - (256 % ALPHABET.length); // above it, a byte would favour the first characters
  let out = '';
  while (out.length < 16) {
    for (const byte of Array.from(crypto.getRandomValues(new Uint8Array(32)))) {
      if (byte < limit && out.length < 16) out += ALPHABET[byte % ALPHABET.length];
    }
  }
  return out.match(/.{4}/g)!.join('-');
}
