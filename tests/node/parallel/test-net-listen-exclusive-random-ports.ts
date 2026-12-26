// Port of test/parallel/test-net-listen-exclusive-random-ports.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import "../common/index.ts";
import assert from "native:assert";
import cluster from "native:cluster";
import net from "native:net";

if (cluster.isPrimary) {
  const worker1 = cluster.fork();

  worker1.on('message', function(port1) {
    assert.strictEqual(port1, port1 | 0,
                       `first worker could not listen on port ${port1}`);
    const worker2 = cluster.fork();

    worker2.on('message', function(port2) {
      assert.strictEqual(port2, port2 | 0,
                         `second worker could not listen on port ${port2}`);
      assert.notStrictEqual(port1, port2);
      worker1.kill();
      worker2.kill();
    });
  });
} else {
  const server = net.createServer(() => {});

  server.on('error', function(err) {
    process.send(err.code);
  });

  server.listen({
    port: 0,
    exclusive: true
  }, function() {
    process.send((server.address() as AddressInfo).port);
  });
}
