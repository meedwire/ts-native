// Port of test/parallel/test-tls-server-connection-server.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const server = tls.createServer(options, function(s: { end: (arg0: string) => void; }) {
  s.end('hello');
}).listen(0, function() {
  const opts = {
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false
  };

  server.on('connection', common.mustCall(function(socket: Socket) {
    assert.strictEqual(socket.server, server);
    server.close();
  }));

  const client = tls.connect(opts, function() {
    client.end();
  });
});
