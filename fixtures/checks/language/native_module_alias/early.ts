import assert from "native:assert";

// A module with its OWN `assert` binding (import of native:assert, like tests/node/common/crypto.ts)
// that calls it while it loads, before the module that imports lib.ts's `assert` has run.
const check = (value: boolean): boolean => {
  assert(value, "early");
  return true;
};
export const early = check(true);
