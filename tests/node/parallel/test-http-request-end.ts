// Port of test/parallel/test-http-request-end.js (Node v22.22.2): requires are native:* imports and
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
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const expected = 'Post Body For Test';
const expectedStatusCode = 200;

const server: import("native:http").Server = new http.Server(function(req: IncomingMessage, res: ServerResponse) {
  let result = '';

  req.setEncoding('utf8');
  req.on('data', function(chunk: string) {
    result += chunk;
  });

  req.on('end', common.mustCall(() => {
    assert.strictEqual(result, expected);
    res.writeHead(expectedStatusCode);
    res.end('hello world\n');
    server.close();
  }));

});

server.listen(0, function(this: import("native:http").Server) {
  const req = http.request({
    port: (this.address() as AddressInfo).port,
    path: '/',
    method: 'POST'
  }, function(res: IncomingMessage) {
    assert.strictEqual(res.statusCode, expectedStatusCode);
    res.resume();
  }).on('error', common.mustNotCall());

  const result = req.end(expected);

  assert.strictEqual(req, result);
});
