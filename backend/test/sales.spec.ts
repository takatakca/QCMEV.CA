/** Finding a sale: amounts, dates and CSV cells, without a database. The queries themselves: test/integration/sales.spec.ts. */
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { EventEmitter } from 'node:events';
import { amountInCents, csvMoney, csvText, SalesController, SalesService, salesWhere, SalesSearchDto } from '../src/transactions/sales';

describe('what people type to find a sale', () => {
  it('amounts as they are written in Québec, with or without the sign', () => {
    for (const [text, cents] of [['14,94', 1494], ['14.94', 1494], ['14,94 $', 1494], ['$14.94', 1494], ['15', 1500], ['15,5', 1550], ['1 234,50 $', 123450], ['1\u202f234,50\u00a0$', 123450], ['-14,94', 1494], ['0,05', 5]] as const) {
      expect([text, amountInCents(text)]).toEqual([text, cents]);
    }
    for (const text of ['', 'poutine', '14,945', '1,2,3', '14,94a', '12345678', '--5', ',50']) expect([text, amountInCents(text)]).toEqual([text, null]);
  });

  it('a period is made of real days, in order', () => {
    expect(JSON.stringify(salesWhere('op', { from: '2026-12-01', to: '2026-12-31' }))).toContain('"civilDate":{"gte":"20261201","lte":"20261231"}');
    expect(JSON.stringify(salesWhere('op', { from: '2028-02-29' }))).toContain('"gte":"20280229"');
    for (const bad of [{ from: '2027-02-29' }, { to: '2026-13-01' }, { from: '2026-04-31' }, { from: '2026-12-31', to: '2026-12-01' }]) expect(() => salesWhere('op', bad)).toThrow();
  });

  it('every selection is limited to the operator of the caller', () => {
    for (const f of [{}, { q: 'x' }, { kind: 'COPY' as const }, { state: 'REJECTED' as const, userId: 'u', deviceId: 'd' }]) expect((salesWhere('op', f).AND as unknown[])[0]).toEqual({ operatorId: 'op' });
  });

  it('a malformed request is refused', () => {
    const problems = (q: unknown) => validateSync(plainToInstance(SalesSearchDto, q) as object, { whitelist: true }).map((e) => e.property).sort();
    expect(problems({ from: '2026-12-01', to: '2026-12-31', q: '14,94', kind: 'SALES', state: 'WAITING', page: '2', pageSize: '50' })).toEqual([]);
    expect(problems({ from: '01/12/2026', kind: 'VENTE', state: 'PENDING', page: '0', pageSize: '1000', userId: 'x', q: ['a', 'b'] })).toEqual(['from', 'kind', 'page', 'pageSize', 'q', 'state', 'userId']);
  });
});

describe('CSV cells', () => {
  it('money with a decimal comma, refunds included', () => {
    expect([0, 5, 1494, -1494, 123450, null].map(csvMoney)).toEqual(['0,00', '0,05', '14,94', '-14,94', '1234,50', '']);
  });

  it('a name that looks like a formula stays text; separators and quotes are protected; one line per document', () => {
    for (const [value, cell] of [
      ['Poutine', 'Poutine'],
      ['=HYPERLINK("http://x")', '"\'=HYPERLINK(""http://x"")"'],
      ['+15145550100', "'+15145550100"],
      ['-2 pizzas', "'-2 pizzas"],
      ['@SUM(A1)', "'@SUM(A1)"],
      ['  =1+1', "'  =1+1"],
      ['\t=1+1', "' =1+1"],
      ['Café; thé', '"Café; thé"'],
      ['2" sous-marin', '"2"" sous-marin"'],
      ['ligne 1\r\nligne 2', 'ligne 1 ligne 2'],
      [null, ''],
    ] as const) expect([value, csvText(value)]).toEqual([value, cell]);
  });
});

describe('an export that does not go to its end', () => {
  const sale = { noTrans: '1', datTrans: '20260101120000', documentKind: 'RECEIPT', transactionType: 'RFER', transactionMode: 'OPE', printMode: 'FAC', paymentMode: 'ARG', mevStatus: 'ACCEPTED', subtotalCents: 1000, tpsCents: 50, tvqCents: 100, totalCents: 1150, tipCents: null, device: { name: 'Caisse' }, user: { firstName: 'A', lastName: 'B', username: 'ab' }, related: null, items: [] };
  const batch = (n: number) => Array.from({ length: n }, (_, i) => ({ ...sale, id: `t${i}` }));
  const period = { from: '2026-01-01', to: '2026-01-31' };

  /** A controller whose database gives these batches in turn, and a browser that may leave after the first. */
  function scene(batches: Array<unknown[] | Error>, leaves = false) {
    const findMany = jest.fn(async () => { const b = batches.shift(); if (b instanceof Error) throw b; return b; });
    const log = jest.fn(async (_entry: { description: string }) => undefined);
    const res = Object.assign(new EventEmitter(), {
      destroyed: false, ended: false, code: 0, text: '',
      status(c: number) { this.code = c; return this; },
      set() { return this; },
      write(t: string) { this.text += t; if (leaves) this.destroyed = true; return true; },
      end() { this.ended = true; },
      destroy() { this.destroyed = true; },
    });
    const controller = new SalesController(new SalesService({ transaction: { findMany } } as never, { log } as never, {} as never));
    (controller as unknown as { logger: { error: jest.Mock } }).logger.error = jest.fn();
    return { res, findMany, trail: () => log.mock.calls.map(([e]) => e.description), run: () => controller.export({ operatorId: 'op', sub: 'u', role: 'ADMIN' } as never, period as never, res as never) };
  }

  it('the database fails at once: an ordinary error answer, nothing sent, nothing logged as exported', async () => {
    const s = scene([new Error('database down')]);
    await expect(s.run()).rejects.toThrow('database down');
    expect([s.res.code, s.res.text, s.trail()]).toEqual([0, '', []]);
  });

  it('the database fails later: the connection is cut, never half a file that looks whole', async () => {
    const s = scene([batch(500), new Error('database down')]);
    await s.run();
    expect([s.res.destroyed, s.res.ended, s.trail()]).toEqual([true, false, ['sales export interrupted (CSV): 2026-01-01 → 2026-01-31, 500 document(s)']]);
  });

  it('the browser leaves: reading stops, and the trail says what had left', async () => {
    const s = scene([batch(500), batch(500), batch(500)], true);
    await s.run();
    expect(s.findMany.mock.calls.length).toBeLessThan(3);
    expect([s.res.ended, s.trail()]).toEqual([false, ['sales export interrupted (CSV): 2026-01-01 → 2026-01-31, 500 document(s)']]);
  });

  it('whole: a full last batch is followed by nothing, and an empty period still has its titles', async () => {
    const s = scene([batch(500), []]);
    await s.run();
    expect([s.res.ended, s.res.text.trim().split('\r\n').length, s.trail()]).toEqual([true, 501, ['sales exported (CSV): 2026-01-01 → 2026-01-31, 500 document(s)']]);
    const empty = scene([[]]);
    await empty.run();
    expect([empty.res.code, empty.res.ended, empty.res.text.trim().split('\r\n').length, empty.trail()]).toEqual([200, true, 1, ['sales exported (CSV): 2026-01-01 → 2026-01-31, 0 document(s)']]);
  });
});
