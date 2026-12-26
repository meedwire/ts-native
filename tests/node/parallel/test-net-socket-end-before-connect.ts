// Port of test/parallel/test-net-socket-end-before-connect.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

import net from "native:net";

const server = net.createServer();

server.listen(common.mustCall(() => {
  const socket = net.createConnection((server.address() as AddressInfo).port);
  socket.on('close', common.mustCall(() => server.close()));
  socket.end();
}));
