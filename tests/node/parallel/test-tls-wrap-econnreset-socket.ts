// Port of test/parallel/test-tls-wrap-econnreset-socket.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import net from "native:net";
import tls from "native:tls";

const server: import("native:net").Server = net.createServer((c) => {
  c.end();
}).listen(common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;

  const socket = new net.Socket();

  let errored = false;
  tls.connect({ socket })
    .once('error', common.mustCall((e) => {
      assert.strictEqual(e.code, 'ECONNRESET');
      assert.strictEqual(e.path, undefined);
      assert.strictEqual(e.host, undefined);
      assert.strictEqual(e.port, undefined);
      assert.strictEqual(e.localAddress, undefined);
      errored = true;
      server.close();
    }))
    .on('close', common.mustCall(() => {
      assert.strictEqual(errored, true);
    }));

  socket.connect(port);
}));
