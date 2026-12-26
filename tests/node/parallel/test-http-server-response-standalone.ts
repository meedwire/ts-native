// Port of test/parallel/test-http-server-response-standalone.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: `chunk` of Writable.write is `unknown` in native:stream; `assert.ok(chunk instanceof Buffer)` narrows it (the chunk is always a Buffer, decodeStrings default).
import { setImmediate } from "native:timers";
import { Buffer } from "native:buffer";
import "native:string";
import * as common from "../common/index.ts";
import { ServerResponse } from "native:http";
import { Writable } from "native:stream";
import assert from "native:assert";

// Check that ServerResponse can be used without a proper Socket
// Refs: https://github.com/nodejs/node/issues/14386
// Refs: https://github.com/nodejs/node/issues/14381

const res = new ServerResponse({
  method: 'GET',
  httpVersionMajor: 1,
  httpVersionMinor: 1
});

let firstChunk = true;

const ws = new Writable({
  write: common.mustCall((chunk, encoding, callback) => {
    assert.ok(chunk instanceof Buffer);
    if (firstChunk) {
      assert(chunk.toString().endsWith('hello world'));
      firstChunk = false;
    } else {
      assert.strictEqual(chunk.length, 0);
    }
    setImmediate(callback);
  }, 2)
});

res.assignSocket(ws);

assert.throws(function() {
  res.assignSocket(ws);
}, {
  code: 'ERR_HTTP_SOCKET_ASSIGNED'
});

res.end('hello world');
