// Port of test/parallel/test-http-import-websocket.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
import { WebSocket as NodeHttpWebSocket, MessageEvent as NodeHttpMessageEvent } from "native:http";

// Compare with global objects
assert.strictEqual(NodeHttpWebSocket, WebSocket);
assert.strictEqual(NodeHttpMessageEvent, MessageEvent);
