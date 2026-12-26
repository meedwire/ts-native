// Port of test/parallel/test-http-extra-response.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Copyright Joyent, Inc. and other Node contributors.
//
// Permission is hereby granted, free of charge, to any person obtaining a
// copy of this software and associated documentation files (the
// "Software"), to deal in the Software without restriction, including
// without limitation the rights to use, copy, modify, merge, publish,
// distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the
// following conditions:
//
// The above copyright notice and this permission notice shall be included
// in all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
// OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
// MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
// NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
// USE OR OTHER DEALINGS IN THE SOFTWARE.
import { console } from "native:console";
import "native:string";
import type { IncomingMessage } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";

// If an HTTP server is broken and sends data after the end of the response,
// node should ignore it and drop the connection.
// Demos this bug: https://github.com/joyent/node/issues/680

const body = 'hello world\r\n';
const fullResponse =
    'HTTP/1.1 500 Internal Server Error\r\n' +
    `Content-Length: ${body.length}\r\n` +
    'Content-Type: text/plain\r\n' +
    'Date: Fri + 18 Feb 2011 06:22:45 GMT\r\n' +
    'Host: 10.20.149.2\r\n' +
    'Access-Control-Allow-Credentials: true\r\n' +
    'Server: badly broken/0.1 (OS NAME)\r\n' +
    '\r\n' +
    body;

const server = net.createServer(function(socket: Socket) {
  let postBody = '';

  socket.setEncoding('utf8');

  socket.on('data', function(chunk: string) {
    postBody += chunk;

    if (postBody.includes('\r\n')) {
      socket.write(fullResponse);
      socket.end(fullResponse);
    }
  });

  socket.on('error', function(err) {
    assert.strictEqual(err.code, 'ECONNRESET');
  });
});


server.listen(0, common.mustCall(function(this: import("native:net").Server) {
  http.get({ port: (this.address() as AddressInfo).port }, common.mustCall(function(res: IncomingMessage) {
    let buffer = '';
    console.log(`Got res code: ${res.statusCode}`);

    res.setEncoding('utf8');
    res.on('data', function(chunk: string) {
      buffer += chunk;
    });

    res.on('end', common.mustCall(function() {
      console.log(`Response ended, read ${buffer.length} bytes`);
      assert.strictEqual(body, buffer);
      server.close();
    }));
  }));
}));
