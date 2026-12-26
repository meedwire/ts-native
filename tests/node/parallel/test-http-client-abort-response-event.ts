// Port of test/parallel/test-http-client-abort-response-event.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";
const server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  res.end();
});

server.listen(0, common.mustCall(function(this: import("native:http").Server) {
  const req = http.request({
    port: (this.address() as AddressInfo).port
  }, common.mustCall());

  req.on('abort', common.mustCall(function() {
    server.close();
  }));

  req.end();
  req.abort();

  req.emit('response', new http.IncomingMessage(new net.Socket()));
}));
