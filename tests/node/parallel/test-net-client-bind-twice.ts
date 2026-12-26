// Port of test/parallel/test-net-client-bind-twice.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that net.connect() from a used local port throws EADDRINUSE.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const server1 = net.createServer(common.mustNotCall());
server1.listen(0, common.localhostIPv4, common.mustCall(() => {
  const server2 = net.createServer(common.mustNotCall());
  server2.listen(0, common.localhostIPv4, common.mustCall(() => {
    const client = net.connect({
      host: common.localhostIPv4,
      port: (server1.address() as AddressInfo).port,
      localAddress: common.localhostIPv4,
      localPort: (server2.address() as AddressInfo).port
    }, common.mustNotCall());

    client.on('error', common.mustCall((err) => {
      assert.strictEqual(err.code, 'EADDRINUSE');
      server1.close();
      server2.close();
    }));
  }));
}));
