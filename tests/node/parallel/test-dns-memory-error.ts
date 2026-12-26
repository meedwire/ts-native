// Port of test/parallel/test-dns-memory-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/errors, internal/test/binding.
// Flags: --expose-internals
// Check that if libuv reports a memory error on a DNS query, that the memory
// error is passed through and not replaced with ENOTFOUND.
import "native:string";
import "../common/index.ts";

import assert from "native:assert";
const errors = require('internal/errors');
const { internalBinding } = require('internal/test/binding');

const { UV_EAI_MEMORY } = internalBinding('uv');
const memoryError = new errors.DNSException(UV_EAI_MEMORY, 'fhqwhgads');

assert.strictEqual(memoryError.code, 'EAI_MEMORY');
const stack = memoryError.stack.split('\n');
assert.match(stack[1], /^ {4}at Object/);
