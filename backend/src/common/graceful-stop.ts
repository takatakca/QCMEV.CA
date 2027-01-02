/**
 * On a stop, the requests in progress are answered, and every other connection is closed at once. Node alone waits a minute for a
 * connection that was opened and never used (a proxy opens some in advance), and as long as one that was busy is used again:
 * Docker would end up cutting the sales in progress. The dashboard has the same (frontend/graceful-stop.cjs).
 */
import type { Server } from 'http';
import type { Socket } from 'net';

export function answerThenClose(server: Server): Server {
  const requests = new Map<Socket, number>(); // in progress, for each open connection
  let stopping = false;
  server.on('connection', (socket: Socket) => {
    requests.set(socket, 0);
    socket.once('close', () => requests.delete(socket));
  });
  server.on('request', ({ socket }, res) => {
    requests.set(socket, (requests.get(socket) ?? 0) + 1);
    res.once('close', () => {
      const left = requests.get(socket);
      if (left === undefined) return;
      requests.set(socket, left - 1);
      if (stopping && left === 1) socket.end();
    });
  });
  const close = server.close.bind(server);
  server.close = (callback) => {
    close(callback);
    stopping = true;
    for (const [socket, n] of requests) if (!n) socket.destroy();
    return server;
  };
  return server;
}
