// Port of test/parallel/test-net-socket-local-address.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the two lists collect socket ports (number | undefined).
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
// Skip test in FreeBSD jails
if (common.inFreeBSDJail)
  common.skip('In a FreeBSD jail');

import assert from "native:assert";
import net from "native:net";

let conns = 0;
const clientLocalPorts: (number | undefined)[] = [];
const serverRemotePorts: (number | undefined)[] = [];
const client = new net.Socket();
const server = net.createServer((socket: Socket) => {
  serverRemotePorts.push(socket.remotePort);
  socket.end();
});

server.on('close', common.mustCall(() => {
  // Client and server should agree on the ports used
  assert.deepStrictEqual(serverRemotePorts, clientLocalPorts);
  assert.strictEqual(conns, 2);
}));

server.listen(0, common.localhostIPv4, connect);

function connect() {
  if (conns === 2) {
    server.close();
    return;
  }

  conns++;
  client.once('close', connect);
  assert.strictEqual(
    client,
    client.connect((server.address() as AddressInfo).port, common.localhostIPv4, () => {
      clientLocalPorts.push(client.localPort);
    })
  );
}
