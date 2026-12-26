// Port of test/parallel/test-tls-handshake-exception.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a listener's this is its emitter (Node calls it so).
// Typed: server.address() is an AddressInfo once listening.
// Verify that exceptions from a callback don't result in
// failed CHECKs when trying to print the exception message.
// This test is convoluted because it needs to trigger a callback
// into JS land at just the right time when an exception is pending,
// and does so by exploiting a weakness in the streams infrastructure.
// I won't shed any tears if this test ever becomes invalidated.
import process from "native:process";
import "native:string";
import * as __node____common_fixtures from "../common/fixtures.ts";
import __node_https from "native:https";
import __node_net from "native:net";
import __node_tls from "native:tls";
import __node_assert from "native:assert";
import __node_stream from "native:stream";
import __node_child_process from "native:child_process";
import type { Socket } from "native:net";
import type { StreamCallback } from "native:stream";
import type { Buffer, BufferEncoding } from "native:buffer";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

if (process.argv[2] === 'child') {
  const fixtures = __node____common_fixtures;
  const https = __node_https;
  const net = __node_net;
  const tls = __node_tls;
  const { Duplex } = __node_stream;
  const { mustCall } = common;

  const cert = fixtures.readKey('rsa_cert.crt');
  const key = fixtures.readKey('rsa_private.pem');

  net.createServer(mustCall(onplaintext)).listen(0, mustCall(onlisten));

  function onlisten(this: import("native:net").Server) {
    const { port } = this.address() as import("native:net").AddressInfo;
    https.get({ port, rejectUnauthorized: false });
  }

  function onplaintext(c: Socket) {
    const d = new class extends Duplex {
      _read(n: number) {
        const data = c.read(n);
        if (data) d.push(data);
      }
      // `_write(...xs)` forwarded whole: the Writable side hands (chunk, encoding, callback), chunk a Buffer.
      _write(chunk: Buffer, encoding: BufferEncoding, callback: StreamCallback) {
        c.write(chunk, encoding, callback);
      }
    }();
    c.on('data', d.push.bind(d));

    const options = { key, cert };
    const fail = () => { throw new Error('eyecatcher'); };
    tls.createServer(options, mustCall(fail)).emit('connection', d);
  }
} else {
  const assert: typeof __node_assert = __node_assert;
  const { spawnSync } = __node_child_process;
  const result = spawnSync(process.execPath, [process.argv[1], 'child']);
  const stderr = result.stderr.toString();
  const ok = stderr.includes('Error: eyecatcher');
  assert(ok, stderr);
}
