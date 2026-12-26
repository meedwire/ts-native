// Port of test/parallel/test-net-connect-keepalive.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: socket._handle / server._handle (the libuv handle and its methods).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const truthyValues = [true, 1, 'true', {}, []];
const delays = [[123, 0], [456123, 456], [-123000, 0], [undefined, 0]];
const falseyValues = [false, 0, ''];

const genSetKeepAlive = (desiredEnable: boolean, desiredDelay: number | undefined) => (enable: unknown, delay: unknown) => {
  assert.strictEqual(enable, desiredEnable);
  assert.strictEqual(delay, desiredDelay);
};

for (const value of truthyValues) {
  for (const delay of delays) {
    const server = net.createServer();

    server.listen(0, common.mustCall(function() {
      const port = (server.address() as AddressInfo).port;

      const client: import("native:net").Socket = net.connect(
        { port, keepAlive: value, keepAliveInitialDelay: delay[0] },
        common.mustCall(() => client.end())
      );

      client._handle.setKeepAlive = common.mustCall(
        genSetKeepAlive(true, delay[1])
      );

      client.on('end', common.mustCall(function() {
        server.close();
      }));
    }));
  }
}

for (const value of falseyValues) {
  const server = net.createServer();

  server.listen(0, common.mustCall(function() {
    const port = (server.address() as AddressInfo).port;

    const client: import("native:net").Socket = net.connect(
      { port, keepAlive: value },
      common.mustCall(() => client.end())
    );

    client._handle.setKeepAlive = common.mustNotCall();

    client.on('end', common.mustCall(function() {
      server.close();
    }));
  }));
}
