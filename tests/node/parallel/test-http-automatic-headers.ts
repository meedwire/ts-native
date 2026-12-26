// Port of test/parallel/test-http-automatic-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.setHeader('X-Date', 'foo');
  res.setHeader('X-Connection', 'bar');
  res.setHeader('X-Content-Length', 'baz');
  res.end();
}));
server.listen(0);

server.on('listening', common.mustCall(() => {
  const agent = new http.Agent({ port: (server.address() as AddressInfo).port, maxSockets: 1 });
  http.get({
    port: (server.address() as AddressInfo).port,
    path: '/hello',
    agent: agent
  }, common.mustCall((res: IncomingMessage) => {
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.headers['x-date'], 'foo');
    assert.strictEqual(res.headers['x-connection'], 'bar');
    assert.strictEqual(res.headers['x-content-length'], 'baz');
    assert(res.headers.date);
    assert.strictEqual(res.headers.connection, 'keep-alive');
    assert.strictEqual(res.headers['content-length'], '0');
    server.close();
    agent.destroy();
  }));
}));
