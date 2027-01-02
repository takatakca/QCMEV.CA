/** The codes of an authenticator application (src/auth/totp.ts), against the values that RFC 4226, 4648 and 6238 publish. */
import { codeAt, fromBase32, keyUri, newSecret, stepOf, toBase32 } from '../src/auth/totp';

/** « 12345678901234567890 », the secret of the examples of both RFCs. */
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('the codes of an authenticator application', () => {
  it('base32, as RFC 4648 writes it', () => {
    for (const [text, encoded] of [['', ''], ['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']]) {
      expect(toBase32(Buffer.from(text))).toBe(encoded);
      expect(fromBase32(encoded).toString()).toBe(text);
    }
    expect(toBase32(Buffer.from('12345678901234567890'))).toBe(SECRET);
    expect(() => fromBase32('abc1')).toThrow();
  });

  it('the ten values of RFC 4226, appendix D', () => {
    expect(Array.from({ length: 10 }, (_, i) => codeAt(SECRET, i))).toEqual(['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489']);
  });

  it('the values of RFC 6238, appendix B, on their last six digits', () => {
    for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']] as const) {
      expect([seconds, stepOf(SECRET, code, seconds * 1000)]).toEqual([seconds, Math.floor(seconds / 30)]);
    }
  });

  it('a clock that is half a minute off, no more; the step tells which code it was', () => {
    const now = 1_767_350_000_000, step = Math.floor(now / 30_000);
    expect([-2, -1, 0, 1, 2].map((d) => stepOf(SECRET, codeAt(SECRET, step + d), now))).toEqual([null, step - 1, step, step + 1, null]);
    for (const wrong of ['', '1', '12345', '1234567', 'abcdef', codeAt(SECRET, step).slice(0, 5)]) expect([wrong, stepOf(SECRET, wrong, now)]).toEqual([wrong, null]);
  });

  it('a new secret each time, long enough, and an address that an application reads', () => {
    const secrets = new Set(Array.from({ length: 50 }, newSecret));
    expect(secrets.size).toBe(50);
    for (const s of secrets) expect(fromBase32(s)).toHaveLength(20);
    const uri = new URL(keyUri(SECRET, 'chef@resto'));
    expect([uri.protocol, uri.host, decodeURIComponent(uri.pathname)]).toEqual(['otpauth:', 'totp', '/Takatak MEV:chef@resto']);
    expect(Object.fromEntries(uri.searchParams)).toEqual({ secret: SECRET, issuer: 'Takatak MEV', algorithm: 'SHA1', digits: '6', period: '30' });
  });
});
