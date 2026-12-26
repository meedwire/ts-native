// Port of test/parallel/test-tls-add-context.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import tls from "native:tls";

function loadPEM(n: string) {
  return fixtures.readKey(`${n}.pem`);
}

const serverOptions = {
  key: loadPEM('agent2-key'),
  cert: loadPEM('agent2-cert'),
  ca: [ loadPEM('ca2-cert') ],
  requestCert: true,
  rejectUnauthorized: false,
};

let connections = 0;

const server = tls.createServer(serverOptions, (c) => {
  if (++connections === 3) {
    server.close();
  }
  if (c.servername === 'unknowncontext') {
    assert.strictEqual(c.authorized, false);
    return;
  }
  assert.strictEqual(c.authorized, true);
});

const secureContext = {
  key: loadPEM('agent1-key'),
  cert: loadPEM('agent1-cert'),
  ca: [ loadPEM('ca1-cert') ],
};
server.addContext('context1', secureContext);
server.addContext('context2', tls.createSecureContext(secureContext));

const clientOptionsBase = {
  key: loadPEM('agent1-key'),
  cert: loadPEM('agent1-cert'),
  ca: [ loadPEM('ca1-cert') ],
  rejectUnauthorized: false,
};

server.listen(0, common.mustCall(() => {
  const client1 = tls.connect({
    ...clientOptionsBase,
    port: (server.address() as AddressInfo).port,
    servername: 'context1',
  }, common.mustCall(() => {
    client1.end();
  }));

  const client2 = tls.connect({
    ...clientOptionsBase,
    port: (server.address() as AddressInfo).port,
    servername: 'context2',
  }, common.mustCall(() => {
    client2.end();
  }));

  const client3 = tls.connect({
    ...clientOptionsBase,
    port: (server.address() as AddressInfo).port,
    servername: 'unknowncontext',
  }, common.mustCall(() => {
    client3.end();
  }));
}));
