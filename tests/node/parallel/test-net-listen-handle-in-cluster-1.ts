// Port of test/parallel/test-net-listen-handle-in-cluster-1.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Oracle limitation (fails in Node as a port): an ES module main loads asynchronously, so in the worker the
// primary's handle message arrives before process.on('message') is registered (the CommonJS original registers
// it synchronously at startup). The upstream .js passes.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";
import cluster from "native:cluster";

// Test if the worker can listen with handle successfully
if (cluster.isPrimary) {
  const worker = cluster.fork();
  const server = net.createServer();
  worker.on('online', common.mustCall(() => {
    server.listen(common.mustCall(() => {
      // Send the server to worker
      worker.send(null, server);
    }));
  }));
  worker.on('exit', common.mustCall(() => {
    server.close();
  }));
} else {
  // The `got` function of net.Server will create a TCP server by listen(handle)
  // See lib/internal/child_process.js
  process.on('message', common.mustCall((_, server) => {
    assert.strictEqual(server instanceof net.Server, true);
    process.exit(0);
  }));
}
