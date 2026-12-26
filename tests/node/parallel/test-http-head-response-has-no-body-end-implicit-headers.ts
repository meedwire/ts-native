// Port of test/parallel/test-http-head-response-has-no-body-end-implicit-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";

// This test is to make sure that when the HTTP server
// responds to a HEAD request with data to res.end,
// it does not send any body but the response is sent
// anyway.

const server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  res.end('FAIL'); // broken: sends FAIL from hot path.
});
server.listen(0);

server.on('listening', common.mustCall(function(this: import("native:http").Server) {
  const req = http.request({
    port: (this.address() as AddressInfo).port,
    method: 'HEAD',
    path: '/'
  }, common.mustCall(function(res: IncomingMessage) {
    res.on('end', common.mustCall(function() {
      server.close();
    }));
    res.resume();
  }));
  req.end();
}));
