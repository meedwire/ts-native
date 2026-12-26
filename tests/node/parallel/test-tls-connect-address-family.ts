// Port of test/parallel/test-tls-connect-address-family.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a listener's this is its emitter (Node calls it so).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

if (!common.hasIPv6)
  common.skip('no IPv6 support');

import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";
import tls from "native:tls";
import dns from "native:dns";

function runTest() {
  tls.createServer({
    cert: fixtures.readKey('agent1-cert.pem'),
    key: fixtures.readKey('agent1-key.pem'),
  }).on('connection', common.mustCall(function(this: import("native:tls").Server) {
    this.close();
  })).listen(0, '::1', common.mustCall(function(this: import("native:net").Server) {
    const options = {
      host: 'localhost',
      port: (this.address() as AddressInfo).port,
      family: 6,
      rejectUnauthorized: false,
    };
    // Will fail with ECONNREFUSED if the address family is not honored.
    tls.connect(options).once('secureConnect', common.mustCall(function(this: import("native:tls").TLSSocket) {
      assert.strictEqual(this.remoteAddress, '::1');
      this.destroy();
    }));
  }));
}

dns.lookup('localhost', {
  family: 6, all: true
}, common.mustCall((err, addresses) => {
  if (err) {
    if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN')
      common.skip('localhost does not resolve to ::1');

    throw err;
  }

  if (addresses.some((val) => val.address === '::1'))
    runTest();
  else
    common.skip('localhost does not resolve to ::1');
}));
