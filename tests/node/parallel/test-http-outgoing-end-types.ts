// Port of test/parallel/test-http-outgoing-end-types.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const httpServer: import("native:http").Server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  httpServer.close();
  assert.throws(() => {
    // @ts-expect-error: an array is not a valid chunk (the test checks the error)
    res.end(['Throws.']);
  }, {
    code: 'ERR_INVALID_ARG_TYPE'
  });
  res.end();
}));

httpServer.listen(0, common.mustCall(function(this: import("native:http").Server) {
  http.get({ port: (this.address() as AddressInfo).port });
}));
