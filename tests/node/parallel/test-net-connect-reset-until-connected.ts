// Port of test/parallel/test-net-connect-reset-until-connected.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";

function barrier(count: number, cb: (() => Socket)) {
  return function() {
    if (--count === 0)
      cb();
  };
}

const server = net.createServer();
server.listen(0, common.mustCall(function() {
  const port = (server.address() as AddressInfo).port;
  const conn = net.createConnection(port);
  const connok = barrier(2, () => conn.resetAndDestroy());
  conn.on('close', common.mustCall());
  server.on('connection', (socket: Socket) => {
    connok();
    socket.on('error', common.expectsError({
      code: 'ECONNRESET',
      message: 'read ECONNRESET',
      name: 'Error'
    }));
    server.close();
  });
  conn.on('connect', connok);
}));
