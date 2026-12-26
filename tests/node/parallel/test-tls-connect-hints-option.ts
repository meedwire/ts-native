// Port of test/parallel/test-tls-connect-hints-option.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";

// This test verifies that `tls.connect()` honors the `hints` option.

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import dns from "native:dns";
import tls from "native:tls";

const hints = 512;

assert.notStrictEqual(hints, dns.ADDRCONFIG);
assert.notStrictEqual(hints, dns.V4MAPPED);
assert.notStrictEqual(hints, dns.ALL);
assert.notStrictEqual(hints, dns.ADDRCONFIG | dns.V4MAPPED);
assert.notStrictEqual(hints, dns.ADDRCONFIG | dns.ALL);
assert.notStrictEqual(hints, dns.V4MAPPED | dns.ALL);
assert.notStrictEqual(hints, dns.ADDRCONFIG | dns.V4MAPPED | dns.ALL);

tls.connect({
  port: 42,
  lookup: common.mustCall((host, options) => {
    assert.strictEqual(host, 'localhost');
    assert.deepStrictEqual(options, { family: undefined, hints, all: true });
  }),
  hints
});
