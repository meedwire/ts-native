// Port of test/parallel/test-http-client-abort-keep-alive-queued-unix-socket.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the overriding createConnection takes the base method's parameters.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

let socketsCreated = 0;

class Agent extends http.Agent {
  createConnection(options: import("native:http").RequestOptions | number, oncreate?: (error: Error | null, socket: import("native:net").Socket) => void) {
    const socket = super.createConnection(options, oncreate);
    socketsCreated++;
    return socket;
  }
}

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => res.end());

const socketPath = common.PIPE;
import * as tmpdir from "../common/tmpdir.ts";
tmpdir.refresh();

server.listen(socketPath, common.mustCall(() => {
  const agent = new Agent({
    keepAlive: true,
    maxSockets: 1
  });

  http.get({ agent, socketPath }, (res: IncomingMessage) => res.resume());

  const req = http.get({ agent, socketPath }, common.mustNotCall());
  req.abort();

  http.get({ agent, socketPath }, common.mustCall((res: IncomingMessage) => {
    res.resume();
    assert.strictEqual(socketsCreated, 1);
    agent.destroy();
    server.close();
  }));
}));
