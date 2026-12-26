// Port of test/parallel/test-tls-server-failed-handshake-emits-clienterror.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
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


const server = tls.createServer({})
  .listen(0, function() {
    const c: import("native:net").Socket = net.connect({ port: (this.address() as AddressInfo).port }, function() {
      c.write(bonkers);
    });

  }).on('tlsClientError', common.mustCall(function(e) {
    assert.ok(e instanceof Error,
              'Instance of Error should be passed to error handler');
    assert.ok(
      /SSL routines:[^:]*:wrong version number/.test(
        e.message),
      'Expecting SSL unknown protocol');

    server.close();
  }));
