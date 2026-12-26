// Port of test/parallel/test-http-set-trailers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the three tests receive the server port (a number) through util.promisify.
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
import { setTimeout, clearTimeout, type NativeTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";
import util from "native:util";

// First, we test an HTTP/1.0 request.
function testHttp10(port: number, callback: () => void) {
  const c = net.createConnection(port);

  c.setEncoding('utf8');

  c.on('connect', () => {
    c.write('GET / HTTP/1.0\r\n\r\n');
  });

  let res_buffer = '';
  c.on('data', (chunk: string) => {
    res_buffer += chunk;
  });

  c.on('end', function() {
    c.end();
    assert.doesNotMatch(
      res_buffer,
      /x-foo/,
      `No trailer in HTTP/1.0 response. Response buffer: ${res_buffer}`
    );
    callback();
  });
}

// Now, we test an HTTP/1.1 request.
function testHttp11(port: number, callback: () => void) {
  const c = net.createConnection(port);

  c.setEncoding('utf8');

  let tid: number | NativeTimeout;
  c.on('connect', function() {
    c.write('GET / HTTP/1.1\r\nHost: example.com\r\n\r\n');
    tid = setTimeout(common.mustNotCall(), 2000, 'Couldn\'t find last chunk.');
  });

  let res_buffer = '';
  c.on('data', function(chunk: string) {
    res_buffer += chunk;
    if (/0\r\n/.test(res_buffer)) { // got the end.
      clearTimeout(tid);
      assert.match(
        res_buffer,
        /0\r\nx-foo: bar\r\n\r\n$/,
        `No trailer in HTTP/1.1 response. Response buffer: ${res_buffer}`
      );
      callback();
    }
  });
}

// Now, see if the client sees the trailers.
function testClientTrailers(port: number, callback: () => void) {
  http.get({ port, path: '/hello', headers: {} }, (res: IncomingMessage) => {
    res.on('end', function() {
      assert.ok('x-foo' in res.trailers,
                `${util.inspect(res.trailers)} misses the 'x-foo' property`);
      callback();
    });
    res.resume();
  });
}

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200, [['content-type', 'text/plain']]);
  res.addTrailers({ 'x-foo': 'bar' });
  res.end('stuff\n');
});
server.listen(0, () => {
  Promise.all([testHttp10, testHttp11, testClientTrailers]
    .map((f) => util.promisify(f))
    .map((f) => f((server.address() as AddressInfo).port)))
    .then(() => server.close());
});
