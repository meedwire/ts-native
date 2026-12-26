// Port of test/parallel/test-tls-reinitialize-listeners.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/net.
// Flags: --expose-internals
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import events from "native:events";
import * as fixtures from "../common/fixtures.ts";
import tls from "native:tls";
const { kReinitializeHandle } = require('internal/net');

// Test that repeated calls to kReinitializeHandle() do not result in repeatedly
// adding new listeners on the socket (i.e. no MaxListenersExceededWarnings)

process.on('warning', common.mustNotCall());

const server = tls.createServer({
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
});

server.listen(0, common.mustCall(function() {
  const socket = tls.connect({
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false
  });

  socket.on('secureConnect', common.mustCall(function() {
    for (let i = 0; i < events.defaultMaxListeners + 1; i++) {
      socket[kReinitializeHandle]();
    }

    socket.destroy();
  }));

  socket.on('close', function() {
    server.close();
  });
}));
