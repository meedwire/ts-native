// Port of test/parallel/test-net-connect-nodelay.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: socket._handle / server._handle (the libuv handle and its methods).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const truthyValues = [true, 1, 'true', {}, []];
const falseyValues = [false, 0, ''];
const genSetNoDelay = (desiredArg: boolean) => (enable: unknown) => {
  assert.strictEqual(enable, desiredArg);
};

for (const value of truthyValues) {
  const server = net.createServer();

  server.listen(0, common.mustCall(function() {
    const port = (server.address() as AddressInfo).port;

    const client: import("native:net").Socket = net.connect(
      { port, noDelay: value },
      common.mustCall(() => client.end())
    );

    client._handle.setNoDelay = common.mustCall(genSetNoDelay(true));

    client.on('end', common.mustCall(function() {
      server.close();
    }));
  }));
}

for (const value of falseyValues) {
  const server = net.createServer();

  server.listen(0, common.mustCall(function() {
    const port = (server.address() as AddressInfo).port;

    const client: import("native:net").Socket = net.connect(
      { port, noDelay: value },
      common.mustCall(() => client.end())
    );

    client._handle.setNoDelay = common.mustNotCall();

    client.on('end', common.mustCall(function() {
      server.close();
    }));
  }));
}
