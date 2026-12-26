// Port of test/parallel/test-http-client-finished.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import { finished } from "native:stream";

{
  // Test abort before finished.

  const server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
    res.write('asd');
  });

  server.listen(0, common.mustCall(function(this: import("native:http").Server) {
    http.request({
      port: (this.address() as AddressInfo).port
    })
    .on('response', (res: IncomingMessage) => {
      res.on('readable', () => {
        res.destroy();
      });
      finished(res, common.mustCall(() => {
        server.close();
      }));
    })
    .end();
  }));
}
