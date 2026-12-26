// Port of test/parallel/test-tls-close-event-after-write.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: cconn typed as TLSSocket | null and the connect callback uses an annotated this (also inside the data listener) so no narrowing is lost; same calls.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

// Issue #24984
// 'close' event isn't emitted on a TLS connection if it's been written to
// (but 'end' and 'finish' events are). Without a fix, this test won't exit.

import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";
let cconn: import("native:tls").TLSSocket | null = null;
let sconn: { resume: () => void; end: (arg0: Buffer) => void; } | null = null;
let read_len = 0;
const buffer_size = 1024 * 1024;

function test() {
  if (cconn && sconn) {
    cconn.resume();
    sconn.resume();
    sconn.end(Buffer.alloc(buffer_size));
  }
}

const server: import("native:tls").Server = tls.createServer({
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
}, (c) => {
  c.on('close', common.mustCall(() => server.close()));
  sconn = c;
  test();
}).listen(0, common.mustCall(function(this: import("native:net").Server) {
  tls.connect((this.address() as AddressInfo).port, {
    rejectUnauthorized: false
  }, common.mustCall(function(this: import("native:tls").TLSSocket) {
    cconn = this;
    this.on('data', (d: Buffer) => {
      read_len += d.length;
      if (read_len === buffer_size) {
        this.end();
      }
    });
    test();
  }));
}));
