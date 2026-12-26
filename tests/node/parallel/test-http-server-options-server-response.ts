// Port of test/parallel/test-http-server-options-server-response.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the res callback parameter is annotated with the subclass the server option creates (Node leaves it untyped).
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
/**
 * This test covers new http.Server({ ServerResponse }) option:
 * With ServerResponse option the server should use
 * the new class for creating res Object instead of the default
 * http.ServerResponse.
 */
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

class MyServerResponse extends http.ServerResponse {
  status(code: number) {
    return this.writeHead(code, { 'Content-Type': 'text/plain' });
  }
}

const server = new http.Server({
  ServerResponse: MyServerResponse
}, common.mustCall(function(req: IncomingMessage, res: MyServerResponse) {
  res.status(200);
  res.end();
}));
server.listen();

server.on('listening', function makeRequest(this: import("native:http").Server) {
  http.get({ port: (this.address() as AddressInfo).port }, (res: IncomingMessage) => {
    assert.strictEqual(res.statusCode, 200);
    res.on('end', () => {
      server.close();
    });
    res.resume();
  });
});
