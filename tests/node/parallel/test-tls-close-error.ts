// Port of test/parallel/test-tls-close-error.js (Node v22.22.2): requires are native:* imports and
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
  cert: fixtures.readKey('agent1-cert.pem')
}, common.mustNotCall()).listen(0, common.mustCall(function(this: import("native:net").Server) {
  const c = tls.connect((this.address() as AddressInfo).port, common.mustNotCall());

  c.on('error', common.mustCall());

  c.on('close', common.mustCall(function(err) {
    assert.ok(err);
    server.close();
  }));
}));
