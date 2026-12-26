// Port of test/parallel/test-http2-client-promisify-connect.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";
import util from "native:util";

const server = http2.createServer();
server.on('stream', common.mustCall((stream) => {
  stream.respond();
  stream.end('ok');
}));
server.listen(0, common.mustCall(() => {
  const connect = util.promisify(http2.connect);

  connect(`http://localhost:${(server.address() as AddressInfo).port}`)
    .then(common.mustCall((client) => {
      assert(client);
      const req = client.request();
      let data = '';
      req.setEncoding('utf8');
      req.on('data', (chunk: string) => data += chunk);
      req.on('end', common.mustCall(() => {
        assert.strictEqual(data, 'ok');
        client.close();
        server.close();
      }));
    }));
}));
