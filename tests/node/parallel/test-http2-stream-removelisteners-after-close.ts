// Port of test/parallel/test-http2-stream-removelisteners-after-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";

// Regression test for https://github.com/nodejs/node/issues/29457:
// HTTP/2 stream event listeners can be added and removed after the
// session has been destroyed.

const server = http2.createServer((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  res.end('Hi!\n');
});

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const headers = { ':path': '/' };
  const req = client.request(headers);

  req.on('close', common.mustCall(() => {
    req.removeAllListeners();
    req.on('priority', common.mustNotCall());
    server.close();
  }));

  req.on('priority', common.mustNotCall());
  req.on('error', common.mustCall());

  client.destroy();
}));
