// Port of test/parallel/test-tls-secure-session.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import tls from "native:tls";

const options = {
  key: fixtures.readKey('agent1-key.pem'),

  // NOTE: Certificate Common Name is 'agent1'
  cert: fixtures.readKey('agent1-cert.pem'),

  // NOTE: TLS 1.3 creates new session ticket **after** handshake so
  // `getSession()` output will be different even if the session was reused
  // during the handshake.
  secureProtocol: 'TLSv1_2_method'
};

const server = tls.createServer(options, common.mustCall((socket: Socket) => {
  socket.end();
})).listen(0, common.mustCall(() => {
  let connected = false;
  let session: unknown = null;

  const client = tls.connect({
    rejectUnauthorized: false,
    port: (server.address() as AddressInfo).port,
  }, common.mustCall(() => {
    assert(!connected);
    assert(!session);

    connected = true;
  }));

  client.on('session', common.mustCall((newSession) => {
    assert(connected);
    assert(!session);

    session = newSession;

    client.end();
    server.close();
  }));
}));
