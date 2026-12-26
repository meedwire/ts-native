// Port of test/parallel/test-http-early-hints-invalid-argument.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the validators read err.code through common.errorCode (err is unknown);
// the call with a string on purpose is marked @ts-expect-error.
import "native:string";
import __node_util from "native:util";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
const debug = __node_util.debuglog('test');

const testResBody = 'response content\n';

{
  const server: import("native:http").Server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    debug('Server sending early hints...');
    assert.throws(() => {
      // @ts-expect-error: a string on purpose (the test checks ERR_INVALID_ARG_TYPE)
      res.writeEarlyHints('bad argument type');
    }, (err: unknown) => common.errorCode(err) === 'ERR_INVALID_ARG_TYPE');

    assert.throws(() => {
      res.writeEarlyHints({
        link: '</>; '
      });
    }, (err: unknown) => common.errorCode(err) === 'ERR_INVALID_ARG_VALUE');

    assert.throws(() => {
      res.writeEarlyHints({
        link: 'rel=preload; </scripts.js>'
      });
    }, (err: unknown) => common.errorCode(err) === 'ERR_INVALID_ARG_VALUE');

    assert.throws(() => {
      res.writeEarlyHints({
        link: 'invalid string'
      });
    }, (err: unknown) => common.errorCode(err) === 'ERR_INVALID_ARG_VALUE');

    debug('Server sending full response...');
    res.end(testResBody);
    server.close();
  }));

  server.listen(0, common.mustCall(() => {
    const req = http.request({
      port: (server.address() as AddressInfo).port, path: '/'
    });

    req.end();
    debug('Client sending request...');

    req.on('information', common.mustNotCall());
  }));
}
