// Port of test/parallel/test-net-listen-twice.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { console } from "native:console";
import process from "native:process";
import { setImmediate } from "native:timers";
import "native:string";
import * as common from "../common/index.ts";
import net from "native:net";
import cluster from "native:cluster";
import assert from "native:assert";

if (cluster.isPrimary) {
  const worker = cluster.fork();
  worker.on('exit', common.mustCall((code) => {
    assert.ok(code === 0);
  }));
} else {
  const server = net.createServer();
  server.listen();
  try {
    // Currently, we can call `listen` twice in cluster worker,
    // if we can not call `listen` twice in the future,
    // just skip this test.
    server.listen();
  } catch (e) {
    console.error(e);
    process.exit(0);
  }
  let i = 0;
  process.on('internalMessage', (msg) => {
    if (msg.cmd === 'NODE_CLUSTER') {
      if (++i === 2) {
        setImmediate(() => {
          server.close(() => {
            process.disconnect();
          });
        });
      }
    }
  });
  // Must only call once
  server.on('listening', common.mustCall());
}
