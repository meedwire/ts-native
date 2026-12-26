// Port of test/parallel/test-http2-client-promisify-connect-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";
import util from "native:util";

const connect = util.promisify(http2.connect);

const error = new Error('Unable to resolve hostname');

function lookup(hostname: string, options: { family?: number; hints?: number; all?: boolean }, callback: (arg0: Error) => void) {
  callback(error);
}

assert.rejects(
  connect('http://hostname', { lookup }),
  error,
).then(common.mustCall());
