// Port of test/parallel/test-tls-get-ca-certificates-bundled-subset.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: Set type arguments (TS Native Strong asks for them).
// Flags: --no-use-openssl-ca
// This tests that tls.getCACertificates() returns the bundled
// certificates correctly.
import { Set } from "native:set";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

const defaultSet = new Set<string>(tls.getCACertificates('default'));
const bundledSet = new Set<string>(tls.getCACertificates('bundled'));

// When --use-openssl-ca is false (i.e. bundled CA is sued),
// default is a superset of bundled certificates.
assert.deepStrictEqual(defaultSet.intersection(bundledSet), bundledSet);
