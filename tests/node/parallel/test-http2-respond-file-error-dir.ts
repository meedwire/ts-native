// Port of test/parallel/test-http2-respond-file-error-dir.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";
import assert from "native:assert";

const server = http2.createServer();
server.on('stream', (stream) => {
  stream.respondWithFile(process.cwd(), {
    'content-type': 'text/plain'
  }, {
    onError(err: unknown) {
      common.expectsError({
        code: 'ERR_HTTP2_SEND_FILE',
        name: 'Error',
        message: 'Directories cannot be sent'
      })(err);

      stream.respond({ ':status': 404 });
      stream.end();
    },
    statCheck: common.mustNotCall()
  });
});
server.listen(0, () => {

  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request();

  req.on('response', common.mustCall((headers) => {
    assert.strictEqual(headers[':status'], 404);
  }));
  req.on('data', common.mustNotCall());
  req.on('end', common.mustCall(() => {
    client.close();
    server.close();
  }));
  req.end();
});
