// Port of test/parallel/test-http-client-check-http-token.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the non-string methods are passed on purpose (@ts-expect-error: the test checks ERR_INVALID_ARG_TYPE).
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import Countdown from "../common/countdown.ts";

const expectedSuccesses = [undefined, null, 'GET', 'post'];
const expectedFails = [-1, 1, 0, {}, true, false, [], Symbol()];

const countdown =
  new Countdown(expectedSuccesses.length,
                common.mustCall(() => server.close()));

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end();
  countdown.dec();
}, expectedSuccesses.length));

server.listen(0, common.mustCall(() => {
  expectedFails.forEach((method) => {
    assert.throws(() => {
      // @ts-expect-error: a non-string method on purpose (ERR_INVALID_ARG_TYPE).
      http.request({ method, path: '/' }, common.mustNotCall());
    }, {
      code: 'ERR_INVALID_ARG_TYPE',
      name: 'TypeError',
      message: 'The "options.method" property must be of type string.' +
               common.invalidArgTypeHelper(method)
    });
  });

  expectedSuccesses.forEach((method) => {
    http.request({ method, port: (server.address() as AddressInfo).port }).end();
  });
}));
