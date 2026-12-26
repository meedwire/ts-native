// Port of test/parallel/test-http-parser-freed-before-upgrade.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer();

server.on('upgrade', common.mustCall((request, socket) => {
  assert.strictEqual(socket.parser, null);
  socket.write([
    'HTTP/1.1 101 Switching Protocols',
    'Connection: Upgrade',
    'Upgrade: WebSocket',
    '\r\n',
  ].join('\r\n'));
}));

server.listen(common.mustCall(() => {
  const request = http.get({
    port: (server.address() as AddressInfo).port,
    headers: {
      Connection: 'Upgrade',
      Upgrade: 'WebSocket'
    }
  });

  request.on('upgrade', common.mustCall((response, socket) => {
    assert.strictEqual(socket.parser, null);
    socket.destroy();
    server.close();
  }));
}));
