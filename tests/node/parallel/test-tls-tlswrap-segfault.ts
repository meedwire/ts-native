// Port of test/parallel/test-tls-tlswrap-segfault.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: the TLSSocket's TLSWrap handle (client.ssl.fd).
import { setImmediate } from "native:timers";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";

// This test ensures that Node.js doesn't incur a segfault while accessing
// TLSWrap fields after the parent handle was destroyed.
// https://github.com/nodejs/node/issues/5108

import assert from "native:assert";
import tls from "native:tls";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const server = tls.createServer(options, function(s) {
  s.end('hello');
}).listen(0, function(this: import("native:net").Server) {
  const opts = {
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false
  };
  const client: import("native:tls").TLSSocket = tls.connect(opts, function() {
    putImmediate(client);
  });
  client.resume();
});

function putImmediate(client) {
  setImmediate(function() {
    if (client.ssl) {
      const fd = client.ssl.fd;
      assert(!!fd);
      putImmediate(client);
    } else {
      server.close();
    }
  });
}
