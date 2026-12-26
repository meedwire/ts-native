// Port of test/parallel/test-net-deprecated-setsimultaneousaccepts.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --no-warnings
// Test that DEP0121 is emitted on the first call of _setSimultaneousAccepts().
import "native:string";
import { expectWarning } from "../common/index.ts";
import { _setSimultaneousAccepts } from "native:net";

expectWarning(
  'DeprecationWarning',
  'net._setSimultaneousAccepts() is deprecated and will be removed.',
  'DEP0121');

_setSimultaneousAccepts();
