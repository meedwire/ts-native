// Port of test/parallel/test-http-server-de-chunked-trailer.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

// This test ensures that a Trailer header is set only when a chunked transfer
// encoding is used.

import assert from "native:assert";
import http from "native:http";

const server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Trailer', 'baz');
  const trailerInvalidErr = {
    code: 'ERR_HTTP_TRAILER_INVALID',
    message: 'Trailers are invalid with this transfer encoding',
    name: 'Error'
  };
  assert.throws(() => res.writeHead(200, { 'Content-Length': '2' }),
                trailerInvalidErr);
  res.removeHeader('Trailer');
  res.end('ok');
}));
server.listen(0, common.mustCall(() => {
  http.get({ port: (server.address() as AddressInfo).port }, common.mustCall((res: IncomingMessage) => {
    assert.strictEqual(res.statusCode, 200);
    let buf = '';
    res.on('data', (chunk) => {
      buf += chunk;
    }).on('end', common.mustCall(() => {
      assert.strictEqual(buf, 'ok');
    }));
    server.close();
  }));
}));
