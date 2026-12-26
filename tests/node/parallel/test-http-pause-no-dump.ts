// Port of test/parallel/test-http-pause-no-dump.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  req.once('data', common.mustCall(() => {
    req.pause();
    res.writeHead(200);
    res.end();
    res.on('finish', common.mustCall(() => {
      assert(!req._dumped);
    }));
  }));
}));
server.listen(0);

server.on('listening', common.mustCall(function(this: import("native:http").Server) {
  const req = http.request({
    port: (this.address() as AddressInfo).port,
    method: 'POST',
    path: '/'
  }, common.mustCall(function(res: IncomingMessage) {
    assert.strictEqual(res.statusCode, 200);
    res.resume();
    res.on('end', common.mustCall(() => {
      server.close();
    }));
  }));

  req.end(Buffer.allocUnsafe(1024));
}));
