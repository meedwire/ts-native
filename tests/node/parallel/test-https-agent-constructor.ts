// Port of test/parallel/test-https-agent-constructor.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: https.Agent() is called without new on purpose (@ts-expect-error).
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import https from "native:https";

// @ts-expect-error: called without new on purpose (the test checks that https.Agent() still returns an Agent).
assert.ok(https.Agent() instanceof https.Agent);
