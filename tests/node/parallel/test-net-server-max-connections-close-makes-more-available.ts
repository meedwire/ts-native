// Port of test/parallel/test-net-server-max-connections-close-makes-more-available.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the message lists are strings, the promises resolve with nothing, connections are indexed by number.
import { console } from "native:console";
import process from "native:process";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import "../common/index.ts";
import assert from "native:assert";

import net from "native:net";

// Sets the server's maxConnections property to 1.
// Open 2 connections (connection 0 and connection 1).
// Connection 0  should be accepted.
// Connection 1 should be rejected.
// Closes connection 0.
// Open 2 more connections (connection 2 and 3).
// Connection 2 should be accepted.
// Connection 3 should be rejected.

const connections: Socket[] = [];
const received: string[] = [];
const sent: string[] = [];

function createConnection(index: number) {
  console.error(`creating connection ${index}`);

  return new Promise<void>(function(resolve, reject) {
    const connection = net.createConnection((server.address() as AddressInfo).port, function(this: Socket) {
      const msg = String(index);
      console.error(`sending message: ${msg}`);
      this.write(msg);
      sent.push(msg);
    });

    connection.on('error', function(err) {
      assert.strictEqual(err.code, 'ECONNRESET');
      resolve();
    });

    connection.on('data', function(e) {
      console.error(`connection ${index} received response`);
      resolve();
    });

    connection.on('end', function() {
      console.error(`ending ${index}`);
      resolve();
    });

    connections[index] = connection;
  });
}

function closeConnection(index: number) {
  console.error(`closing connection ${index}`);
  return new Promise<void>(function(resolve, reject) {
    connections[index].on('end', function() {
      resolve();
    });
    connections[index].end();
  });
}

const server = net.createServer(function(socket: Socket) {
  socket.on('data', function(data) {
    console.error(`received message: ${data}`);
    received.push(String(data));
    socket.write('acknowledged');
  });
});

server.maxConnections = 1;

server.listen(0, function() {
  createConnection(0)
    .then(createConnection.bind(null, 1))
    .then(closeConnection.bind(null, 0))
    .then(createConnection.bind(null, 2))
    .then(createConnection.bind(null, 3))
    // @ts-expect-error: the previous promise's value (undefined) reaches server.close as its callback, as upstream; TS types it void.
    .then(server.close.bind(server))
    .then(closeConnection.bind(null, 2));
});

process.on('exit', function() {
  // Confirm that all connections tried to send data...
  assert.deepStrictEqual(sent, ['0', '1', '2', '3']);
  // ...but that only connections 0 and 2 were successful.
  assert.deepStrictEqual(received, ['0', '2']);
});
