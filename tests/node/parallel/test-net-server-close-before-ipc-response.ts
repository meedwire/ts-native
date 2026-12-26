// Port of test/parallel/test-net-server-close-before-ipc-response.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import { setImmediate } from "native:timers";
import "native:string";
import * as common from "../common/index.ts";
import net from "native:net";
import cluster from "native:cluster";

// Process should exit
if (cluster.isPrimary) {
  cluster.fork();
} else {
  const send = process.send;
  process.send = function(message: { act: string; }) {
    // listenOnPrimaryHandle in net.js should call handle.close()
    if (message.act === 'close') {
      setImmediate(() => {
        process.disconnect();
      });
    }
    return send!.apply(this, arguments);
  };
  net.createServer().listen(0, common.mustNotCall()).close();
}
