// Port of test/parallel/test-net-socket-close-after-end.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

import assert from "native:assert";
import net from "native:net";

const server = net.createServer();

server.on('connection', (socket: Socket) => {
  let endEmitted = false;

  socket.once('readable', () => {
    setTimeout(() => {
      socket.read();
    }, common.platformTimeout(100));
  });
  socket.on('end', () => {
    endEmitted = true;
  });
  socket.on('close', () => {
    assert(endEmitted);
    server.close();
  });
  socket.end('foo');
});

server.listen(common.mustCall(() => {
  const socket: Socket = net.createConnection((server.address() as AddressInfo).port, () => {
    socket.end('foo');
  });
}));
