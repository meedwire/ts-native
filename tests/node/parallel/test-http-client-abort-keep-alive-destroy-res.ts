// Port of test/parallel/test-http-client-abort-keep-alive-destroy-res.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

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

  const req = http.get({ agent, port }, common.mustCall((res: IncomingMessage) => {
    res.resume();
    res.on('end', () => {
      res.destroy();

      http.get({ agent, port }, common.mustCall((res: IncomingMessage) => {
        res.resume();
        assert.strictEqual(socketsCreated, 1);
        agent.destroy();
        server.close();
      }));
    });
  }));
  req.end();
}));
