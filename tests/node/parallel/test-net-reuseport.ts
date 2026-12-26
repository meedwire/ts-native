// Port of test/parallel/test-net-reuseport.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import { checkSupportReusePort, options } from "../common/net.ts";
import net from "native:net";

function test(host: string) {
  const server1 = net.createServer();
  const server2 = net.createServer();
  server1.listen({ ...options, host }, common.mustCall(() => {
    const port = (server1.address() as AddressInfo).port;
    server2.listen({ ...options, host, port }, common.mustCall(() => {
      server1.close();
      server2.close();
    }));
  }));
}

checkSupportReusePort()
.then(() => {
  test('127.0.0.1');
  common.hasIPv6 && test('::');
}, () => {
  common.skip('The `reusePort` option is not supported');
});
