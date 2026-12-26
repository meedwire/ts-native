// Port of test/parallel/test-tls-writewrap-leak.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import net from "native:net";
import tls from "native:tls";

const server: import("native:net").Server = net.createServer(common.mustCall((c) => {
  c.destroy();
})).listen(0, common.mustCall(() => {
  const c = tls.connect({ port: (server.address() as AddressInfo).port });
  c.on('error', () => {
    // Otherwise `.write()` callback won't be invoked.
    c._undestroy();
  });

  c.write('hello', common.mustCall((err) => {
    assert.strictEqual(err!.code, 'ECANCELED');
    server.close();
  }));
}));
