// Port of test/parallel/test-tls-root-certificates.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: Set type arguments (TS Native Strong asks for them).
import { Set } from "native:set";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

assert(Array.isArray(tls.rootCertificates));
assert(tls.rootCertificates.length > 0);

// Getter should return the same object.
assert.strictEqual(tls.rootCertificates, tls.rootCertificates);

// Array is immutable...
// @ts-expect-error: a write to the frozen list, on purpose (TypeError)
assert.throws(() => tls.rootCertificates[0] = 0, /TypeError/);
// @ts-expect-error: a write to the frozen list, on purpose (TypeError)
assert.throws(() => tls.rootCertificates.sort(), /TypeError/);

// ...and so is the property.
// @ts-expect-error: a write to the frozen list, on purpose (TypeError)
assert.throws(() => tls.rootCertificates = 0, /TypeError/);

// Does not contain duplicates.
assert.strictEqual(tls.rootCertificates.length,
                   new Set<string>(tls.rootCertificates).size);

assert(tls.rootCertificates.every((s: string) => {
  return s.startsWith('-----BEGIN CERTIFICATE-----\n');
}));

assert(tls.rootCertificates.every((s: string) => {
  return s.endsWith('\n-----END CERTIFICATE-----');
}));
