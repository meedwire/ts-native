// Port of test/parallel/test-http-expect-handling.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Spec documentation http://httpwg.github.io/specs/rfc7231.html#header.expect
import { console } from "native:console";
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const tests = [417, 417];

let testsComplete = 0;
let testIdx = 0;

const s = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  throw new Error('this should never be executed');
});

s.listen(0, nextTest);

function nextTest() {
  const options = {
    port: (s.address() as AddressInfo).port,
    headers: { 'Expect': 'meoww' }
  };

  if (testIdx === tests.length) {
    return s.close();
  }

  const test = tests[testIdx];

  if (testIdx > 0) {
    s.on('checkExpectation', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
      res.statusCode = 417;
      res.end();
    }));
  }

  http.get(options, (response: IncomingMessage) => {
    console.log(`client: expected status: ${test}`);
    console.log(`client: statusCode: ${response.statusCode}`);
    assert.strictEqual(response.statusCode, test);
    assert.strictEqual(response.statusMessage, 'Expectation Failed');

    response.on('end', () => {
      testsComplete++;
      testIdx++;
      nextTest();
    });
    response.resume();
  });
}


process.on('exit', () => {
  assert.strictEqual(testsComplete, 2);
});
