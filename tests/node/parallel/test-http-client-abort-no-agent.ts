// Port of test/parallel/test-http-client-abort-no-agent.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, NetConnectOpts, Socket } from "native:net";
import type { RequestOptions } from "native:http";
import type { Duplex } from "native:stream";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";

const server = http.createServer(common.mustNotCall());

server.listen(0, common.mustCall(() => {
  const req = http.get({
    createConnection(options: RequestOptions, oncreate: (error: Error | null, socket?: Duplex) => void) {
      // Node registers oncreate itself as the 'connect' listener; ClientRequest's oncreate runs once and has
      // already received the returned socket, so forwarding through a typed listener changes nothing.
      const socket = net.createConnection(options as NetConnectOpts, function(this: Socket) { oncreate(null, this); });
      socket.once('close', () => server.close());
      return socket;
    },
    port: (server.address() as AddressInfo).port
  });

  req.abort();
}));
