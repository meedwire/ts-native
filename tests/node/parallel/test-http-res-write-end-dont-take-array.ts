// Port of test/parallel/test-http-res-write-end-dont-take-array.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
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
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer();

server.once('request', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  server.on('request', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.end(Buffer.from('asdf'));
  }));
  // `res.write()` should accept `string`.
  res.write('string');
  // `res.write()` should accept `buffer`.
  res.write(Buffer.from('asdf'));

  const expectedError = {
    code: 'ERR_INVALID_ARG_TYPE',
    name: 'TypeError',
  };

  // `res.write()` should not accept an Array.
  assert.throws(
    () => {
      // @ts-expect-error: an array is not a valid chunk (the test checks the error)
      res.write(['array']);
    },
    expectedError
  );

  // `res.end()` should not accept an Array.
  assert.throws(
    () => {
      // @ts-expect-error: an array is not a valid chunk (the test checks the error)
      res.end(['moo']);
    },
    expectedError
  );

  // `res.end()` should accept `string`.
  res.end('string');
}));

server.listen(0, function(this: import("native:http").Server) {
  // Just make a request, other tests handle responses.
  http.get({ port: (this.address() as AddressInfo).port }, (res: IncomingMessage) => {
    res.resume();
    // Do it again to test .end(Buffer);
    http.get({ port: (server.address() as AddressInfo).port }, (res: IncomingMessage) => {
      res.resume();
      server.close();
    });
  });
});
