// Port of test/parallel/test-tls-socket-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the `tls.connect` callback annotates `this: TLSSocket` (the contextual type is not inferred).
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import net from "native:net";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

const key = fixtures.readKey('agent1-key.pem');
const cert = fixtures.readKey('agent1-cert.pem');

const secureContext = tls.createSecureContext({ key, cert });

const server: import("native:net").Server = net.createServer(common.mustCall((conn: Socket) => {
  const options = { isServer: true, secureContext, server };
  const socket = new tls.TLSSocket(conn, options);
  socket.once('data', common.mustCall(() => {
    socket._destroySSL();  // Should not crash.
    socket.destroy();
    server.close();
  }));
}));

server.listen(0, function(this: import("native:net").Server) {
  const options = {
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
  };
  tls.connect(options, function(this: import("native:tls").TLSSocket) {
    this.write('*'.repeat(1 << 20));  // Write more data than fits in a frame.
    this.on('error', this.destroy);  // Server closes connection on us.
  });
});
