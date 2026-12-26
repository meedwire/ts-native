// Port of test/parallel/test-http2-zero-length-header.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();
server.on('stream', (stream: { session: { destroy: () => void; }; }, headers: unknown) => {
  assert.deepStrictEqual(headers, {
    ':scheme': 'http',
    ':authority': `localhost:${(server.address() as AddressInfo).port}`,
    ':method': 'GET',
    ':path': '/',
    'bar': '',
    '__proto__': null,
    [http2.sensitiveHeaders]: []
  });
  stream.session.destroy();
  server.close();
});
server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}/`);
  client.request({ ':path': '/', '': 'foo', 'bar': '' }).end();
}));
