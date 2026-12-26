// Port of test/parallel/test-http-client-abort-keep-alive-queued-tcp-socket.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";


for (const destroyer of ['destroy', 'abort'] as const) {
  let socketsCreated = 0;

  class Agent extends http.Agent {
    createConnection(options: import("native:http").RequestOptions, oncreate?: (error: Error | null, socket: import("native:net").Socket) => void) {
      const socket = super.createConnection(options, oncreate);
      socketsCreated++;
      return socket;
    }
  }

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => res.end());

  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    const agent = new Agent({
      keepAlive: true,
      maxSockets: 1
    });

    http.get({ agent, port }, (res: IncomingMessage) => res.resume());

    const req = http.get({ agent, port }, common.mustNotCall());
    req[destroyer]();

    if (destroyer === 'destroy') {
      req.on('error', common.mustCall((err) => {
        assert.strictEqual(err.code, 'ECONNRESET');
      }));
    } else {
      req.on('error', common.mustNotCall());
    }

    http.get({ agent, port }, common.mustCall((res: IncomingMessage) => {
      res.resume();
      assert.strictEqual(socketsCreated, 1);
      agent.destroy();
      server.close();
    }));
  }));
}
