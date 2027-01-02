/** A stop waits for what is being sent to MEV-WEB, so that its answers are written. The rest of a stop: scripts/rehearse-update.mjs. */
import { OfflineWatchService } from '../src/offline/offline-watch.service';

const watching = (flushAll: () => Promise<number>) => new OfflineWatchService({ offlineFlushSeconds: 0 } as never, {} as never, { flushAll } as never, {} as never);

describe('sending what waits, and stopping', () => {
  it('one batch at a time, and a stop waits for it', async () => {
    let answer!: (accepted: number) => void;
    const flushAll = jest.fn(() => new Promise<number>((resolve) => { answer = resolve; }));
    const watch = watching(flushAll);
    const batch = watch.flush();
    expect(await watch.flush()).toBe(0);
    const stopped = jest.fn();
    const stop = watch.beforeApplicationShutdown().then(stopped);
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(stopped).not.toHaveBeenCalled();
    answer(3);
    expect(await batch).toBe(3);
    await stop;
    expect(flushAll).toHaveBeenCalledTimes(1);
  });

  it('a batch that fails stops nothing: the next one is sent, and so can the server be stopped', async () => {
    const flushAll = jest.fn().mockRejectedValueOnce(new Error('database away')).mockResolvedValueOnce(2);
    const watch = watching(flushAll);
    expect([await watch.flush(), await watch.flush()]).toEqual([0, 2]);
    await expect(watch.beforeApplicationShutdown()).resolves.toBeUndefined();
  });
});
