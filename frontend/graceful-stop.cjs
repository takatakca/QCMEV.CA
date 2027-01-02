/**
 * Loaded before Next.js (Dockerfile): on a stop, the requests in progress are answered, and every other connection is closed at
 * once. Node alone waits a minute for a connection that was opened and never used (a proxy opens some in advance), and as long
 * as one that was busy is used again. The backend has the same (src/common/graceful-stop.ts); both: backend/test/graceful-stop.spec.ts.
 */
'use strict';
const http = require('node:http');

/** @param {import('node:http').Server} server */
function answerThenClose(server) {
  const requests = new Map(); // in progress, for each open connection
  let stopping = false;
  server.on('connection', (socket) => {
    requests.set(socket, 0);
    socket.once('close', () => requests.delete(socket));
  });
  server.on('request', ({ socket }, res) => {
    requests.set(socket, (requests.get(socket) ?? 0) + 1);
    res.once('close', () => {
      if (!requests.has(socket)) return;
      requests.set(socket, requests.get(socket) - 1);
      if (stopping && !requests.get(socket)) socket.end();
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

const { createServer } = http;
http.createServer = (...args) => answerThenClose(createServer(...args));
module.exports = { answerThenClose };
