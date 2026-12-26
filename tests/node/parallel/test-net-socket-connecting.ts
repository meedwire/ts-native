// Port of test/parallel/test-net-socket-connecting.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const server: import("native:net").Server = net.createServer((conn: Socket) => {
  conn.end();
  server.close();
}).listen(0, () => {
  const client: Socket = net.connect((server.address() as AddressInfo).port, () => {
    assert.strictEqual(client.connecting, false);

    // Legacy getter
    assert.strictEqual(client._connecting, false);
    client.end();
  });
  assert.strictEqual(client.connecting, true);

  // Legacy getter
  assert.strictEqual(client._connecting, true);
});
