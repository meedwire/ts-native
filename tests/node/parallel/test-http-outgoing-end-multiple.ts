// Port of test/parallel/test-http-outgoing-end-multiple.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const onWriteAfterEndError = common.mustCall((err?: (Error & { code?: string }) | null) => {
  assert.strictEqual(err!.code, 'ERR_STREAM_WRITE_AFTER_END');
}, 2);

const server: import("native:http").Server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  res.end('testing ended state', common.mustCall());
  assert.strictEqual(res.writableCorked, 0);
  res.end(common.mustCall((err) => {
    assert.strictEqual(err!.code, 'ERR_STREAM_ALREADY_FINISHED');
  }));
  assert.strictEqual(res.writableCorked, 0);
  res.end('end', onWriteAfterEndError);
  assert.strictEqual(res.writableCorked, 0);
  res.on('error', onWriteAfterEndError);
  res.on('finish', common.mustCall(() => {
    res.end(common.mustCall((err) => {
      assert.strictEqual(err!.code, 'ERR_STREAM_ALREADY_FINISHED');
      server.close();
    }));
  }));
}));

server.listen(0);

server.on('listening', common.mustCall(function() {
  http
    .request({
      port: (server.address() as AddressInfo).port,
      method: 'GET',
      path: '/'
    })
    .end();
}));
