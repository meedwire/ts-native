// Port of test/parallel/test-net-end-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/test/binding.
// Flags: --expose-internals
import process from "native:process";
import { setImmediate } from "native:timers";
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const { internalBinding } = require('internal/test/binding');
const { UV_EOF } = internalBinding('uv');
const { streamBaseState, kReadBytesOrError } = internalBinding('stream_wrap');

const s = new net.Socket({
  handle: {
    readStart: function() {
      setImmediate(() => {
        streamBaseState[kReadBytesOrError] = UV_EOF;
        this.onread();
      });
    },
    close: (cb: (...args: never[]) => void) => setImmediate(cb)
  },
  writable: false
});
assert.strictEqual(s, s.resume());

const events = [];

s.on('end', () => {
  events.push('end');
});
s.on('close', () => {
  events.push('close');
});

process.on('exit', () => {
  assert.deepStrictEqual(events, [ 'end', 'close' ]);
});
