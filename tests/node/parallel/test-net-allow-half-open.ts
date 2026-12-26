// Port of test/parallel/test-net-allow-half-open.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

{
  const server: import("native:net").Server = net.createServer(common.mustCall((socket: Socket) => {
    socket.end(Buffer.alloc(1024));
  })).listen(0, common.mustCall(() => {
    const socket = net.connect((server.address() as AddressInfo).port);
    assert.strictEqual(socket.allowHalfOpen, false);
    socket.resume();
    socket.on('end', common.mustCall(() => {
      process.nextTick(() => {
        // Ensure socket is not destroyed straight away
        // without proper shutdown.
        assert(!socket.destroyed);
        server.close();
      });
    }));
    socket.on('finish', common.mustCall(() => {
      assert(!socket.destroyed);
    }));
    socket.on('close', common.mustCall());
  }));
}

{
  const server: import("native:net").Server = net.createServer(common.mustCall((socket: Socket) => {
    socket.end(Buffer.alloc(1024));
  })).listen(0, common.mustCall(() => {
    const socket = net.connect((server.address() as AddressInfo).port);
    assert.strictEqual(socket.allowHalfOpen, false);
    socket.resume();
    socket.on('end', common.mustCall(() => {
      assert(!socket.destroyed);
    }));
    socket.end('asd');
    socket.on('finish', common.mustCall(() => {
      assert(!socket.destroyed);
    }));
    socket.on('close', common.mustCall(() => {
      server.close();
    }));
  }));
}
