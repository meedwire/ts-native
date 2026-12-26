// Port of test/parallel/test-http-head-throw-on-response-body-write.js (Node v22.22.2): requires are native:* imports and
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

{
  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200);
    res.end('this is content');
  });
  server.listen(0);

  server.on('listening', common.mustCall(function(this: import("native:http").Server) {
    const req = http.request({
      port: (this.address() as AddressInfo).port,
      method: 'HEAD',
      path: '/'
    }, common.mustCall((res: IncomingMessage) => {
      res.resume();
      res.on('end', common.mustCall(function() {
        server.close();
      }));
    }));
    req.end();
  }));
}

{
  const server = http.createServer({
    rejectNonStandardBodyWrites: true,
  }, (req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(204);
    assert.throws(() => {
      res.write('this is content');
    }, {
      code: 'ERR_HTTP_BODY_NOT_ALLOWED',
      name: 'Error',
      message: 'Adding content for this request method or response status is not allowed.'
    });
    res.end();
  });
  server.listen(0);

  server.on('listening', common.mustCall(function(this: import("native:http").Server) {
    const req = http.request({
      port: (this.address() as AddressInfo).port,
      method: 'GET',
      path: '/'
    }, common.mustCall((res: IncomingMessage) => {
      res.resume();
      res.on('end', common.mustCall(function() {
        server.close();
      }));
    }));
    req.end();
  }));
}

{
  const server = http.createServer({
    rejectNonStandardBodyWrites: false,
  }, (req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200);
    res.end('this is content');
  });
  server.listen(0);

  server.on('listening', common.mustCall(function(this: import("native:http").Server) {
    const req = http.request({
      port: (this.address() as AddressInfo).port,
      method: 'HEAD',
      path: '/'
    }, common.mustCall((res: IncomingMessage) => {
      res.resume();
      res.on('end', common.mustCall(function() {
        server.close();
      }));
    }));
    req.end();
  }));
}
