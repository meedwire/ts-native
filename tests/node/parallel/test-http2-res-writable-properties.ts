// Port of test/parallel/test-http2-res-writable-properties.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) { common.skip('missing crypto'); }
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer(common.mustCall((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  const hwm = req.socket.writableHighWaterMark;
  assert.strictEqual(res.writableHighWaterMark, hwm);
  assert.strictEqual(res.writableLength, 0);
  res.write('');
  const len = res.writableLength;
  res.write('asd');
  assert.strictEqual(res.writableLength, len + 3);
  res.end();
  res.on('finish', common.mustCall(() => {
    assert.strictEqual(res.writableLength, 0);
    assert.ok(res.writableFinished, 'writableFinished is not truthy');
    server.close();
  }));
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const request = client.request();
  request.on('data', common.mustCall());
  request.on('end', common.mustCall(() => {
    client.close();
  }));
}));
