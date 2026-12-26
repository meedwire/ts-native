// Port of test/parallel/test-net-socket-reset-twice.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";

const server = net.createServer();
server.listen(0);
const port = (server.address() as AddressInfo).port;
const conn = net.createConnection(port);

conn.on('error', common.mustCall(() => {
  conn.resetAndDestroy();
}));

conn.on('close', common.mustCall());
server.close();
