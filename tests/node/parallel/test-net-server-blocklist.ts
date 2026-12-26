// Port of test/parallel/test-net-server-blocklist.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
import net from "native:net";
import type { AddressInfo } from "native:net";

const blockList = new net.BlockList();
blockList.addAddress(common.localhostIPv4);

const server = net.createServer({ blockList }, common.mustNotCall());
server.listen(0, common.localhostIPv4, common.mustCall(() => {
  // Adaptation: server.address() is `string | AddressInfo | null` (a pipe server answers its path); this one listens on TCP.
  const adddress = server.address() as AddressInfo;
  const socket = net.connect({
    localAddress: common.localhostIPv4,
    host: adddress.address,
    port: adddress.port
  });
  socket.on('close', common.mustCall(() => {
    server.close();
  }));
}));
