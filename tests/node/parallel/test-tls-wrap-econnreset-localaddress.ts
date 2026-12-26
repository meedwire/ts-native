// Port of test/parallel/test-tls-wrap-econnreset-localaddress.js (Node v22.22.2): requires are native:* imports and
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

  let errored = false;
  // @ts-expect-error: Node's test passes the host where the listener goes; tls.connect ignores a non-function
  tls.connect({
    port: port,
    family: 4,
    localAddress: common.localhostIPv4
  }, common.localhostIPv4)
    .once('error', common.mustCall((e) => {
      assert.strictEqual(e.code, 'ECONNRESET');
      assert.strictEqual(e.path, undefined);
      assert.strictEqual(e.host, undefined);
      assert.strictEqual(e.port, port);
      assert.strictEqual(e.localAddress, common.localhostIPv4);
      server.close();
      errored = true;
    }))
    .on('close', common.mustCall(() => {
      assert.strictEqual(errored, true);
    }));
}));
