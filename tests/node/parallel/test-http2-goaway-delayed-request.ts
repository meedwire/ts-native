// Port of test/parallel/test-http2-goaway-delayed-request.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setImmediate } from "native:timers";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import http2 from "native:http2";

const server = http2.createServer();

server.listen(0, () => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  client.on('close', common.mustCall(() => {
    server.close();
  }));

  // The client.close() is executed before the socket is able to make request
  const stream = client.request();
  stream.on('error', common.expectsError({ code: 'ERR_HTTP2_GOAWAY_SESSION' }));

  setImmediate(() => client.close());
});
