// Port of test/parallel/test-net-child-process-connect-reset.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: process.send is non-null in the IPC child; the 'message' payload is annotated with the shape the child sends.
import process from "native:process";
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import { spawn } from "native:child_process";
import net from "native:net";

if (process.argv[2] === 'child') {
  const server = net.createServer(common.mustCall());
  server.listen(0, common.mustCall(() => {
    process.send!({ type: 'ready', data: { port: (server.address() as AddressInfo).port } });
  }));
} else {
  const cp = spawn(process.execPath,
                   [process.argv[1], 'child'],
                   {
                     stdio: ['ipc', 'inherit', 'inherit']
                   });

  cp.on('exit', common.mustCall((code, signal) => {
    assert.strictEqual(code, null);
    assert.strictEqual(signal, 'SIGKILL');
  }));

  cp.on('message', common.mustCall((msg: { type: string; data: { port: number } }) => {
    const { type, data } = msg;
    assert.strictEqual(type, 'ready');
    const port = data.port;

    const conn = net.createConnection({
      port,
      onread: {
        buffer: Buffer.alloc(65536),
        callback: () => {},
      }
    });

    conn.on('error', (err) => {
      // Error emitted on Windows.
      assert.strictEqual(err.code, 'ECONNRESET');
    });

    conn.on('connect', common.mustCall(() => {
      cp.kill('SIGKILL');
    }));
  }));
}
