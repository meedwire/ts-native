// Port of test/parallel/test-http-server-multiple-client-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

// Test that the `'clientError'` event can be emitted multiple times even if the
// socket is correctly destroyed and that no warning is raised.

import assert from "native:assert";
import http from "native:http";
import net from "native:net";

process.on('warning', common.mustNotCall());

function socketListener(socket: Socket) {
  const firstByte = socket.read(1);
  if (firstByte === null) {
    socket.once('readable', () => {
      socketListener(socket);
    });
    return;
  }

  socket.unshift(firstByte);
  httpServer.emit('connection', socket);
}

const netServer = net.createServer(socketListener);
const httpServer = http.createServer(common.mustNotCall());

httpServer.once('clientError', common.mustCall((err, socket) => {
  assert.strictEqual(err.code, 'HPE_INVALID_METHOD');
  assert.strictEqual(err.rawPacket!.toString(), '1');
  socket.destroy();

  httpServer.once('clientError', common.mustCall((err) => {
    assert.strictEqual(err.code, 'HPE_INVALID_METHOD');
    assert.strictEqual(
      err.rawPacket!.toString(),
      '23 http://example.com HTTP/1.1\r\n\r\n'
    );
  }));
}));

netServer.listen(0, common.mustCall(() => {
  const socket = net.createConnection((netServer.address() as AddressInfo).port);

  socket.on('connect', common.mustCall(() => {
    // Note: do not use letters here for the method.
    // There is a very small chance that a method with that initial
    // might be added in the future and thus this test might fail.
    // Numbers will likely never have this issue.
    socket.end('123 http://example.com HTTP/1.1\r\n\r\n');
  }));

  socket.on('close', () => {
    netServer.close();
  });

  socket.resume();
}));
