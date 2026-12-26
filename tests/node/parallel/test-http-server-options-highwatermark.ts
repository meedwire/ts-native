// Port of test/parallel/test-http-server-options-highwatermark.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: _http_outgoing (kHighWaterMark), internal/streams/state.
// Flags: --expose-internals
import "native:string";
import __node__http_outgoing from "native:http";
import type { IncomingMessage, Server, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
const { kHighWaterMark } = __node__http_outgoing;

const { getDefaultHighWaterMark } = require('internal/streams/state');

function listen(server: Server) {
  server.listen(0, common.mustCall(() => {
    http.get({
      port: (server.address() as AddressInfo).port,
    }, (res: IncomingMessage) => {
      assert.strictEqual(res.statusCode, 200);
      res.resume().on('end', common.mustCall(() => {
        server.close();
      }));
    });
  }));
}

{
  const server = http.createServer({
    highWaterMark: getDefaultHighWaterMark() * 2,
  }, common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    assert.strictEqual(req._readableState.highWaterMark, getDefaultHighWaterMark() * 2);
    assert.strictEqual(res[kHighWaterMark], getDefaultHighWaterMark() * 2);
    res.statusCode = 200;
    res.end();
  }));

  listen(server);
}

{
  const server = http.createServer(
    common.mustCall((req: IncomingMessage, res: ServerResponse) => {
      assert.strictEqual(req._readableState.highWaterMark, getDefaultHighWaterMark());
      assert.strictEqual(res[kHighWaterMark], getDefaultHighWaterMark());
      res.statusCode = 200;
      res.end();
    })
  );

  listen(server);
}
