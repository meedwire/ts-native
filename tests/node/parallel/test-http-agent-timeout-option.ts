// Port of test/parallel/test-http-agent-timeout-option.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { Socket } from "native:net";
import { mustCall } from "../common/index.ts";
import { strictEqual } from "native:assert";
import { Agent, get } from "native:http";

// Test that the listener that forwards the `'timeout'` event from the socket to
// the `ClientRequest` instance is added to the socket when the `timeout` option
// of the `Agent` is set.

const request = get({
  agent: new Agent({ timeout: 50 }),
  lookup: () => {}
});

request.on('socket', mustCall((socket: Socket) => {
  strictEqual(socket.timeout, 50);

  const listeners: import("native:events").Listener[] = socket.listeners('timeout');

  strictEqual(listeners.length, 2);
  strictEqual(listeners[1], request.timeoutCb);
}));
