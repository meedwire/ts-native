// Port of test/parallel/test-http-client-agent-abort-close-event.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer(common.mustNotCall());

const keepAliveAgent = new http.Agent({ keepAlive: true });

server.listen(0, common.mustCall(() => {
  const req = http.get({
    port: (server.address() as AddressInfo).port,
    agent: keepAliveAgent
  });

  req
    .on('socket', common.mustNotCall())
    .on('response', common.mustNotCall())
    .on('close', common.mustCall(() => {
      assert.strictEqual(req.destroyed, true);
      server.close();
      keepAliveAgent.destroy();
    }))
    .abort();
}));
