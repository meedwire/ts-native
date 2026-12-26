// Port of test/parallel/test-http-server-client-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";

import http from "native:http";
import net from "native:net";

const server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  res.end();
}));

server.on('clientError', common.mustCall(function(err, socket) {
  assert.strictEqual(err instanceof Error, true);
  assert.strictEqual(err.code, 'HPE_INVALID_METHOD');
  assert.strictEqual(err.bytesParsed, 1);
  assert.strictEqual(err.message, 'Parse Error: Invalid method encountered');
  assert.strictEqual(err.rawPacket!.toString(), 'Oopsie-doopsie\r\n');

  socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');

  server.close();
}));

server.listen(0, function(this: import("native:http").Server) {
  function next() {
    // Invalid request
    const client = net.connect((server.address() as AddressInfo).port);
    client.end('Oopsie-doopsie\r\n');

    let chunks = '';
    client.on('data', function(chunk) {
      chunks += chunk;
    });
    client.once('end', function() {
      assert.strictEqual(chunks, 'HTTP/1.1 400 Bad Request\r\n\r\n');
    });
  }

  // Normal request
  http.get({ port: (this.address() as AddressInfo).port, path: '/' }, function(res: IncomingMessage) {
    assert.strictEqual(res.statusCode, 200);
    res.resume();
    res.once('end', next);
  });
});
