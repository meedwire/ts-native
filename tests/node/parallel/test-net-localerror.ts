// Port of test/parallel/test-net-localerror.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: connect takes the options (invalid on purpose: @ts-expect-error), the expected code and the error class.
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
import "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const connect = (opts: { host: string; port: number; localAddress?: string; localPort?: string }, code: string, type: { name: string }) => {
  assert.throws(
    // @ts-expect-error: an invalid localAddress/localPort on purpose (the test checks the error).
    () => net.connect(opts),
    { code, name: type.name }
  );
};

connect({
  host: 'localhost',
  port: 0,
  localAddress: 'foobar',
}, 'ERR_INVALID_IP_ADDRESS', TypeError);

connect({
  host: 'localhost',
  port: 0,
  localPort: 'foobar',
}, 'ERR_INVALID_ARG_TYPE', TypeError);
