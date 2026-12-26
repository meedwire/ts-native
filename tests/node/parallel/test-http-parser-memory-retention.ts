// Port of test/parallel/test-http-parser-memory-retention.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: _http_common.
import "native:string";
import type { IncomingMessage } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
const { HTTPParser } = require('_http_common');

// Test that the `HTTPParser` instance is cleaned up before being returned to
// the pool to avoid memory retention issues.

const kOnTimeout = HTTPParser.kOnTimeout | 0;
const server = http.createServer();

server.on('request', common.mustCall((request, response) => {
  const parser = request.socket.parser;

  assert.strictEqual(typeof parser[kOnTimeout], 'function');

  request.socket.on('close', common.mustCall(() => {
    assert.strictEqual(parser[kOnTimeout], null);
  }));

  response.end();
  server.close();
}));

server.listen(common.mustCall(() => {
  const request = http.get({
    headers: { Connection: 'close' },
    port: (server.address() as AddressInfo).port,
    joinDuplicateHeaders: true
  });
  let parser: { onIncoming: unknown; joinDuplicateHeaders: unknown; };

  request.on('socket', common.mustCall(() => {
    parser = request.parser;
    assert.strictEqual(typeof parser.onIncoming, 'function');
    assert.strictEqual(parser.joinDuplicateHeaders, true);
  }));

  request.on('response', common.mustCall((response: IncomingMessage) => {
    response.resume();
    response.on('end', common.mustCall(() => {
      assert.strictEqual(parser.onIncoming, null);
      assert.strictEqual(parser.joinDuplicateHeaders, null);
    }));
  }));
}));
