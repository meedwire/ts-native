// Port of test/parallel/test-tls-retain-handle-no-abort.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import util from "native:util";
import * as fixtures from "../common/fixtures.ts";

const sent = 'hello world';
const serverOptions = {
  isServer: true,
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

let ssl: unknown = null;

process.on('exit', function() {
  assert.ok(ssl !== null);
  // If the internal pointer to stream_ isn't cleared properly then this
  // will abort.
  util.inspect(ssl);
});

const server: import("native:tls").Server = tls.createServer(serverOptions, function(s) {
  s.on('data', function() { });
  s.on('end', function() {
    server.close();
    s.destroy();
  });
}).listen(0, function(this: import("native:net").Server) {
  const c = new tls.TLSSocket();
  ssl = c.ssl;
  c.connect((this.address() as AddressInfo).port, function() {
    c.end(sent);
  });
});
