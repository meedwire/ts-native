// Port of test/parallel/test-http-socket-error-listeners.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";

// This test sends an invalid character to a HTTP server and purposely
// does not handle clientError (even if it sets an event handler).
//
// The idea is to let the server emit multiple errors on the socket,
// mostly due to parsing error, and make sure they don't result
// in leaking event listeners.

{
  let i = 0;
  let socket: Socket;
  process.on('warning', common.mustNotCall());

  const server = http.createServer(common.mustNotCall());

  server.on('clientError', common.mustCallAtLeast((err) => {
    assert.strictEqual(err.code, 'HPE_INVALID_METHOD');
    assert.strictEqual(err.rawPacket!.toString(), '*');

    if (i === 20) {
      socket.end();
    } else {
      socket.write('*');
      i++;
    }
  }, 1));

  server.listen(0, () => {
    socket = net.createConnection({ port: (server.address() as AddressInfo).port });

    socket.on('connect', () => {
      socket.write('*');
    });

    socket.on('close', () => {
      server.close();
    });
  });
}
