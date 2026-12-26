// Port of test/parallel/test-http-request-method-delete-payload.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

import assert from "native:assert";
import http from "native:http";

const data = 'PUT / HTTP/1.1\r\n\r\n';

const server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  req.on('data', function(chunk) {
    assert.strictEqual(chunk, Buffer.from(data));
  });
  res.setHeader('Content-Type', 'text/plain');
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    if (req.rawHeaders[i].toLowerCase() === 'host') continue;
    if (req.rawHeaders[i].toLowerCase() === 'connection') continue;
    res.write(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`);
  }
  res.end();
})).unref();

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const req = http.request({ method: 'DELETE', port }, function(res: IncomingMessage) {
    res.resume();
  });

  req.write(data);
  req.end();
}));
