// Port of test/parallel/test-http2-server-http1-client.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/http2/util.
// Flags: --expose-internals
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import http from "native:http";
import http2 from "native:http2";
const { NghttpError } = require('internal/http2/util');

const server = http2.createServer();
server.on('stream', common.mustNotCall());
server.on('session', common.mustCall((session) => {
  session.on('close', common.mustCall());
  session.on('error', common.expectsError({
    code: 'ERR_HTTP2_ERROR',
    constructor: NghttpError,
    message: 'Received bad client magic byte string'
  }));
}));

server.listen(0, common.mustCall(() => {
  const req = http.get(`http://localhost:${(server.address() as AddressInfo).port}`);
  req.on('error', (error) => server.close());
}));
