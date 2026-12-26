// Port of test/parallel/test-http-client-insecure-http-parser-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call with an invalid option on purpose is marked @ts-expect-error.
import "native:string";
import __node_http from "native:http";
import "../common/index.ts";
import assert from "native:assert";
const ClientRequest = __node_http.ClientRequest;

{
  assert.throws(() => {
    // @ts-expect-error: a string on purpose (the test checks ERR_INVALID_ARG_TYPE)
    new ClientRequest({ insecureHTTPParser: 'wrongValue' });
  }, {
    code: 'ERR_INVALID_ARG_TYPE',
    message: /insecureHTTPParser/
  }, 'http request should throw when passing invalid insecureHTTPParser');
}
