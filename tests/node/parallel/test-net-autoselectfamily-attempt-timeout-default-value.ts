// Port of test/parallel/test-net-autoselectfamily-attempt-timeout-default-value.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import { platformTimeout } from "../common/index.ts";

import assert from "native:assert";
import { getDefaultAutoSelectFamilyAttemptTimeout } from "native:net";

assert.strictEqual(getDefaultAutoSelectFamilyAttemptTimeout(), platformTimeout(2500));
