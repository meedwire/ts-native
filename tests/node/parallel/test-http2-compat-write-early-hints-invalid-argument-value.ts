// Port of test/parallel/test-http2-compat-write-early-hints-invalid-argument-value.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the uncaughtException handler parameter is annotated and the debug line prints err.message (Strong rejects JSON.stringify of an Error); @ts-expect-error on the writeEarlyHints call that passes an invalid argument on purpose.
import process from "native:process";
import { JSON } from "native:json";
import "native:string";
import __node_util from "native:util";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";
const debug = __node_util.debuglog('test');

const testResBody = 'response content';

{
  // Invalid link header value

  const server = http2.createServer();

  server.on('request', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    debug('Server sending early hints...');
    // @ts-expect-error invalid argument on purpose
    res.writeEarlyHints({ link: BigInt(100) });

    debug('Server sending full response...');
    res.end(testResBody);
  }));

  server.listen(0);

  server.on('listening', common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const req = client.request();

    debug('Client sending request...');

    req.on('headers', common.mustNotCall());

    process.on('uncaughtException', (err: Error & { code?: string }) => {
      debug(`Caught an exception: ${err.message}`);
      if (err.name === 'AssertionError') throw err;
      assert.strictEqual(err.code, 'ERR_INVALID_ARG_VALUE');
      process.exit(0);
    });
  }));
}
