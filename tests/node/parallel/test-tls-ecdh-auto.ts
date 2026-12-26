// Port of test/parallel/test-tls-ecdh-auto.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

// This test ensures that the value "auto" on ecdhCurve option is
// supported to enable automatic curve selection in TLS server.

if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { opensslCli } from "../common/crypto.ts";

if (!opensslCli) {
  common.skip('missing openssl-cli');
}
// common.skip exits, so past this guard opensslCli is the CLI path (`as string` where a callback uses it).

import assert from "native:assert";
import tls from "native:tls";
import { execFile } from "native:child_process";
import * as fixtures from "../common/fixtures.ts";

function loadPEM(n: string) {
  return fixtures.readKey(`${n}.pem`);
}

const options: import("native:tls").TlsOptions = {
  key: loadPEM('agent2-key'),
  cert: loadPEM('agent2-cert'),
  ciphers: '-ALL:ECDHE-RSA-AES128-SHA256',
  ecdhCurve: 'auto',
  maxVersion: 'TLSv1.2',
};

const reply = 'I AM THE WALRUS'; // Something recognizable

const server: import("native:tls").Server = tls.createServer(options, (conn: Socket) => {
  conn.end(reply);
}).listen(0, common.mustCall(() => {
  const args = ['s_client',
                '-cipher', `${options.ciphers}`,
                '-connect', `127.0.0.1:${(server.address() as AddressInfo).port}`];

  execFile(opensslCli as string, args, common.mustSucceed((stdout) => {
    assert(stdout.includes(reply));
    server.close();
  }));
}));
