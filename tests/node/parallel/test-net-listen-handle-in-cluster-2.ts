// Port of test/parallel/test-net-listen-handle-in-cluster-2.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/test/binding.
// Flags: --expose-internals
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";
import cluster from "native:cluster";
const { internalBinding } = require('internal/test/binding');
const { TCP, constants: TCPConstants } = internalBinding('tcp_wrap');

// Test if the worker can listen with handle successfully
if (cluster.isPrimary) {
  cluster.fork();
} else {
  const handle = new TCP(TCPConstants.SOCKET);
  const errno = handle.bind('0.0.0.0', 0);
  assert.strictEqual(errno, 0);
  // Execute _listen2 instead of cluster._getServer in listenInCluster
  net.createServer().listen(handle, common.mustCall(() => {
    process.exit(0);
  }));
}
