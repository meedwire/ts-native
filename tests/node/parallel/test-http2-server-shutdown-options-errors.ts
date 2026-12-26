// Port of test/parallel/test-http2-server-shutdown-options-errors.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import { Date } from "native:date";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();

const types = [
  true,
  {},
  [],
  null,
  new Date(),
];

server.on('stream', common.mustCall((stream) => {
  const session = stream.session;

  for (const input of types) {
    const received = common.invalidArgTypeHelper(input);
    assert.throws(
      // @ts-expect-error: an argument of a wrong type, on purpose (ERR_INVALID_ARG_TYPE)
      () => session!.goaway(input),
      {
        code: 'ERR_INVALID_ARG_TYPE',
        name: 'TypeError',
        message: 'The "code" argument must be of type number.' +
                 received
      }
    );
    assert.throws(
      // @ts-expect-error: an argument of a wrong type, on purpose (ERR_INVALID_ARG_TYPE)
      () => session!.goaway(0, input),
      {
        code: 'ERR_INVALID_ARG_TYPE',
        name: 'TypeError',
        message: 'The "lastStreamID" argument must be of type number.' +
                 received
      }
    );
    assert.throws(
      // @ts-expect-error: an argument of a wrong type, on purpose (ERR_INVALID_ARG_TYPE)
      () => session!.goaway(0, 0, input),
      {
        code: 'ERR_INVALID_ARG_TYPE',
        name: 'TypeError',
        message: 'The "opaqueData" argument must be an instance of Buffer, ' +
                 `TypedArray, or DataView.${received}`
      }
    );
  }

  stream.session!.destroy();
}));

server.listen(
  0,
  common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const req = client.request();
    req.resume();
    req.on('close', common.mustCall(() => {
      client.close();
      server.close();
    }));
  })
);
