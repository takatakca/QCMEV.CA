/**
 * The Transactions page (frontend/src/lib/sales.ts) against the backend: the same words, every code the database can
 * hold, filters the API accepts, and periods made of the civil days written on the invoices.
 */
import { AuditEventType, DocumentKind, MevStatus, PaymentMode, PrintMode } from '@prisma/client';
import { AUDIT_ACTIONS } from '../src/logging/audit-log.service';
import { PAYMENT_LABEL } from '../src/receipts/receipt-renderer';
import { documentName, EXPORT_MAX_DAYS, SALE_KINDS, SALE_STATES, stateName } from '../src/transactions/sales';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const page = require('../../frontend/src/lib/sales') as typeof import('../../frontend/src/lib/sales');

describe('words and codes', () => {
  it('payment names are those printed on the invoice', () => {
    expect(page.PAYMENT_LABEL).toEqual(PAYMENT_LABEL);
    expect(Object.keys(page.PAYMENT_LABEL).sort()).toEqual(Object.keys(PaymentMode).sort());
  });

  it('every document, copy and state has a name', () => {
    expect(Object.keys(page.KIND_LABEL).sort()).toEqual(Object.keys(DocumentKind).sort());
    expect(Object.keys(page.STATE_LABEL).sort()).toEqual(Object.keys(MevStatus).sort());
    expect(Object.keys(page.REPORT_STATE).sort()).toEqual(Object.keys(MevStatus).sort());
    expect(Object.keys(page.COPY_LABEL).sort()).toEqual([PrintMode.ANN, PrintMode.DUP, PrintMode.PSP, PrintMode.RPR].sort());
  });

  it('a document has the same name on the page and in the CSV file', () => {
    for (const documentKind of Object.values(DocumentKind)) for (const printMode of Object.values(PrintMode)) for (const replaces of [0, 2]) {
      expect(page.documentName({ documentKind, printMode, replaces })).toBe(documentName({ documentKind, printMode, replaces }));
    }
    expect(page.documentName({ documentKind: 'ADDITION', printMode: 'RPR', replaces: 1 })).toBe('Reproduction : Addition révisée');
  });

  it('a refused document is settled or not, in the same words on the page and in the CSV file', () => {
    const settledAt = new Date();
    expect([stateName({ mevStatus: 'REJECTED', settledAt: null }), stateName({ mevStatus: 'REJECTED', settledAt })]).toEqual(['Refusée', 'Refusée, réglée']);
    expect([page.stateName({ mevStatus: 'REJECTED', settledAt: null }), page.stateName({ mevStatus: 'REJECTED', settledAt: settledAt.toISOString() })]).toEqual(['Refusée', 'Refusée, réglée']);
  });

  it('the filters are those of the API, each one offered', () => {
    expect(page.KIND_FILTERS.map(([v]) => v)).toEqual(['', ...SALE_KINDS]);
    expect(page.STATE_FILTERS.map(([v]) => v)).toEqual(['', ...SALE_STATES]);
  });
});

describe('periods', () => {
  it('today is the day in Québec, not the one of the device or of the server', () => {
    expect(page.civilToday(new Date('2027-01-02T04:30:00Z'))).toBe('2027-01-01'); // 23:30 in Montréal
    expect(page.civilToday(new Date('2026-07-02T04:30:00Z'))).toBe('2026-07-02'); // 00:30, daylight saving
  });

  it('first and last day, both included', () => {
    const at = (today: string) => Object.fromEntries(page.PERIODS.map(([p]) => [p, page.periodDates(p, today)]));
    expect(at('2027-01-01')).toEqual({
      '': {}, custom: {},
      today: { from: '2027-01-01', to: '2027-01-01' },
      yesterday: { from: '2026-12-31', to: '2026-12-31' },
      week: { from: '2026-12-26', to: '2027-01-01' },
      month: { from: '2027-01-01', to: '2027-01-01' },
      'last-month': { from: '2026-12-01', to: '2026-12-31' },
    });
    expect(at('2028-03-31')['last-month']).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(at('2026-03-09').week).toEqual({ from: '2026-03-03', to: '2026-03-09' }); // the clocks change on the 8th
  });

  it('the quarters and the years of an accountant', () => {
    const at = (today: string) => Object.fromEntries(page.BOOK_PERIODS.map(([p]) => [p, page.periodDates(p, today)]));
    expect(at('2027-01-02')).toEqual({
      custom: {},
      month: { from: '2027-01-01', to: '2027-01-02' },
      'last-month': { from: '2026-12-01', to: '2026-12-31' },
      quarter: { from: '2027-01-01', to: '2027-01-02' },
      'last-quarter': { from: '2026-10-01', to: '2026-12-31' },
      year: { from: '2027-01-01', to: '2027-01-02' },
      'last-year': { from: '2026-01-01', to: '2026-12-31' },
    });
    for (const [today, quarter, before] of [['2026-03-31', '2026-01-01', ['2025-10-01', '2025-12-31']], ['2026-04-01', '2026-04-01', ['2026-01-01', '2026-03-31']], ['2026-08-15', '2026-07-01', ['2026-04-01', '2026-06-30']], ['2026-12-31', '2026-10-01', ['2026-07-01', '2026-09-30']]] as const) {
      expect([today, at(today).quarter, at(today)['last-quarter']]).toEqual([today, { from: quarter, to: today }, { from: before[0], to: before[1] }]);
    }
    for (const [, last] of Object.entries(at('2028-12-31')).filter(([p]) => p !== 'custom')) expect(page.periodDays(last.from, last.to)).toBeLessThanOrEqual(EXPORT_MAX_DAYS);
  });

  it('counts days like the limit of an export', () => {
    expect(page.periodDays('2026-01-01', '2026-01-01')).toBe(1);
    expect(page.periodDays('2026-01-01', '2026-12-31')).toBe(365);
    expect(page.periodDays('2028-01-01', '2028-12-31')).toBe(EXPORT_MAX_DAYS);
    expect([page.periodDays('2026-01-02', '2026-01-01'), page.periodDays('2026-01-01'), page.periodDays(undefined, '2026-01-01')]).toEqual([null, null, null]);
  });
});

describe('a line of the list', () => {
  const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

  it('the time written on the invoice, whatever the time zone of the device', () => {
    expect(plain(page.invoiceMoment('20270101180917'))).toBe('1 janv. 2027, 18 h 09');
  });

  it('amounts as on the invoice', () => {
    expect([1494, -1494, 123450, 0].map((c) => plain(page.money(c)))).toEqual(['14,94 $', '-14,94 $', '1 234,50 $', '0,00 $']);
  });

  it('the first items, and how many more', () => {
    expect(page.itemsSummary(['Poutine'], 1)).toBe('Poutine');
    expect(page.itemsSummary(['Poutine', 'Café'], 2)).toBe('Poutine, Café');
    expect(page.itemsSummary(['Poutine', 'Café', 'Tarte'], 3)).toBe('Poutine, Café et 1 autre');
    expect(page.itemsSummary(['Poutine', 'Café', 'Tarte'], 9)).toBe('Poutine, Café et 7 autres');
  });
});

describe('a request that the API refuses', () => {
  const said = (status?: number, data?: unknown) => page.saleError(status ? { response: { status, data: data as never } } : {});

  it('says what is missing, and who can fix it', () => {
    for (const field of ['deviceReady', 'certReady', 'usersReady']) expect([field, said(423, { error: 'location_not_ready', field })]).toEqual([field, expect.stringMatching(/Un gérant/)]);
    for (const error of ['already_printed', 'not_on_paper', 'printed_elsewhere']) expect([error, said(409, { error, message: 'in English' })]).toEqual([error, expect.stringMatching(/reproduction/)]);
    expect(said(409, { error: 'already_issued', message: 'in English' })).toMatch(/déjà émise/);
    expect(said(403, { error: 'operator_closed' })).toMatch(/fermé/);
    expect(said(429)).toMatch(/Attendez/);
  });

  it('without an answer, warns that the sale may already be issued, or says that it can be sent again; otherwise passes on what the API said', () => {
    for (const response of [undefined, { status: 500, data: 'Internal Server Error' as never }, { status: 504 }]) { // the proxy in front of the API gave up
      expect(page.saleError({ response })).toMatch(/la vente y est peut-être déjà/);
      expect(page.saleError({ response, config: { headers: { 'Idempotency-Key': 'k' } } })).toMatch(/Appuyez de nouveau : rien ne partira deux fois/);
    }
    expect(said(400, { message: ['items is required', 'paymentMode is required'] })).toBe('items is required paymentMode is required');
    expect(said(422, { errors: [{ message: 'a credit note must have negative amounts' }] })).toBe('a credit note must have negative amounts');
    expect(said(418, {})).toMatch(/n'a pas abouti/);
  });
});

describe('the key of what the person is doing', () => {
  /** The page as it is opened again: the module starts afresh, the storage of the tab stays. */
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const open = () => { let m!: typeof import('../../frontend/src/lib/request-key'); jest.isolateModules(() => { m = require('../../frontend/src/lib/request-key'); }); return m; };
  const tab = globalThis as unknown as { sessionStorage?: unknown };
  afterEach(() => { delete tab.sessionStorage; });

  it('stays the same until it is answered, even after a reload; another sale has another', () => {
    const kept = new Map<string, string>();
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) } });
    const first = open();
    const key = first.requestKey('sale');
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect([first.requestKey('sale'), open().requestKey('sale')]).toEqual([key, key]);
    expect(first.requestKey('refund-1')).not.toBe(key);
    first.forgetRequest('sale');
    expect(kept.size).toBe(1); // the refund
    expect(first.requestKey('sale')).not.toBe(key);
  });

  it('without the storage of the tab, as long as the page is open', () => {
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get: () => { throw new Error('blocked'); } });
    const page1 = open();
    expect(page1.requestKey('sale')).toBe(page1.requestKey('sale'));
  });
});

describe('the activity log', () => {
  it('every action and every event has its words, in three languages', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const words = require('../../frontend/src/lib/i18n-closure') as Record<string, Record<string, string>>;
    const keys = [...AUDIT_ACTIONS.map((a) => `action.${a}`), ...Object.keys(AuditEventType).map((e) => `event.${e}`)];
    for (const language of ['closureFr', 'closureEn', 'closureEs']) expect([language, keys.filter((k) => !words[language][k])]).toEqual([language, []]);
  });
});
