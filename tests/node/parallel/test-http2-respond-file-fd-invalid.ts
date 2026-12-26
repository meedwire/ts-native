// Port of test/parallel/test-http2-respond-file-fd-invalid.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import fs from "native:fs";
import http2 from "native:http2";

const {
  NGHTTP2_INTERNAL_ERROR
} = http2.constants;

const errorCheck = common.expectsError({
  code: 'ERR_HTTP2_STREAM_ERROR',
  name: 'Error',
  message: 'Stream closed with error code NGHTTP2_INTERNAL_ERROR'
}, 2);

const server = http2.createServer();
server.on('stream', (stream) => {
  let fd = 2;

  // Get first known bad file descriptor.
  try {
    while (fs.fstatSync(++fd));
  } catch {
    // Do nothing; we now have an invalid fd
  }

  stream.respondWithFD(fd);
  stream.on('error', errorCheck);
});
server.listen(0, () => {

  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request();

  req.on('response', common.mustCall());
  req.on('error', errorCheck);
  req.on('data', common.mustNotCall());
  req.on('end', common.mustNotCall());
  req.on('close', common.mustCall(() => {
    assert.strictEqual(req.rstCode, NGHTTP2_INTERNAL_ERROR);
    client.close();
    server.close();
  }));
  req.end();
});
