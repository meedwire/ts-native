// Port of test/parallel/test-tls-max-send-fragment.js (Node v22.22.2): requires are native:* imports and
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
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

const buf = Buffer.allocUnsafe(10000);
let received = 0;
const maxChunk = 768;

const invalidArgumentError = {
  name: 'TypeError',
  code: 'ERR_INVALID_ARG_TYPE'
};

const server: import("native:tls").Server = tls.createServer({
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
}, function(c) {

  // No size is passed.
  assert.throws(() => c.setMaxSendFragment(), invalidArgumentError);

  // Invalid arg is passed.
  [null, undefined, '', {}, false, true, []].forEach((arg) => {
    assert.throws(() => c.setMaxSendFragment(arg), invalidArgumentError);
  });

  [NaN, Infinity, 2 ** 31].forEach((arg) => {
    assert.throws(() => c.setMaxSendFragment(arg), {
      name: 'RangeError',
      code: 'ERR_OUT_OF_RANGE'
    });
  });

  assert.throws(() => c.setMaxSendFragment(Symbol()), { name: 'TypeError' });

  // Lower and upper limits.
  assert(!c.setMaxSendFragment(511));
  assert(!c.setMaxSendFragment(16385));

  // Correct fragment size.
  assert(c.setMaxSendFragment(maxChunk));

  c.end(buf);
}).listen(0, common.mustCall(function(this: import("native:net").Server) {
  const c: import("native:tls").TLSSocket = tls.connect((this.address() as AddressInfo).port, {
    rejectUnauthorized: false
  }, common.mustCall(function() {
    c.on('data', function(chunk) {
      assert(chunk.length <= maxChunk);
      received += chunk.length;
    });

    // Ensure that we receive 'end' event anyway
    c.on('end', common.mustCall(function() {
      c.destroy();
      server.close();
      assert.strictEqual(received, buf.length);
    }));
  }));
}));
