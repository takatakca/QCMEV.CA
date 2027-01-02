/** A server that stops as soon as it has answered: the backend's, and the one loaded before Next.js in the dashboard. */
import * as http from 'http';
import * as net from 'net';
import { answerThenClose } from '../src/common/graceful-stop';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const dashboard = require('../../frontend/graceful-stop.cjs') as { answerThenClose: typeof answerThenClose };
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

describe.each([['the backend', answerThenClose], ['the dashboard', dashboard.answerThenClose]])('%s stops', (_, prepare) => {
  let server: http.Server;
  let port: number;
  let release: () => void;
  beforeEach(async () => {
    const slow = new Promise<void>((resolve) => { release = resolve; });
    server = prepare(new http.Server(async (req, res) => { if (req.url === '/slow') await slow; res.end('answered'); }));
    port = await new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port)); });
  });
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const get = (path: string) => new Promise<string>((resolve, reject) => {
    http.get({ port, path, agent }, (res) => { let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => resolve(body)); }).on('error', reject);
  });
  const stop = () => new Promise<number>((resolve) => { const since = Date.now(); server.close(() => resolve(Date.now() - since)); });

  it('at once, with a connection that was opened and never used, and one that waits for another request', async () => {
    const unused = net.connect(port, '127.0.0.1');
    await new Promise((resolve) => { unused.once('connect', resolve); });
    expect(await get('/')).toBe('answered');
    await wait(50);
    expect(await stop()).toBeLessThan(1_000);
    unused.destroy();
  });

  it('after the request in progress, which is answered; the connection is not used again', async () => {
    const inProgress = get('/slow');
    await wait(100);
    const stopped = stop();
    await wait(200);
    release();
    expect(await inProgress).toBe('answered');
    await expect(get('/')).rejects.toThrow();
    const took = await stopped;
    expect(took).toBeGreaterThan(150);
    expect(took).toBeLessThan(1_500);
  });
});
