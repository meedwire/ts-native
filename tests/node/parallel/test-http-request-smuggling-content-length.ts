// Port of test/parallel/test-http-request-smuggling-content-length.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";
import assert from "native:assert";

// Verify that a request with a space before the content length will result
// in a 400 Bad Request.

const server = http.createServer(common.mustNotCall());

server.listen(0, common.mustCall(start));

function start() {
  const sock = net.connect((server.address() as AddressInfo).port);

  sock.write('GET / HTTP/1.1\r\nHost: localhost:5000\r\n' +
    'Content-Length : 5\r\n\r\nhello');

  let body = '';
  sock.setEncoding('utf8');
  sock.on('data', (chunk: string) => {
    body += chunk;
  });
  sock.on('end', common.mustCall(function() {
    assert.strictEqual(body, 'HTTP/1.1 400 Bad Request\r\n' +
      'Connection: close\r\n\r\n');
    server.close();
  }));
}
