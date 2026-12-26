// Port of test/parallel/test-net-bytes-read.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong (types only): the socket's handle the test checks is gone after close is declared on net.Socket.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

declare module "native:net" {
  interface Socket { _handle?: unknown }
}

const big = Buffer.alloc(1024 * 1024);

const handler = common.mustCall((socket: Socket) => {
  socket.end(big);
  server.close();
});

const onListen = common.mustCall(() => {
  let prev = 0;

  function checkRaise(value: number) {
    assert(value > prev);
    prev = value;
  }

  const onData = common.mustCallAtLeast((chunk) => {
    checkRaise(socket.bytesRead);
  });

  const onEnd = common.mustCall(() => {
    assert.strictEqual(socket.bytesRead, prev);
    assert.strictEqual(big.length, prev);
  });

  const onClose = common.mustCall(() => {
    assert(!socket._handle);
    assert.strictEqual(socket.bytesRead, prev);
    assert.strictEqual(big.length, prev);
  });

  const onConnect = common.mustCall(() => {
    socket.on('data', onData);
    socket.on('end', onEnd);
    socket.on('close', onClose);
    socket.end();
  });

  const socket = net.connect((server.address() as AddressInfo).port, onConnect);
});

const server = net.createServer(handler).listen(0, onListen);
