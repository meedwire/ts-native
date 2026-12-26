// Port of test/parallel/test-tls-getcertificate-x509.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";
import { X509Certificate } from "native:crypto";

const options = {
  key: fixtures.readKey('agent6-key.pem'),
  cert: fixtures.readKey('agent6-cert.pem')
};

const server = tls.createServer(options, function(cleartext) {
  cleartext.end('World');
});

server.once('secureConnection', common.mustCall(function(socket: import("native:tls").TLSSocket) {
  const cert = socket.getX509Certificate();
  assert(cert instanceof X509Certificate);
  assert.match(cert.serialNumber, /5B75D77EDC7FB5B7FA9F1424DA4C64FB815DCBDE/i);
}));

server.listen(0, common.mustCall(function(this: import("native:net").Server) {
  const socket: import("native:tls").TLSSocket = tls.connect({
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false
  }, common.mustCall(function() {
    const peerCert = socket.getPeerX509Certificate();
    assert(peerCert!.issuerCertificate instanceof X509Certificate);
    assert.strictEqual(peerCert!.issuerCertificate.issuerCertificate, undefined);
    assert.match(peerCert!.issuerCertificate.serialNumber, /147D36C1C2F74206DE9FAB5F2226D78ADB00A425/i);
    server.close();
  }));
  socket.end('Hello');
}));
