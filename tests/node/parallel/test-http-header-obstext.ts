// Port of test/parallel/test-http-header-obstext.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

// This test ensures that the http-parser can handle UTF-8 characters
// in the http header.

import http from "native:http";
import assert from "native:assert";

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end('ok');
}));
server.listen(0, () => {
  http.get({
    port: (server.address() as AddressInfo).port,
    headers: { 'Test': 'Düsseldorf' }
  }, common.mustCall((res: IncomingMessage) => {
    assert.strictEqual(res.statusCode, 200);
    server.close();
  }));
});
