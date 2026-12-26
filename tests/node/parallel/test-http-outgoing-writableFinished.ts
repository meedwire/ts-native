// Port of test/parallel/test-http-outgoing-writableFinished.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server: import("native:http").Server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  assert.strictEqual(res.writableFinished, false);
  res
    .on('finish', common.mustCall(() => {
      assert.strictEqual(res.writableFinished, true);
      server.close();
    }))
    .end();
}));

server.listen(0);

server.on('listening', common.mustCall(function() {
  const clientRequest = http.request({
    port: (server.address() as AddressInfo).port,
    method: 'GET',
    path: '/'
  });

  assert.strictEqual(clientRequest.writableFinished, false);
  clientRequest
    .on('finish', common.mustCall(() => {
      assert.strictEqual(clientRequest.writableFinished, true);
    }))
    .end();
  assert.strictEqual(clientRequest.writableFinished, false);
}));
