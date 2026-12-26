// Port of test/parallel/test-http2-options-server-response.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the res callback parameter is annotated with the subclass the server option creates (Node leaves it untyped).
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import h2 from "native:http2";

class MyServerResponse extends h2.Http2ServerResponse {
  status(code: number) {
    return this.writeHead(code, { 'Content-Type': 'text/plain' });
  }
}

const server = h2.createServer({
  Http2ServerResponse: MyServerResponse
}, (req: import("native:http2").Http2ServerRequest, res: MyServerResponse) => {
  res.status(200);
  res.end();
});
server.listen(0);

server.on('listening', common.mustCall(() => {

  const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request({ ':path': '/' });

  req.on('response', common.mustCall());

  req.resume();
  req.on('end', common.mustCall(() => {
    server.close();
    client.destroy();
  }));
}));
