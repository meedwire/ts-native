// Port of test/parallel/test-net-persistent-keepalive.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

let serverConnection: Socket;
let clientConnection: Socket;
const echoServer: import("native:net").Server = net.createServer(function(connection: Socket) {
  serverConnection = connection;
  setTimeout(function() {
    // Make sure both connections are still open
    assert.strictEqual(serverConnection.readyState, 'open');
    assert.strictEqual(clientConnection.readyState, 'open');
    serverConnection.end();
    clientConnection.end();
    echoServer.close();
  }, 600);
  connection.setTimeout(0);
  assert.strictEqual(typeof connection.setKeepAlive, 'function');
  connection.on('end', function() {
    connection.end();
  });
});
echoServer.listen(0);

echoServer.on('listening', function(this: import("native:net").Server) {
  clientConnection = new net.Socket();
  // Send a keepalive packet after 1000 ms
  // and make sure it persists
  const s = clientConnection.setKeepAlive(true, 400);
  assert.ok(s instanceof net.Socket);
  clientConnection.connect((this.address() as AddressInfo).port);
  clientConnection.setTimeout(0);
});
