// Port of test/parallel/test-http-client-request-options.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: a property the test adds to an object goes through Object.assign (the same object, the same write).
import { URL } from "native:url";
import "native:string";
import type { AddressInfo } from "native:net";
import type { IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const headers = { foo: 'Bar' };
const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  assert.strictEqual(req.url, '/ping?q=term');
  assert.strictEqual(req.headers?.foo, headers.foo);
  req.resume();
  req.on('end', () => {
    res.writeHead(200);
    res.end('pong');
  });
}));

server.listen(0, common.localhostIPv4, () => {
  const { address, port } = server.address() as AddressInfo;
  const url = new URL(`http://${address}:${port}/ping?q=term`);
  Object.assign(url, { headers: headers });
  const clientReq = http.request(url);
  clientReq.on('close', common.mustCall(() => {
    server.close();
  }));
  clientReq.end();
});
