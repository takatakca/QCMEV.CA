/** What needs someone, and in which order (src/operators/mev-status.ts). With a database and real sales: integration/mev-status.spec.ts. */
import { ATTENTION_CODES, attentionFor, DeviceFacts } from '../src/operators/mev-status';

const NOW = Date.parse('2027-01-15T15:00:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const device = (id: string, facts: Partial<DeviceFacts> = {}): DeviceFacts => ({ id, name: `Caisse ${id}`, state: 'ready', certificateValidUntil: new Date(NOW + 400 * DAY), waiting: 0, oldestWaiting: null, refused: 0, lastRefused: null, refusing: false, ...facts });
const waiting = (hours: number) => ({ waiting: 2, oldestWaiting: new Date(NOW - hours * HOUR) });
const nobody = { notRegistered: 0, you: false };
const none = { forgotten: 0, oldest: null };
const list = (devices: DeviceFacts[], people = nobody, bills: { forgotten: number; oldest: Date | null } = none) => attentionFor(devices, people, bills, 30, NOW).map((a) => `${a.level} ${a.code}${a.device ? ` ${a.device.id}` : ''}`);

describe('what needs someone', () => {
  it('nothing when everything works', () => expect(list([device('1'), device('2')])).toEqual([]));

  it('most urgent first, whatever the order of the devices; the oldest limit first', () => {
    const all = [
      device('1', { refused: 1, lastRefused: new Date(NOW - DAY) }),
      device('2', { state: 'noCertificate', certificateValidUntil: null }),
      device('3', waiting(7)),
      device('4', { state: 'certificateExpired', certificateValidUntil: new Date(NOW - DAY) }),
      device('5', waiting(50)),
      device('6', waiting(60)),
      device('7', { refused: 3, refusing: true, lastRefused: new Date(NOW - HOUR) }),
      device('8', { state: 'incomplete', certificateValidUntil: null }),
    ];
    expect(list(all, { notRegistered: 1, you: false }, { forgotten: 2, oldest: new Date(NOW - DAY) })).toEqual([
      'critical salesOverdue 6', 'critical salesOverdue 5', 'critical certificateExpired 4', 'critical lastSaleRefused 7',
      'warning salesWaiting 3', 'warning deviceIncomplete 8', 'warning certificateMissing 2', 'warning peopleNotRegistered', 'warning billsOpen', 'warning salesRefused 1',
    ]);
  });

  it('a device with an expired certificate and waiting sales shows both', () => {
    expect(list([device('1', { state: 'certificateExpired', certificateValidUntil: new Date(NOW - DAY), ...waiting(30) })])).toEqual(['critical certificateExpired 1', 'critical salesWaiting 1']);
  });

  it('another environment is said once, not for each device', () => {
    expect(list([device('1', { state: 'wrongEnvironment' }), device('2', { state: 'wrongEnvironment' })])).toEqual(['critical wrongEnvironment']);
  });

  it('nobody is unregistered before a first certificate', () => {
    expect(list([device('1', { state: 'noCertificate', certificateValidUntil: null })], { notRegistered: 2, you: true })).toEqual(['warning certificateMissing 1']);
  });

  it('a batch is to check until someone says so: not urgent, and only when there is one', () => {
    const at = new Date(NOW - HOUR);
    expect(attentionFor([device('1')], nobody, none, 30, NOW, false, at)).toEqual([{ code: 'batchToCheck', level: 'warning', at }]);
  });

  it('every code is reachable', () => {
    const seen = new Set(
      [
        attentionFor([], nobody, { forgotten: 1, oldest: null }, 30, NOW),
        attentionFor([device('1', { state: 'wrongEnvironment' })], nobody, none, 30, NOW),
        attentionFor([device('1', { state: 'noCertificate' }), device('2', { state: 'incomplete' }), device('3', { state: 'certificateExpired' }), device('4', waiting(8)), device('5', waiting(49)), device('6', { refused: 1 }), device('7', { refused: 1, refusing: true }), device('8', { certificateValidUntil: new Date(NOW + DAY) })], { notRegistered: 1, you: true }, none, 30, NOW, true, new Date(NOW)),
      ].flat().map((a) => a.code),
    );
    expect(ATTENTION_CODES.filter((c) => !seen.has(c))).toEqual([]);
  });
});
