// Port of test/parallel/test-net-autoselectfamily-attempt-timeout-cli-option.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --network-family-autoselection-attempt-timeout=123
import "native:string";
import { platformTimeout } from "../common/index.ts";

import assert from "native:assert";
import { getDefaultAutoSelectFamilyAttemptTimeout } from "native:net";

assert.strictEqual(getDefaultAutoSelectFamilyAttemptTimeout(), platformTimeout(123 * 10));
