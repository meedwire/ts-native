// Port of test/parallel/test-http2-respond-file-204.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed header keys [HTTP2_HEADER_X] are written as the constant's value (the same key).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import http2 from "native:http2";

const {
  HTTP2_HEADER_CONTENT_TYPE,
  HTTP2_HEADER_STATUS
} = http2.constants;

const fname = fixtures.path('elipses.txt');

const server = http2.createServer();
server.on('stream', (stream: {
        respondWithFile: (arg0: string, arg1: {
            ':status': number;
            'content-type': string;
        }) => void; respond: (arg0: {}) => void; end: () => void;
    }) => {
  assert.throws(() => {
    stream.respondWithFile(fname, {
      ':status': 204,
      'content-type': 'text/plain'
    });
  }, {
    code: 'ERR_HTTP2_PAYLOAD_FORBIDDEN',
    name: 'Error',
    message: 'Responses with 204 status must not have a payload'
  });
  stream.respond({});
  stream.end();
});
server.listen(0, () => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request();
  req.on('response', common.mustCall());
  req.on('data', common.mustNotCall());
  req.on('end', common.mustCall(() => {
    client.close();
    server.close();
  }));
  req.end();
});
