// Port of test/parallel/test-http-incoming-message-connection-setter.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a non-socket value is set on purpose (@ts-expect-error).
// Test that the setter for http.IncomingMessage,prototype.connection sets the
// socket property too.
import "native:string";
import "../common/index.ts";

import assert from "native:assert";
import http from "native:http";

const incomingMessage = new http.IncomingMessage();

assert.strictEqual(incomingMessage.connection, undefined);
assert.strictEqual(incomingMessage.socket, undefined);

// @ts-expect-error: a string on purpose (the test checks the connection setter stores any value in socket).
incomingMessage.connection = 'fhqwhgads';

assert.strictEqual(incomingMessage.connection, 'fhqwhgads');
assert.strictEqual(incomingMessage.socket, 'fhqwhgads');
