// Port of test/parallel/test-tls-getcipher.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a listener's this is its emitter (Node calls it so).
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
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
// Import fixtures directly from its module
import * as fixtures from "../common/fixtures.ts";

const options = {
  key: fixtures.readKey('agent2-key.pem'),
  cert: fixtures.readKey('agent2-cert.pem'),
  honorCipherOrder: true
};

let clients = 0;
const server: import("native:tls").Server = tls.createServer(options, common.mustCall(() => {
  if (--clients === 0)
    server.close();
}, 2));

server.listen(0, '127.0.0.1', common.mustCall(function(this: import("native:net").Server) {
  clients++;
  tls.connect({
    host: '127.0.0.1',
    port: (this.address() as AddressInfo).port,
    ciphers: 'AES256-SHA256',
    rejectUnauthorized: false,
    maxVersion: 'TLSv1.2',
  }, common.mustCall(function(this: import("native:tls").TLSSocket) {
    const cipher = this.getCipher();
    assert.strictEqual(cipher.name, 'AES256-SHA256');
    assert.strictEqual(cipher.standardName, 'TLS_RSA_WITH_AES_256_CBC_SHA256');
    assert.strictEqual(cipher.version, 'TLSv1.2');
    this.end();
  }));

  clients++;
  tls.connect({
    host: '127.0.0.1',
    port: (this.address() as AddressInfo).port,
    ciphers: 'ECDHE-RSA-AES256-GCM-SHA384',
    rejectUnauthorized: false,
    maxVersion: 'TLSv1.2',
  }, common.mustCall(function(this: import("native:tls").TLSSocket) {
    const cipher = this.getCipher();
    assert.strictEqual(cipher.name, 'ECDHE-RSA-AES256-GCM-SHA384');
    assert.strictEqual(cipher.standardName,
                       'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384');
    assert.strictEqual(cipher.version, 'TLSv1.2');
    this.end();
  }));
}));

tls.createServer({
  key: fixtures.readKey('agent2-key.pem'),
  cert: fixtures.readKey('agent2-cert.pem'),
  ciphers: 'TLS_CHACHA20_POLY1305_SHA256:TLS_AES_256_GCM_SHA384',
  maxVersion: 'TLSv1.3',
}, common.mustCall(function(this: import("native:tls").Server) {
  this.close();
})).listen(0, common.mustCall(function(this: import("native:net").Server) {
  const client: import("native:tls").TLSSocket = tls.connect({
    port: (this.address() as AddressInfo).port,
    ciphers: 'TLS_AES_256_GCM_SHA384',
    maxVersion: 'TLSv1.3',
    rejectUnauthorized: false
  }, common.mustCall(() => {
    const cipher = client.getCipher();
    assert.strictEqual(cipher.name, 'TLS_AES_256_GCM_SHA384');
    assert.strictEqual(cipher.standardName, cipher.name);
    assert.strictEqual(cipher.version, 'TLSv1.3');
    client.end();
  }));
}));
