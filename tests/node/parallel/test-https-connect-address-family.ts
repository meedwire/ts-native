// Port of test/parallel/test-https-connect-address-family.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a listener's this is its emitter (Node calls it so).
// Test that the family option of https.get is honored.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

if (!common.hasIPv6)
  common.skip('no IPv6 support');

import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";
import https from "native:https";

{
  // Test that `https` machinery passes host name, and receives IP.
  const hostAddrIPv6 = '::1';
  const HOSTNAME = 'dummy';
  https.createServer({
    cert: fixtures.readKey('agent1-cert.pem'),
    key: fixtures.readKey('agent1-key.pem'),
  }, common.mustCall(function(this: import("native:http").Server, req: IncomingMessage, res: ServerResponse) {
    this.close();
    res.end();
  })).listen(0, hostAddrIPv6, common.mustCall(function(this: import("native:http").Server) {
    const options: import("native:https").RequestOptions = {
      host: HOSTNAME,
      port: (this.address() as AddressInfo).port,
      family: 6,
      rejectUnauthorized: false,
      lookup: common.mustCall((addr, opt, cb) => {
        assert.strictEqual(addr, HOSTNAME);
        assert.strictEqual(opt.family, 6);
        cb(null, hostAddrIPv6, opt.family);
      })
    };
    // Will fail with ECONNREFUSED if the address family is not honored.
    https.get(options, common.mustCall(function(this: import("native:http").ClientRequest) {
      assert.strictEqual(this.socket!.remoteAddress, hostAddrIPv6);
      this.destroy();
    }));
  }));
}
