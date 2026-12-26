// Port of test/parallel/test-https-foafssl.js (Node v22.22.2): requires are native:* imports and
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
import __node_child_process from "native:child_process";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { opensslCli } from "../common/crypto.ts";

if (!opensslCli) {
  common.skip('node compiled without OpenSSL CLI.');
}
// common.skip exits, so past this guard opensslCli is the CLI path (`as string` where a callback uses it).

import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";
import https from "native:https";
import { TLSSocket, type PeerCertificate } from "native:tls";
const spawn = __node_child_process.spawn;

const options = {
  key: fixtures.readKey('rsa_private.pem'),
  cert: fixtures.readKey('rsa_cert.crt'),
  requestCert: true,
  rejectUnauthorized: false
};

const webIdUrl = 'URI:http://example.com/#me';
const modulus = fixtures.readKey('rsa_cert_foafssl_b.modulus', 'ascii').replace(/\n/g, '');
const exponent = fixtures.readKey('rsa_cert_foafssl_b.exponent', 'ascii').replace(/\n/g, '');

const body = 'hello world\n';
let cert: PeerCertificate | Record<string, never>;

const server = https.createServer(options, common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  console.log('got request');

  // An https request arrives on a TLSSocket (IncomingMessage types its socket as net.Socket).
  const connection = req.connection;
  assert.ok(connection instanceof TLSSocket);
  cert = connection.getPeerCertificate();

  assert.strictEqual(cert.subjectaltname, webIdUrl);
  assert.strictEqual(cert.exponent, exponent);
  assert.strictEqual(cert.modulus, modulus);
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end(body, () => { console.log('stream finished'); });
  console.log('sent response');
}));

server.listen(0, function(this: import("native:http").Server) {
  const args = ['s_client',
                '-quiet',
                '-connect', `127.0.0.1:${(this.address() as AddressInfo).port}`,
                '-cert', fixtures.path('keys/rsa_cert_foafssl_b.crt'),
                '-key', fixtures.path('keys/rsa_private_b.pem')];

  const client = spawn(opensslCli as string, args);

  client.stdout!.on('data', function(data) {
    console.log('response received');
    const message = data.toString();
    const contents = message.split('\r\n\r\n').pop();
    assert.strictEqual(body, contents);
    server.close((e: unknown) => {
      assert.ifError(e);
      console.log('server closed');
    });
    console.log('server.close() called');
  });

  client.stdin!.write('GET /\r\n\r\n');

  client.on('error', function(error) {
    throw error;
  });
});
