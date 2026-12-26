// Port of test/parallel/test-tls-delayed-attach-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import tls from "native:tls";
import net from "native:net";
import * as fixtures from "../common/fixtures.ts";

const bonkers = Buffer.alloc(1024, 42);

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const server: import("native:net").Server = net.createServer(common.mustCall(function(c) {
  setTimeout(common.mustCall(function() {
    const s = new tls.TLSSocket(c, {
      isServer: true,
      secureContext: tls.createSecureContext(options)
    });

    s.on('_tlsError', common.mustCall());

    s.on('close', function() {
      server.close();
      s.destroy();
    });
  }), 200);
})).listen(0, function(this: import("native:net").Server) {
  const c: import("native:net").Socket = net.connect({ port: (this.address() as AddressInfo).port }, function() {
    c.write(bonkers);
  });
});
