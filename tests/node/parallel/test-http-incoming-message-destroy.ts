// Port of test/parallel/test-http-incoming-message-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Test that http.IncomingMessage,prototype.destroy() returns `this`.
import "native:string";
import "../common/index.ts";

import assert from "native:assert";
import http from "native:http";
const incomingMessage = new http.IncomingMessage();

assert.strictEqual(incomingMessage.destroy(), incomingMessage);
