// Port of test/parallel/test-http-client-agent-end-close-event.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end('hello');
}));

const keepAliveAgent = new http.Agent({ keepAlive: true });

server.listen(0, common.mustCall(() => {
  const req = http.get({
    port: (server.address() as AddressInfo).port,
    agent: keepAliveAgent
  });

  req
    .on('response', common.mustCall((res: IncomingMessage) => {
      res
        .on('close', common.mustCall(() => {
          assert.strictEqual(req.destroyed, true);
          server.close();
          keepAliveAgent.destroy();
        }))
        .on('data', common.mustCall());
    }))
    .end();
}));
