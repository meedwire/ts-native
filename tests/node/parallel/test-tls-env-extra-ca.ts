// Port of test/parallel/test-tls-env-extra-ca.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Certs in NODE_EXTRA_CA_CERTS are used for TLS peer validation
// Adaptation: port/PORT converted explicitly (Number/String) because the typed API wants number and env values are strings; same runtime values.
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";
import { fork } from "native:child_process";
// The CommonJS module body: it returns early at the top level.
function moduleBody() {
if (!common.hasCrypto)
  common.skip('missing crypto');

if (process.env.CHILD) {
  const copts = {
    port: Number(process.env.PORT),
    checkServerIdentity: common.mustCall(),
  };
  const client: import("native:tls").TLSSocket = tls.connect(copts, common.mustCall(function() {
    client.end('hi');
  }));
  return;
}

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
};

const server: import("native:tls").Server = tls.createServer(options, common.mustCall(function(s) {
  s.end('bye');
  server.close();
})).listen(0, common.mustCall(function(this: import("native:net").Server) {
  const env = {
    ...process.env,
    CHILD: 'yes',
    PORT: String((this.address() as AddressInfo).port),
    NODE_EXTRA_CA_CERTS: fixtures.path('keys', 'ca1-cert.pem')
  };

  fork(process.argv[1], { env }).on('exit', common.mustCall(function(status) {
    // Client did not succeed in connecting
    assert.strictEqual(status, 0);
  }));
}));
}
moduleBody();
