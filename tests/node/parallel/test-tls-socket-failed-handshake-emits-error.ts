// Port of test/parallel/test-tls-socket-failed-handshake-emits-error.js (Node v22.22.2): requires are native:* imports and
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
import assert from "native:assert";

const bonkers = Buffer.alloc(1024, 42);

const server: import("native:net").Server = net.createServer(function(c) {
  setTimeout(function() {
    const s = new tls.TLSSocket(c, {
      isServer: true,
      server: server
    });

    s.on('error', common.mustCall(function(e) {
      assert.ok(e instanceof Error,
                'Instance of Error should be passed to error handler');
      assert.ok(
        /SSL routines:[^:]*:wrong version number/.test(
          e.message),
        'Expecting SSL unknown protocol');
    }));

    s.on('close', function() {
      server.close();
      s.destroy();
    });
  }, common.platformTimeout(200));
}).listen(0, function(this: import("native:net").Server) {
  const c: import("native:net").Socket = net.connect({ port: (this.address() as AddressInfo).port }, function() {
    c.write(bonkers);
  });
});
