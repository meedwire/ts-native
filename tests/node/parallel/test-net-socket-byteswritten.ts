// Port of test/parallel/test-net-socket-byteswritten.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const server = net.createServer(function(socket: Socket) {
  socket.end();
});

server.listen(0, common.mustCall(function() {
  const socket = net.connect((server.address() as AddressInfo).port);

  // Cork the socket, then write twice; this should cause a writev, which
  // previously caused an err in the bytesWritten count.
  socket.cork();

  socket.write('one');
  socket.write(Buffer.from('twø', 'utf8'));

  socket.uncork();

  // one = 3 bytes, twø = 4 bytes
  assert.strictEqual(socket.bytesWritten, 3 + 4);

  socket.on('connect', common.mustCall(function() {
    assert.strictEqual(socket.bytesWritten, 3 + 4);
  }));

  socket.on('end', common.mustCall(function() {
    assert.strictEqual(socket.bytesWritten, 3 + 4);

    server.close();
  }));
}));
