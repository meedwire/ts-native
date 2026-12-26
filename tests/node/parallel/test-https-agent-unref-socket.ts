// Port of test/parallel/test-https-agent-unref-socket.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import __node_assert from "native:assert";
import __node_net from "native:net";
import __node_child_process from "native:child_process";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import https from "native:https";

if (process.argv[2] === 'localhost') {
  const request = https.get('https://localhost:' + process.argv[3]);

  request.on('socket', (socket: Socket) => {
    socket.unref();
  });
} else {
  const assert: typeof __node_assert = __node_assert;
  const net = __node_net;
  const server = net.createServer();
  server.listen(0);
  server.on('listening', () => {
    const port = (server.address() as AddressInfo).port;
    const { fork } = __node_child_process;
    // Node stringifies the child's arguments.
    const child = fork(process.argv[1], ['localhost', String(port)], {});
    child.on('close', (exit_code: unknown) => {
      server.close();
      assert.strictEqual(exit_code, 0);
    });
  });
}
