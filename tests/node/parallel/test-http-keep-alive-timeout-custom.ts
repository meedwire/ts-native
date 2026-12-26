// Port of test/parallel/test-http-keep-alive-timeout-custom.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  const body = 'hello world\n';

  res.writeHead(200, {
    'Content-Length': body.length,
    'Keep-Alive': 'timeout=50'
  });
  res.write(body);
  res.end();
}));
server.keepAliveTimeout = 12010;

const agent = new http.Agent({ maxSockets: 1, keepAlive: true });

server.listen(0, common.mustCall(function(this: import("native:http").Server) {
  http.get({
    path: '/', port: (this.address() as AddressInfo).port, agent: agent
  }, common.mustCall((response: IncomingMessage) => {
    response.resume();
    assert.strictEqual(
      response.headers['keep-alive'], 'timeout=50');
    server.close();
    agent.destroy();
  }));
}));
