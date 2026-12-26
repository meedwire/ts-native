// Port of test/parallel/test-http-transfer-encoding-repeated-chunked.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";

import http from "native:http";
import net from "native:net";

const msg = [
  'POST / HTTP/1.1',
  'Host: 127.0.0.1',
  'Transfer-Encoding: chunkedchunked',
  '',
  '1',
  'A',
  '0',
  '',
].join('\r\n');

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  // Verify that no data is received

  req.on('data', common.mustNotCall());

  req.on('end', common.mustNotCall(() => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end();
  }));
}, 1));

server.listen(0, common.mustSucceed(() => {
  const client = net.connect((server.address() as AddressInfo).port, 'localhost');

  let response = '';

  client.on('data', common.mustCall((chunk: string) => {
    response += chunk;
  }));

  client.setEncoding('utf8');
  client.on('error', common.mustNotCall());
  client.on('end', common.mustCall(() => {
    assert.strictEqual(
      response,
      'HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'
    );
    server.close();
  }));
  client.write(msg);
  client.resume();
}));
