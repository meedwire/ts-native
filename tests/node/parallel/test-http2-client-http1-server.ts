// Port of test/parallel/test-http2-client-http1-server.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/http2/util.
// Flags: --expose-internals
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http from "native:http";
import http2 from "native:http2";
const { NghttpError } = require('internal/http2/util');

// Creating an http1 server here...
const server = http.createServer(common.mustNotCall())
  .on('clientError', common.mustCall((error, socket) => {
    assert.strictEqual(error.code, 'HPE_PAUSED_H2_UPGRADE');
    assert.strictEqual(error.bytesParsed, 24);
    socket.write('HTTP/1.1 400 No H2 support\r\n\r\n');

    // Don't give client a chance to send a preamble.
    socket.destroy();
  }));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  const req = client.request();
  req.on('close', common.mustCall());

  req.on('error', common.expectsError({
    code: 'ERR_HTTP2_ERROR',
    constructor: NghttpError,
    message: 'Protocol error'
  }));

  client.on('error', common.expectsError({
    code: 'ERR_HTTP2_ERROR',
    constructor: NghttpError,
    name: 'Error',
    message: 'Protocol error'
  }));

  client.on('close', common.mustCall(() => server.close()));
}));
