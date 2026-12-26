// Port of test/parallel/test-http2-server-shutdown-redundant.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();

server.on('stream', common.mustCall((stream) => {
  const session = stream.session;
  session!.goaway(1);
  session!.goaway(2);
  stream.session!.on('close', common.mustCall(() => {
    assert.throws(
      () => session!.goaway(3),
      {
        code: 'ERR_HTTP2_INVALID_SESSION',
        name: 'Error'
      }
    );
  }));
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  client.on('error', common.expectsError({
    code: 'ERR_HTTP2_SESSION_ERROR'
  }));

  const req = client.request();
  req.on('error', common.expectsError({
    code: 'ERR_HTTP2_SESSION_ERROR'
  }));
  req.resume();
  req.on('close', common.mustCall(() => {
    server.close();
    client.close();
  }));
}));
