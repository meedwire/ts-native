// Port of test/parallel/test-http-client-set-timeout-after-end.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Test https://github.com/nodejs/node/issues/25499 fix.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import { mustCall } from "../common/index.ts";

import { Agent, createServer, get } from "native:http";
import { strictEqual } from "native:assert";

const server = createServer(mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end();
}));

server.listen(0, () => {
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const port = (server.address() as AddressInfo).port;

  let socket: Socket;

  const req: import("native:http").ClientRequest = get({ agent, port }, (res: IncomingMessage) => {
    res.on('end', () => {
      strictEqual(req.setTimeout(0), req);
      strictEqual(socket.listenerCount('timeout'), 1);
      agent.destroy();
      server.close();
    });
    res.resume();
  });

  req.on('socket', (sock) => {
    socket = sock;
  });
});
