// Port of test/parallel/test-net-connect-reset-before-connected.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";

const server = net.createServer();
server.listen(0);
const port = (server.address() as AddressInfo).port;
const socket = net.connect(port, common.localhostIPv4, common.mustNotCall());
socket.on('error', common.mustNotCall());
server.close();
socket.resetAndDestroy();
// `reset` waiting socket connected to sent the RST packet
socket.destroy();
