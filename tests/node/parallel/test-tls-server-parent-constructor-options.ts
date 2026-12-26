// Port of test/parallel/test-tls-server-parent-constructor-options.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

// Test that `tls.Server` constructor options are passed to the parent
// constructor.

import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";
import tls from "native:tls";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
};

{
  const server = tls.createServer(options, common.mustCall((socket: Socket) => {
    assert.strictEqual(socket.allowHalfOpen, false);
    assert.strictEqual(socket.isPaused(), false);
  }));

  assert.strictEqual(server.allowHalfOpen, false);
  assert.strictEqual(server.pauseOnConnect, false);

  server.listen(0, common.mustCall(() => {
    const socket = tls.connect({
      port: (server.address() as AddressInfo).port,
      rejectUnauthorized: false
    }, common.mustCall(() => {
      socket.end();
    }));

    socket.on('close', () => {
      server.close();
    });
  }));
}

{
  const server = tls.createServer({
    allowHalfOpen: true,
    pauseOnConnect: true,
    ...options
  }, common.mustCall((socket: Socket) => {
    assert.strictEqual(socket.allowHalfOpen, true);
    assert.strictEqual(socket.isPaused(), true);
    socket.on('end', socket.end);
  }));

  assert.strictEqual(server.allowHalfOpen, true);
  assert.strictEqual(server.pauseOnConnect, true);

  server.listen(0, common.mustCall(() => {
    const socket = tls.connect({
      port: (server.address() as AddressInfo).port,
      rejectUnauthorized: false
    }, common.mustCall(() => {
      socket.end();
    }));

    socket.on('close', () => {
      server.close();
    });
  }));
}
