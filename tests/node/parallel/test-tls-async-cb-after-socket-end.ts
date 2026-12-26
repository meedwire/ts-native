// Port of test/parallel/test-tls-async-cb-after-socket-end.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: clientOpts typed ConnectionOptions without the placeholder session: false (a falsy session is ignored by Node); sessionCb typed from the resumeSession callback and called with null (no error) from a const, since the d.ts requires the err argument.
import { console } from "native:console";
import { setTimeout } from "native:timers";
import "native:string";
import __node_crypto from "native:crypto";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";
const SSL_OP_NO_TICKET = __node_crypto.constants.SSL_OP_NO_TICKET;
import tls from "native:tls";

// Check that TLS1.2 session resumption callbacks don't explode when made after
// the tls socket is destroyed. Disable TLS ticket support to force the legacy
// session resumption mechanism to be used.

// TLS1.2 is the last protocol version to support TLS sessions, after that the
// new and resume session events will never be emitted on the server.

const options = {
  secureOptions: SSL_OP_NO_TICKET,
  key: fixtures.readKey('rsa_private.pem'),
  cert: fixtures.readKey('rsa_cert.crt')
};

const server = tls.createServer(options, common.mustCall());

let sessionCb: ((err: Error | null, sessionData?: import("native:buffer").Buffer) => void) | null = null;
let client: { destroy: () => void; } | null = null;

server.on('newSession', common.mustCall((key, session, done) => {
  done();
}));

server.on('resumeSession', common.mustCall((id, cb) => {
  sessionCb = cb;
  // Destroy the client and then call the session cb, to check that the cb
  // doesn't explode when called after the handle has been destroyed.
  next();
}));

server.listen(0, common.mustCall(() => {
  const clientOpts: import("native:tls").ConnectionOptions = {
    // Don't send a TLS1.3/1.2 ClientHello, they contain a fake session_id,
    // which triggers a 'resumeSession' event for client1. TLS1.2 ClientHello
    // won't have a session_id until client2, which will have a valid session.
    maxVersion: 'TLSv1.2',
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false,
  };

  const s1: import("native:tls").TLSSocket = tls.connect(clientOpts, common.mustCall(() => {
    clientOpts.session = s1.getSession();
    console.log('1st secure');

    s1.destroy();
    const s2: import("native:tls").TLSSocket = tls.connect(clientOpts, () => {
      console.log('2nd secure');

      s2.destroy();
    }).on('connect', common.mustCall(() => {
      console.log('2nd connected');
      client = s2;

      next();
    }));
  }));
}));

function next() {
  if (!client || !sessionCb)
    return;

  client.destroy();
  const cb = sessionCb;
  setTimeout(common.mustCall(() => {
    cb(null);
    server.close();
  }), 100);
}
