// Port of test/parallel/test-net-bytes-written-large.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

// Regression test for https://github.com/nodejs/node/issues/19562:
// Writing to a socket first tries to push through as much data as possible
// without blocking synchronously, and, if that is not enough, queues more
// data up for asynchronous writing.
// Check that `bytesWritten` accounts for both parts of a write.

const N = 10000000;
{
  // Variant 1: Write a Buffer.
  const server: import("native:net").Server = net.createServer(common.mustCall((socket: Socket) => {
    socket.end(Buffer.alloc(N), common.mustCall(() => {
      assert.strictEqual(socket.bytesWritten, N);
    }));
    assert.strictEqual(socket.bytesWritten, N);
  })).listen(0, common.mustCall(() => {
    const client = net.connect((server.address() as AddressInfo).port);
    client.resume();
    client.on('close', common.mustCall(() => {
      assert.strictEqual(client.bytesRead, N);
      server.close();
    }));
  }));
}

{
  // Variant 2: Write a string.
  const server: import("native:net").Server = net.createServer(common.mustCall((socket: Socket) => {
    socket.end('a'.repeat(N), common.mustCall(() => {
      assert.strictEqual(socket.bytesWritten, N);
    }));
    assert.strictEqual(socket.bytesWritten, N);
  })).listen(0, common.mustCall(() => {
    const client = net.connect((server.address() as AddressInfo).port);
    client.resume();
    client.on('close', common.mustCall(() => {
      assert.strictEqual(client.bytesRead, N);
      server.close();
    }));
  }));
}

{
  // Variant 2: writev() with mixed data.
  const server: import("native:net").Server = net.createServer(common.mustCall((socket: Socket) => {
    socket.cork();
    socket.write('a'.repeat(N));
    assert.strictEqual(socket.bytesWritten, N);
    socket.write(Buffer.alloc(N));
    assert.strictEqual(socket.bytesWritten, 2 * N);
    socket.end('', common.mustCall(() => {
      assert.strictEqual(socket.bytesWritten, 2 * N);
    }));
    socket.uncork();
  })).listen(0, common.mustCall(() => {
    const client = net.connect((server.address() as AddressInfo).port);
    client.resume();
    client.on('close', common.mustCall(() => {
      assert.strictEqual(client.bytesRead, 2 * N);
      server.close();
    }));
  }));
}
