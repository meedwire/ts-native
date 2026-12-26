// Port of test/parallel/test-http-client-set-timeout.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Test that the `'timeout'` event is emitted exactly once if the `timeout`
// option and `request.setTimeout()` are used together.
import { setTimeout } from "native:timers";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import { expectsError, mustCall } from "../common/index.ts";
import { strictEqual } from "native:assert";
import { createServer, get } from "native:http";

const server = createServer(() => {
  // Never respond.
});

server.listen(0, mustCall(() => {
  const req = get({
    port: (server.address() as AddressInfo).port,
    timeout: 2000,
  });

  req.setTimeout(1000);

  req.on('socket', mustCall((socket: Socket) => {
    strictEqual(socket.timeout, 2000);

    socket.on('connect', mustCall(() => {
      strictEqual(socket.timeout, 1000);

      // Reschedule the timer to not wait 1 sec and make the test finish faster.
      socket.setTimeout(10);
      strictEqual(socket.timeout, 10);
    }));
  }));

  req.on('error', expectsError({
    name: 'Error',
    code: 'ECONNRESET',
    message: 'socket hang up'
  }));

  req.on('close', mustCall(() => {
    strictEqual(req.destroyed, true);
    server.close();
  }));

  req.on('timeout', mustCall(() => {
    strictEqual(req.socket!.listenerCount('timeout'), 1);
    req.destroy();
  }));
}));
