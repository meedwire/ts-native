// Port of test/parallel/test-http2-compat-write-head-after-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) { common.skip('missing crypto'); };
import h2 from "native:http2";

const server = h2.createServer((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  const stream = req.stream;
  stream.close();
  res.writeHead(200, { 'content-type': 'text/plain' });
});

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const client = h2.connect(`http://localhost:${port}`);
  const req = client.request({ ':path': '/' });
  req.on('response', common.mustNotCall('head after close should not be sent'));
  req.on('end', common.mustCall(() => {
    client.close();
    server.close();
  }));
  req.end();
}));
