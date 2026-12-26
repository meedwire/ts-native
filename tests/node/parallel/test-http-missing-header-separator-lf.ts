// Port of test/parallel/test-http-missing-header-separator-lf.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: serverHandler's parameters and the 'data' chunk (a string after setEncoding) are typed.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";

import http from "native:http";
import net from "native:net";

function serverHandler(server: import("native:http").Server, msg: string) {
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
}

{
  const msg = [
    'GET / HTTP/1.1',
    'Host: localhost',
    'Dummy: x\rContent-Length: 23',
    '',
    'GET / HTTP/1.1',
    'Dummy: GET /admin HTTP/1.1',
    'Host: localhost',
    '',
    '',
  ].join('\r\n');

  const server = http.createServer(common.mustNotCall());

  server.listen(0, common.mustSucceed(serverHandler.bind(null, server, msg)));
}

{
  const msg = [
    'POST / HTTP/1.1',
    'Host: localhost',
    'x:x\rTransfer-Encoding: chunked',
    '',
    '1',
    'A',
    '0',
    '',
    '',
  ].join('\r\n');

  const server = http.createServer(common.mustNotCall());

  server.listen(0, common.mustSucceed(serverHandler.bind(null, server, msg)));
}

{
  const msg = [
    'POST / HTTP/1.1',
    'Host: localhost',
    'x:\rTransfer-Encoding: chunked',
    '',
    '1',
    'A',
    '0',
    '',
    '',
  ].join('\r\n');

  const server = http.createServer(common.mustNotCall());

  server.listen(0, common.mustSucceed(serverHandler.bind(null, server, msg)));
}
