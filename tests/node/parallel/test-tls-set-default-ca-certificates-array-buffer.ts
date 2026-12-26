// Port of test/parallel/test-tls-set-default-ca-certificates-array-buffer.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --no-use-system-ca
// This tests tls.setDefaultCACertificates() support ArrayBufferView.
// Adaptation: encode(fixtureCert.toString()): TextEncoder.encode takes a string; JS coerces the Buffer with the same toString().
import { Buffer } from "native:buffer";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";
import { assertEqualCerts } from "../common/tls.ts";

const fixtureCert = fixtures.readKey('fake-startcom-root-cert.pem');

// Should accept Buffer.
tls.setDefaultCACertificates([Buffer.from(fixtureCert)]);
const result = tls.getCACertificates('default');
assertEqualCerts(result, [fixtureCert]);

// Reset it to empty.
tls.setDefaultCACertificates([]);
assertEqualCerts(tls.getCACertificates('default'), []);

// Should accept Uint8Array.
const encoder = new TextEncoder();
const uint8Cert = encoder.encode(fixtureCert.toString());
tls.setDefaultCACertificates([uint8Cert]);
const uint8Result = tls.getCACertificates('default');
assertEqualCerts(uint8Result, [fixtureCert]);

// Reset it to empty.
tls.setDefaultCACertificates([]);
assertEqualCerts(tls.getCACertificates('default'), []);

// Should accept DataView.
const dataViewCert = new DataView(uint8Cert.buffer, uint8Cert.byteOffset, uint8Cert.byteLength);
tls.setDefaultCACertificates([dataViewCert]);
const dataViewResult = tls.getCACertificates('default');
assertEqualCerts(dataViewResult, [fixtureCert]);
