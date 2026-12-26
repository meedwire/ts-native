// Port of test/parallel/test-http2-compat-write-head-destroyed.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";

// Check that writeHead, write and end do not crash in compatibility mode

const server = http2.createServer(common.mustCall((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  // Destroy the stream first
  req.stream.destroy();

  res.writeHead(200);
  res.write('hello ');
  res.end('world');
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  const req = client.request();
  req.on('response', common.mustNotCall());
  req.on('close', common.mustCall((arg) => {
    client.close();
    server.close();
  }));
  req.resume();
}));
