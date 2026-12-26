// Port of test/parallel/test-http-server-options-incoming-message.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the req callback parameter is annotated with the subclass the server option creates (Node leaves it untyped).
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
/**
 * This test covers new http.Server({ IncomingMessage }) option:
 * With IncomingMessage option the server should use
 * the new class for creating req Object instead of the default
 * http.IncomingMessage.
 */
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

class MyIncomingMessage extends http.IncomingMessage {
  getUserAgent() {
    return this.headers['user-agent'] || 'unknown';
  }
}

const server = http.createServer({
  IncomingMessage: MyIncomingMessage
}, common.mustCall(function(req: MyIncomingMessage, res: ServerResponse) {
  assert.strictEqual(req.getUserAgent(), 'node-test');
  res.statusCode = 200;
  res.end();
}));
server.listen();

server.on('listening', function makeRequest(this: import("native:http").Server) {
  http.get({
    port: (this.address() as AddressInfo).port,
    headers: {
      'User-Agent': 'node-test'
    }
  }, (res: IncomingMessage) => {
    assert.strictEqual(res.statusCode, 200);
    res.on('end', () => {
      server.close();
    });
    res.resume();
  });
});
