// Port of test/parallel/test-http-client-aborted-event.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";

{
  let serverRes: ServerResponse;
  const server = new http.Server(function(req: IncomingMessage, res: ServerResponse) {
    res.write('Part of my res.');
    serverRes = res;
  });

  server.listen(0, common.mustCall(function(this: import("native:http").Server) {
    http.get({
      port: (this.address() as AddressInfo).port,
      headers: { connection: 'keep-alive' }
    }, common.mustCall(function(res: IncomingMessage) {
      server.close();
      serverRes.destroy();
      res.on('aborted', common.mustCall());
      res.on('error', common.expectsError({
        code: 'ECONNRESET'
      }));
    }));
  }));
}

{
  // Don't crash of no 'error' handler.
  let serverRes: ServerResponse;
  const server = new http.Server(function(req: IncomingMessage, res: ServerResponse) {
    res.write('Part of my res.');
    serverRes = res;
  });

  server.listen(0, common.mustCall(function(this: import("native:http").Server) {
    http.get({
      port: (this.address() as AddressInfo).port,
      headers: { connection: 'keep-alive' }
    }, common.mustCall(function(res: IncomingMessage) {
      server.close();
      serverRes.destroy();
      res.on('aborted', common.mustCall());
    }));
  }));
}
