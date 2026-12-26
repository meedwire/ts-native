// Port of test/parallel/test-net-socket-write-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: invalid arguments are passed on purpose (@ts-expect-error: the test checks the error they cause).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";
import assert from "native:assert";

const server = net.createServer().listen(0, connectToServer);

function connectToServer(this: import("native:net").Server) {
  const client: import("native:net").Socket = net.createConnection((this.address() as AddressInfo).port, () => {
    client.on('error', common.mustNotCall());
    assert.throws(() => {
      // @ts-expect-error: a number chunk on purpose (ERR_INVALID_ARG_TYPE).
      client.write(1337);
    }, {
      code: 'ERR_INVALID_ARG_TYPE',
      name: 'TypeError'
    });

    client.destroy();
  })
  .on('close', () => server.close());
}
