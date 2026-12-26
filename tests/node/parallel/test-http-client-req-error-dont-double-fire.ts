// Port of test/parallel/test-http-client-req-error-dont-double-fire.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that the error emitted on the socket does
// not get fired again when the 'error' event handler throws
// an error.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
import { addresses } from "../common/internet.ts";
import { errorLookupMock } from "../common/dns.ts";

import assert from "native:assert";
import http from "native:http";

const host = addresses.INVALID_HOST;

const req = http.get({
  host,
  lookup: common.mustCall(errorLookupMock())
});
const err = new Error('mock unexpected code error');
req.on('error', common.mustCall(() => {
  throw err;
}));

process.on('uncaughtException', common.mustCall((e) => {
  assert.strictEqual(e, err);
}));
