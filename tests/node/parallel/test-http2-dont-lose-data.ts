// Port of test/parallel/test-http2-dont-lose-data.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setImmediate } from "native:timers";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();

server.on('stream', (s) => {
  assert(s.pushAllowed);

  s.pushStream({ ':path': '/file' }, common.mustSucceed((pushStream) => {
    pushStream.respond();
    pushStream.end('a push stream');
  }));

  s.respond();
  s.end('hello world');
});

server.listen(0, () => {
  server.unref();

  const url = `http://localhost:${(server.address() as AddressInfo).port}`;

  const client = http2.connect(url);
  const req = client.request();

  let pushStream: http2.ClientHttp2Stream;

  client.on('stream', common.mustCall((s, headers) => {
    assert.strictEqual(headers[':path'], '/file');
    pushStream = s;
  }));

  req.on('response', common.mustCall((headers) => {
    let pushData = '';
    pushStream.setEncoding('utf8');
    pushStream.on('data', (d: string) => pushData += d);
    pushStream.on('end', common.mustCall(() => {
      assert.strictEqual(pushData, 'a push stream');

      // Removing the setImmediate causes the test to pass
      setImmediate(function() {
        let data = '';
        req.setEncoding('utf8');
        req.on('data', (d: string) => data += d);
        req.on('end', common.mustCall(() => {
          assert.strictEqual(data, 'hello world');
          client.close();
        }));
      });
    }));
  }));
});
