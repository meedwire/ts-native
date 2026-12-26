// Port of test/parallel/test-http-client-timeout-option-with-agent.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Test that the request `timeout` option has precedence over the agent
// `timeout` option.
import "native:string";
import type { Socket } from "native:net";
import { mustCall } from "../common/index.ts";
import { Agent, get } from "native:http";
import { strictEqual } from "native:assert";

const request = get({
  agent: new Agent({ timeout: 50 }),
  lookup: () => {},
  timeout: 100
});

request.on('socket', mustCall((socket: Socket) => {
  strictEqual(socket.timeout, 100);

  const listeners: import("native:events").Listener[] = socket.listeners('timeout');

  strictEqual(listeners.length, 2);
  strictEqual(listeners[1], request.timeoutCb);
}));
