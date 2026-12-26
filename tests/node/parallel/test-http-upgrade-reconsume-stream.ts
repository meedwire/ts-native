// Port of test/parallel/test-http-upgrade-reconsume-stream.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import tls from "native:tls";
import http from "native:http";

// Tests that, after the HTTP parser stopped owning a socket that emits an
// 'upgrade' event, another C++ stream can start owning it (e.g. a TLSSocket).

const server = http.createServer(common.mustNotCall());

server.on('upgrade', common.mustCall((request, socket, head) => {
  // This should not crash.
  new tls.TLSSocket(socket);
  server.close();
  socket.destroy();
}));

server.listen(0, common.mustCall(() => {
  http.get({
    port: (server.address() as AddressInfo).port,
    headers: {
      'Connection': 'Upgrade',
      'Upgrade': 'websocket'
    }
  }).on('error', () => {});
}));
