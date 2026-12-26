// Port of test/parallel/test-http2-onping.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import { hasCrypto, mustCall, skip } from "../common/index.ts";
if (!hasCrypto)
  skip('missing crypto');

import { deepStrictEqual } from "native:assert";
import { createServer, connect } from "native:http2";

const check = Buffer.from([ 1, 2, 3, 4, 5, 6, 7, 8 ]);

const server = createServer();
server.on('stream', mustCall((stream) => {
  stream.respond();
  stream.end('ok');
}));
server.on('session', mustCall((session) => {
  session.on('ping', mustCall((payload) => {
    deepStrictEqual(check, payload);
  }));
  session.ping(check, mustCall());
}));
server.listen(0, mustCall(() => {
  const client = connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  client.on('ping', mustCall((payload) => {
    deepStrictEqual(check, payload);
  }));
  client.on('connect', mustCall(() => {
    client.ping(check, mustCall());
  }));

  const req = client.request();
  req.resume();
  req.on('close', mustCall(() => {
    client.close();
    server.close();
  }));
}));
