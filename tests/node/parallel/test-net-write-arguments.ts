// Port of test/parallel/test-net-write-arguments.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: invalid arguments are passed on purpose (@ts-expect-error: the test checks the error they cause).
import { Buffer } from "native:buffer";
import "native:string";
import * as common from "../common/index.ts";
import net from "native:net";
import assert from "native:assert";
const socket = new net.Stream({ highWaterMark: 0 });

// Make sure that anything besides a buffer or a string throws.
socket.on('error', common.mustNotCall());
assert.throws(() => {
  // @ts-expect-error: a null or non-buffer chunk on purpose (the test checks the error).
  socket.write(null);
}, {
  code: 'ERR_STREAM_NULL_VALUES',
  name: 'TypeError',
  message: 'May not write null values to stream'
});

[
  true,
  false,
  undefined,
  1,
  1.0,
  +Infinity,
  -Infinity,
  [],
  {},
].forEach((value) => {
  const socket = new net.Stream({ highWaterMark: 0 });
  // We need to check the callback since 'error' will only
  // be emitted once per instance.
  assert.throws(() => {
    // @ts-expect-error: a null or non-buffer chunk on purpose (the test checks the error).
    socket.write(value);
  }, {
    code: 'ERR_INVALID_ARG_TYPE',
    name: 'TypeError',
    message: 'The "chunk" argument must be of type string or an instance of ' +
              `Buffer, TypedArray, or DataView.${common.invalidArgTypeHelper(value)}`
  });
});
