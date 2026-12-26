// Port of test/parallel/test-net-socket-constructor.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: server.address() is an AddressInfo once listening.
// Out of reach: Node internals with no public API: socket._handle / server._handle (the libuv handle and its methods).
import process from "native:process";
import "native:string";
import type { Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import cluster from "native:cluster";
import net from "native:net";

assert.throws(() => {
  new net.Socket({ fd: -1 });
}, { code: 'ERR_OUT_OF_RANGE' });

assert.throws(() => {
  new net.Socket({ fd: 'foo' });
}, { code: 'ERR_INVALID_ARG_TYPE' });

function test(sock, readable: boolean, writable: boolean) {
  let socket;
  if (sock instanceof net.Socket) {
    socket = sock;
  } else {
    socket = new net.Socket(sock);
    socket.unref();
  }

  assert.strictEqual(socket.readable, readable);
  assert.strictEqual(socket.writable, writable);
}

if (cluster.isPrimary) {
  test(undefined, true, true);

  const server: import("native:net").Server = net.createServer(common.mustCall((socket: Socket) => {
    socket.unref();
    test(socket, true, true);
    test({ handle: socket._handle }, true, true);
    test({ handle: socket._handle, readable: true, writable: true },
         true, true);
    server.close();
  }));

  server.listen(common.mustCall(() => {
    const { port } = server.address() as import("native:net").AddressInfo;
    const socket: Socket = net.connect(port, common.mustCall(() => {
      test(socket, true, true);
      socket.end();
    }));

    test(socket, true, true);
  }));

  cluster.setupPrimary({
    stdio: ['pipe', 'pipe', 'pipe', 'ipc', 'pipe', 'pipe', 'pipe']
  });

  const worker = cluster.fork();
  worker.on('exit', common.mustCall((code, signal) => {
    assert.strictEqual(code, 0);
    assert.strictEqual(signal, null);
  }));
} else {
  test(4, true, true);
  test({ fd: 5 }, true, true);
  test({ fd: 6, readable: true, writable: true }, true, true);
  process.disconnect();
}
