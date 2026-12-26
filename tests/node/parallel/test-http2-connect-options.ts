// Port of test/parallel/test-http2-connect-options.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: common/net hasMultiLocalhost (internalBinding('tcp_wrap')).
// Flags: --expose-internals
import { console } from "native:console";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import { hasMultiLocalhost } from "../common/net.ts";
if (!hasMultiLocalhost()) {
  common.skip('platform-specific test.');
}

import http2 from "native:http2";
import assert from "native:assert";

const server = http2.createServer((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  console.log(`Connect from: ${req.connection.remoteAddress}`);
  assert.strictEqual(req.connection.remoteAddress, '127.0.0.2');

  req.on('end', common.mustCall(() => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(`You are from: ${req.connection.remoteAddress}`);
  }));
  req.resume();
});

server.listen(0, '127.0.0.1', common.mustCall(() => {
  const options = { localAddress: '127.0.0.2', family: 4 };

  const client = http2.connect(
    'http://localhost:' + (server.address() as AddressInfo).port,
    options
  );
  const req = client.request({
    ':path': '/'
  });
  req.on('data', () => req.resume());
  req.on('end', common.mustCall(function() {
    client.close();
    req.close();
    server.close();
  }));
  req.end();
}));
