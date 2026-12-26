// Port of test/parallel/test-tls-connect-stream-writes.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import { Buffer, type BufferEncoding } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import stream, { type StreamCallback } from "native:stream";
import net from "native:net";
import * as fixtures from "../common/fixtures.ts";

const options = { key: fixtures.readKey('rsa_private.pem'),
                  cert: fixtures.readKey('rsa_cert.crt'),
                  ca: [ fixtures.readKey('rsa_ca.crt') ],
                  ciphers: 'AES256-GCM-SHA384' };
const content = 'hello world';
const recv_bufs: Buffer[] = [];
let send_data = '';
const server = tls.createServer(options, function(s) {
  s.on('data', function(c: Buffer) {
    recv_bufs.push(c);
  });
});
server.listen(0, function(this: import("native:net").Server) {
  const raw = net.connect((this.address() as AddressInfo).port);

  let pending = false;
  raw.on('readable', function() {
    if (pending)
      // @ts-expect-error: Node's test calls _read() without a size; the read() given to the Duplex takes none
      p._read();
  });

  const p = new stream.Duplex({
    read: function read() {
      pending = false;

      const chunk = raw.read();
      if (chunk) {
        this.push(chunk);
      } else {
        pending = true;
      }
    },
    // A Duplex without objectMode hands write() Buffers (decodeStrings).
    write: function write(data: Buffer, enc: BufferEncoding, cb: StreamCallback) {
      raw.write(data, enc, cb);
    }
  });

  const socket: import("native:tls").TLSSocket = tls.connect({
    socket: p,
    rejectUnauthorized: false
  }, function() {
    for (let i = 0; i < 50; ++i) {
      socket.write(content);
      send_data += content;
    }
    socket.end();
    server.close();
  });
});

process.on('exit', function() {
  const recv_data = (Buffer.concat(recv_bufs)).toString();
  assert.strictEqual(send_data, recv_data);
});
