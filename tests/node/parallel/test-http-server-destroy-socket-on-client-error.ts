// Port of test/parallel/test-http-server-destroy-socket-on-client-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import { expectsError, mustCall } from "../common/index.ts";

// Test that the request socket is destroyed if the `'clientError'` event is
// emitted and there is no listener for it.

import assert from "native:assert";
import { createServer } from "native:http";
import { createConnection } from "native:net";

const server = createServer();

server.on('connection', mustCall((socket: Socket) => {
  socket.on('error', expectsError({
    name: 'Error',
    message: 'Parse Error: Invalid method encountered',
    code: 'HPE_INVALID_METHOD',
    bytesParsed: 1,
    rawPacket: Buffer.from('FOO /\r\n')
  }));
}));

server.listen(0, () => {
  const chunks: Buffer[] = [];
  const socket = createConnection({
    allowHalfOpen: true,
    port: (server.address() as AddressInfo).port
  });

  socket.on('connect', mustCall(() => {
    socket.write('FOO /\r\n');
  }));

  socket.on('data', (chunk) => {
    chunks.push(chunk);
  });

  socket.on('end', mustCall(() => {
    const expected = Buffer.from(
      'HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'
    );
    assert(Buffer.concat(chunks).equals(expected));

    server.close();
  }));
});
