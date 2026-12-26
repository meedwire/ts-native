// Port of test/parallel/test-net-timeout-no-handle.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: socket._handle / server._handle (the libuv handle and its methods).
import { setTimeout } from "native:timers";
import "native:string";
import * as common from "../common/index.ts";
import net from "native:net";
import assert from "native:assert";

const socket = new net.Socket();
socket.setTimeout(common.platformTimeout(50));

socket.on('timeout', common.mustCall(() => {
  assert.strictEqual(socket._handle, null);
}));

socket.on('connect', common.mustNotCall());

// Since the timeout is unrefed, the code will exit without this
setTimeout(() => {}, common.platformTimeout(200));
