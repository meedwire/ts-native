// Port of test/parallel/test-http2-error-order.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import { createServer, connect } from "native:http2";

const messages: string[] = [];
const expected = [
  'Stream:created',
  'Stream:error',
  'Stream:close',
  'Request:error',
];

const server = createServer();

server.on('stream', (stream) => {
  messages.push('Stream:created');
  stream
    .on('close', () => messages.push('Stream:close'))
    .on('error', (err) => messages.push('Stream:error'))
    .respondWithFile('dont exist');
});

server.listen(0);

const client = connect(`http://localhost:${(server.address() as AddressInfo).port}`);
const req = client.request();

req.on('response', common.mustNotCall());

req.on('error', () => {
  messages.push('Request:error');
  client.close();
});

client.on('close', common.mustCall(() => {
  assert.deepStrictEqual(messages, expected);
  server.close();
}));
