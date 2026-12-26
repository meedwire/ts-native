// Port of test/parallel/test-http2-endafterheaders.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";
import Countdown from "../common/countdown.ts";

const server = http2.createServer();
server.on('stream', common.mustCall((stream, headers) => {
  const check = headers[':method'] === 'GET';
  assert.strictEqual(stream.endAfterHeaders, check);
  stream.on('data', common.mustNotCall());
  stream.on('end', common.mustCall());
  stream.respond();
  stream.end('ok');
}, 2));

const countdown = new Countdown(2, () => server.close());

server.listen(0, common.mustCall(() => {
  {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const req = client.request();

    req.resume();
    req.on('response', common.mustCall(() => {
      assert.strictEqual(req.endAfterHeaders, false);
    }));
    req.on('end', common.mustCall(() => {
      client.close();
      countdown.dec();
    }));
  }
  {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const req = client.request({ ':method': 'POST' });

    req.resume();
    req.end();
    req.on('response', common.mustCall(() => {
      assert.strictEqual(req.endAfterHeaders, false);
    }));
    req.on('end', common.mustCall(() => {
      client.close();
      countdown.dec();
    }));
  }
}));
