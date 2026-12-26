// Port of test/parallel/test-http2-client-request-listeners-warning.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";
import EventEmitter from "native:events";

// This test ensures that a MaxListenersExceededWarning isn't emitted if
// more than EventEmitter.defaultMaxListeners requests are started on a
// ClientHttp2Session before it has finished connecting.

process.on('warning', common.mustNotCall('A warning was emitted'));

const server = http2.createServer();
server.on('stream', (stream) => {
  stream.respond();
  stream.end();
});

server.listen(common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  function request() {
    return new Promise((resolve, reject) => {
      const stream = client.request();
      stream.on('error', reject);
      stream.on('response', resolve);
      stream.end();
    });
  }

  const requests = [];
  for (let i = 0; i < EventEmitter.defaultMaxListeners + 1; i++) {
    requests.push(request());
  }

  Promise.all(requests).then(common.mustCall()).finally(common.mustCall(() => {
    server.close();
    client.close();
  }));
}));
