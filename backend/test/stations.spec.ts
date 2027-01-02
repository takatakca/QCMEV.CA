/** PINs, and who a request is counted for, without a database. The whole path: test/integration/stations.spec.ts. */
import * as crypto from 'crypto';
import { hashPin, isObvious, isPin, PIN_FORM } from '../src/auth/pin';
import { LOGIN_THROTTLE } from '../src/common/throttle';

describe('a PIN', () => {
  const key = crypto.randomBytes(32);

  it('4 to 8 digits, and not one that anyone tries first', () => {
    for (const pin of ['2580', '00001', '13579246', '1122', '1235', '9871']) expect([pin, PIN_FORM.test(pin), isObvious(pin)]).toEqual([pin, true, false]);
    for (const pin of ['0000', '77777777', '1234', '0123', '4567', '9876', '43210', '12345678']) expect([pin, isObvious(pin)]).toEqual([pin, true]);
    for (const pin of ['', '123', '123456789', '12a4', ' 1234', '12 34', '١٢٣٤', '1234\n']) expect([pin, PIN_FORM.test(pin)]).toEqual([pin, false]);
  });

  it('what is stored is of no use without the key of the server, nor for anyone else', async () => {
    const stored = await hashPin(key, 'marie', '2580');
    expect(stored).toMatch(/^\$2[aby]\$10\$/);
    expect(await isPin(key, 'marie', '2580', stored)).toBe(true);
    expect(await isPin(key, 'marie', '2581', stored)).toBe(false);
    expect(await isPin(key, 'jean', '2580', stored)).toBe(false);
    expect(await isPin(crypto.randomBytes(32), 'marie', '2580', stored)).toBe(false);
    expect(await hashPin(key, 'marie', '2580')).not.toBe(stored);
  });
});

describe('sign-ins are counted', () => {
  const { short, medium } = LOGIN_THROTTLE;
  const from = (ip: string, username?: unknown) => ({ ip, body: { username } });

  it('for each username from an address: one person who forgets does not lock the others out', () => {
    expect(medium.getTracker(from('1.1.1.1', 'marie'))).not.toBe(medium.getTracker(from('1.1.1.1', 'jean')));
    expect(medium.getTracker(from('1.1.1.1', ' Marie '))).toBe(medium.getTracker(from('1.1.1.1', 'marie')));
    expect(medium.getTracker(from('1.1.1.1', 'marie'))).not.toBe(medium.getTracker(from('2.2.2.2', 'marie')));
  });

  it('and for the address, whatever the usernames', () => {
    expect(short.getTracker(from('1.1.1.1', 'marie'))).toBe(short.getTracker(from('1.1.1.1', 'jean')));
    expect([short.limit, short.ttl, medium.limit, medium.ttl]).toEqual([60, 60_000, 10, 60_000]);
  });

  it('a strange body counts too', () => {
    for (const body of [undefined, {}, { username: null }, { username: { a: 1 } }, { username: 'x'.repeat(5000) }]) expect(medium.getTracker({ ip: '1.1.1.1', body }).length).toBeLessThan(90);
  });
});
