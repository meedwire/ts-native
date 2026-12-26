// Port of test/parallel/test-http-socket-encoding-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer().listen(0, connectToServer);

server.on('connection', common.mustCall((socket: Socket) => {
  assert.throws(
    () => {
      // @ts-expect-error: an empty encoding (the test checks the error)
      socket.setEncoding('');
    },
    {
      code: 'ERR_HTTP_SOCKET_ENCODING',
      name: 'Error',
      message: 'Changing the socket encoding is not ' +
        'allowed per RFC7230 Section 3.'
    }
  );

  socket.end();
}));

function connectToServer(this: import("native:http").Server) {
  const client: Socket = (new http.Agent().createConnection((this.address() as AddressInfo).port, () => {
    client.end();
  }) as Socket).on('end', () => server.close());
}
