// Port of test/parallel/test-tls-alert.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted: tls.Server(...)/https.Server(...)/https.Agent(...) without `new` take `new` (Node's constructors return `new` themselves).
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
if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { hasOpenSSL, opensslCli } from "../common/crypto.ts";

if (!opensslCli) {
  common.skip('node compiled without OpenSSL CLI.');
}
// common.skip exits, so past this guard opensslCli is the CLI path (`as string` where a callback uses it).

import assert from "native:assert";
import { execFile } from "native:child_process";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

function loadPEM(n: string) {
  return fixtures.readKey(`${n}.pem`);
}

const server: import("native:tls").Server = new tls.Server({
  secureProtocol: 'TLSv1_2_server_method',
  key: loadPEM('agent2-key'),
  cert: loadPEM('agent2-cert')
// Node's test passes null for the listener (no 'secureConnection' handler); undefined says the same.
}, undefined).listen(0, common.mustCall(() => {
  const args = ['s_client', '-quiet', '-tls1_1',
                '-cipher', (hasOpenSSL(3, 1) ? 'DEFAULT:@SECLEVEL=0' : 'DEFAULT'),
                '-connect', `127.0.0.1:${(server.address() as AddressInfo).port}`];

  execFile(opensslCli as string, args, common.mustCall((err, _, stderr) => {
    assert.strictEqual(err!.code, 1);
    assert.match(stderr, /SSL alert number 70/);
    server.close();
  }));
}));
