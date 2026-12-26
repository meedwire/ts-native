// Port of test/parallel/test-tls-junk-server.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { hasOpenSSL } from "../common/crypto.ts";

import assert from "native:assert";
import https from "native:https";
import net from "native:net";

const server = net.createServer(function(s) {
  s.once('data', function() {
    s.end('I was waiting for you, hello!', function() {
      s.destroy();
    });
  });
});

server.listen(0, function(this: import("native:net").Server) {
  const req = https.request({ port: (this.address() as AddressInfo).port });
  req.end();

  let expectedErrorMessage = new RegExp('wrong version number');
  if (hasOpenSSL(3, 2)) {
    expectedErrorMessage = new RegExp('packet length too long');
  };
  req.once('error', common.mustCall(function(err) {
    assert.match(err.message, expectedErrorMessage);
    server.close();
  }));
});
