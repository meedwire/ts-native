// Port of test/parallel/test-http-client-override-global-agent.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = new http.Server(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.end('Hello, World!');
}));

server.listen(0, common.mustCall(() => {
  const agent = new http.Agent();
  const name = agent.getName({ port: (server.address() as AddressInfo).port });
  http.globalAgent = agent;

  makeRequest();
  assert(name in agent.sockets); // Agent has indeed been used
}));

function makeRequest() {
  const req = http.get({
    port: (server.address() as AddressInfo).port
  });
  req.on('close', () => {
    assert.strictEqual(req.destroyed, true);
    server.close();
  });
}
