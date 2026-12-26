// Port of test/parallel/test-tls-no-sslv3.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import __node_child_process from "native:child_process";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { opensslCli } from "../common/crypto.ts";

if (opensslCli === false) {
  common.skip('node compiled without OpenSSL CLI.');
}
// common.skip exits, so past this guard opensslCli is the CLI path (`as string` where a callback uses it).

import assert from "native:assert";
import tls from "native:tls";
const spawn = __node_child_process.spawn;
import * as fixtures from "../common/fixtures.ts";

const cert = fixtures.readKey('rsa_cert.crt');
const key = fixtures.readKey('rsa_private.pem');
const server = tls.createServer({ cert, key }, common.mustNotCall());
const errors: { message: string; }[] = [];
let stderr = '';

server.listen(0, '127.0.0.1', function(this: import("native:net").Server) {
  const address = `${(this.address() as AddressInfo).address}:${(this.address() as AddressInfo).port}`;
  const args = ['s_client',
                '-ssl3',
                '-connect', address];

  const client = spawn(opensslCli as string, args, { stdio: 'pipe' });
  client.stdout!.pipe(process.stdout);
  client.stderr!.pipe(process.stderr);
  client.stderr!.setEncoding('utf8');
  client.stderr!.on('data', (data: string) => stderr += data);

  client.once('exit', common.mustCall(function(exitCode) {
    assert.strictEqual(exitCode, 1);
    server.close();
  }));
});

server.on('tlsClientError', (err) => errors.push(err));

process.on('exit', function() {
  if (/[Uu]nknown option:? -ssl3/.test(stderr)) {
    common.printSkipMessage('`openssl s_client -ssl3` not supported.');
  } else {
    assert.strictEqual(errors.length, 1);
    assert(/:version too low/.test(errors[0].message));
  }
});
