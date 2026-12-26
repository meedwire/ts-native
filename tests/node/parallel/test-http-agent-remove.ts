// Port of test/parallel/test-http-agent-remove.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import { mustCall } from "../common/index.ts";

import http from "native:http";
import { strictEqual } from "native:assert";

const server = http.createServer(mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.flushHeaders();
}));

server.listen(0, mustCall(() => {
  const req: import("native:http").ClientRequest = http.get({
    port: (server.address() as AddressInfo).port
  }, mustCall(() => {
    const { socket } = req;
    socket!.emit('agentRemove');
    strictEqual(socket!._httpMessage, req);
    socket!.destroy();
    server.close();
  }));
}));
