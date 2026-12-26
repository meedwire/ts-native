// Port of test/parallel/test-http-outgoing-write-types.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const httpServer: import("native:http").Server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  httpServer.close();
  assert.throws(() => {
    // @ts-expect-error: an array is not a valid chunk (the test checks the error).
    res.write(['Throws.']);
  }, {
    code: 'ERR_INVALID_ARG_TYPE'
  });
  // should not throw
  res.write('1a2b3c');
  // should not throw
  res.write(new Uint8Array(1024));
  // should not throw
  res.write(Buffer.from('1'.repeat(1024)));
  res.end();
}));

httpServer.listen(0, common.mustCall(function(this: import("native:http").Server) {
  http.get({ port: (this.address() as AddressInfo).port });
}));
