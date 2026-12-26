// Port of test/parallel/test-http-outgoing-finished.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import { finished } from "native:stream";

import http from "native:http";
import assert from "native:assert";

const server: import("native:http").Server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  let closed = false;
  res
    .on('close', common.mustCall(() => {
      closed = true;
      finished(res, common.mustCall(() => {
        server.close();
      }));
    }))
    .end();
  finished(res, common.mustCall(() => {
    assert.strictEqual(closed, true);
  }));

}).listen(0, function(this: import("native:http").Server) {
  http
    .request({
      port: (this.address() as AddressInfo).port,
      method: 'GET'
    })
    .on('response', function(res: IncomingMessage) {
      res.resume();
    })
    .end();
});
