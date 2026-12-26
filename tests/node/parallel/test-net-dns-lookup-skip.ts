// Port of test/parallel/test-net-dns-lookup-skip.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";

function check(addressType: number) {
  const server: import("native:net").Server = net.createServer(function(client) {
    client.end();
    server.close();
  });

  const address = addressType === 4 ? '127.0.0.1' : '::1';
  server.listen(0, address, function(this: import("native:net").Server) {
    net.connect((this.address() as AddressInfo).port, address)
      .on('lookup', common.mustNotCall());
  });
}

check(4);
common.hasIPv6 && check(6);
