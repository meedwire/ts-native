// Port of test/parallel/test-tls-cli-min-version-1.3.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --tls-min-v1.3
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

// Check that node `--tls-min-v1.3` is supported.

import assert from "native:assert";
import tls from "native:tls";

assert.strictEqual(tls.DEFAULT_MAX_VERSION, 'TLSv1.3');
assert.strictEqual(tls.DEFAULT_MIN_VERSION, 'TLSv1.3');

// Check the min-max version protocol versions against these CLI settings.
import "./test-tls-min-max-version.ts";
