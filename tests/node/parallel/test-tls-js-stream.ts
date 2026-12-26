// Port of test/parallel/test-tls-js-stream.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { console } from "native:console";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";

import net from "native:net";
import stream, { type StreamCallback } from "native:stream";
import type { Buffer, BufferEncoding } from "native:buffer";
import tls from "native:tls";

const server: import("native:tls").Server = tls.createServer({
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
}, common.mustCall(function(c) {
  console.log('new client');

  c.resume();
  c.end('ohai');
})).listen(0, common.mustCall(function(this: import("native:net").Server) {
  const raw = net.connect((this.address() as AddressInfo).port);

  let pending = false;
  raw.on('readable', function() {
    if (pending)
      // @ts-expect-error: Node's test calls _read() without a size; the read() given to the Duplex takes none
      p._read();
  });

  raw.on('end', function() {
    p.push(null);
  });

  const p = new stream.Duplex({
    read: function read() {
      pending = false;

      const chunk = raw.read();
      if (chunk) {
        console.log('read', chunk);
        this.push(chunk);
      } else {
        pending = true;
      }
    },
    // A Duplex without objectMode hands write() Buffers (decodeStrings).
    write: function write(data: Buffer, enc: BufferEncoding, cb: StreamCallback) {
      console.log('write', data, enc);
      raw.write(data, enc, cb);
    }
  });

  const socket: import("native:tls").TLSSocket = tls.connect({
    socket: p,
    rejectUnauthorized: false
  }, common.mustCall(function() {
    console.log('client secure');

    socket.resume();
    socket.end('hello');
  }));

  socket.once('close', function() {
    console.log('client close');
    server.close();
  });
}));
