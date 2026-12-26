// Port of test/parallel/test-http2-request-response-proto.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const {
  Http2ServerRequest,
  Http2ServerResponse,
} = http2;

const protoRequest = { __proto__: Http2ServerRequest.prototype };
const protoResponse = { __proto__: Http2ServerResponse.prototype };

assert.strictEqual(protoRequest instanceof Http2ServerRequest, true);
assert.strictEqual(protoResponse instanceof Http2ServerResponse, true);
