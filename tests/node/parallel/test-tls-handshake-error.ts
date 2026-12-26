// Port of test/parallel/test-tls-handshake-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

import * as fixtures from "../common/fixtures.ts";

const server: import("native:tls").Server = tls.createServer({
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
  rejectUnauthorized: true
}, common.mustNotCall()).listen(0, common.mustCall(function(this: import("native:net").Server) {
  assert.throws(() => {
    tls.connect({
      port: (this.address() as AddressInfo).port,
      ciphers: 'no-such-cipher'
    }, common.mustNotCall());
  }, /no cipher match/i);

  server.close();
}));
