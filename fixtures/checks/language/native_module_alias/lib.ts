import assertModule from "native:assert";

// The shape of tests/node/common/fixtures-tls-connect.ts: a module re-exports
// native:assert's default import under a typed `const`.
export const assert: typeof assertModule = assertModule;
export const twice = assert;

export function own(): boolean {
  return true;
}
export default { own };
