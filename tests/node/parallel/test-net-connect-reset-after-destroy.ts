// Port of test/parallel/test-net-connect-reset-after-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";
import assert from "native:assert";

const server = net.createServer();
server.listen(0, common.mustCall(function() {
  const port = (server.address() as AddressInfo).port;
  const conn = net.createConnection(port);
  server.on('connection', (socket: Socket) => {
    socket.on('error', common.expectsError({
      code: 'ECONNRESET',
      message: 'read ECONNRESET',
      name: 'Error'
    }));
  });

  conn.on('connect', common.mustCall(function() {
    assert.strictEqual(conn, conn.resetAndDestroy().destroy());
    conn.on('error', common.mustNotCall());

    conn.write(Buffer.from('fzfzfzfzfz'), common.expectsError({
      code: 'ERR_STREAM_DESTROYED',
      message: 'Cannot call write after a stream was destroyed',
      name: 'Error'
    }));
    server.close();
  }));
}));
