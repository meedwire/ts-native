// Port of test/parallel/test-http2-client-setNextStreamID-errors.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: invalid ids are passed on purpose (@ts-expect-error).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();
server.on('stream', (stream) => {
  stream.respond();
  stream.end('ok');
});

const types = {
  boolean: true,
  function: () => {},
  number: 1,
  object: {},
  array: [],
  null: null,
  symbol: Symbol('test')
};

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  client.on('connect', () => {
    const outOfRangeNum = 2 ** 32;
    assert.throws(
      () => client.setNextStreamID(outOfRangeNum),
      {
        name: 'RangeError',
        code: 'ERR_OUT_OF_RANGE',
        message: 'The value of "id" is out of range.' +
           ' It must be > 0 and <= 4294967295. Received ' + outOfRangeNum
      }
    );

    // Should throw if something other than number is passed to setNextStreamID
    Object.entries(types).forEach(([type, value]) => {
      if (type === 'number') {
        return;
      }

      assert.throws(
        // @ts-expect-error: an invalid stream id on purpose (the test checks the error).
        () => client.setNextStreamID(value),
        {
          name: 'TypeError',
          code: 'ERR_INVALID_ARG_TYPE',
          message: 'The "id" argument must be of type number.' +
                   common.invalidArgTypeHelper(value)
        }
      );
    });

    server.close();
    client.close();
  });
}));
