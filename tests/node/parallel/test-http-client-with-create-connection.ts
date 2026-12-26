// Port of test/parallel/test-http-client-with-create-connection.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, Server, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";
import * as tmpdir from "../common/tmpdir.ts";

tmpdir.refresh();

let count = 0;
let server1: Server;
let server2: Server;

function request(options: { path: string; socketPath: string; } | { socketPath: string; } | { path: string; port: number; } | { port: number; }) {
  count++;
  http.get({
    ...options,
    createConnection: (...args) => {
      return net.connect(...args);
    }
  }, (res: IncomingMessage) => {
    res.resume();
    res.on('end', () => {
      if (--count === 0) {
        server1.close();
        server2.close();
      }
    });
  });
}

server1 = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  res.end('ok');
}).listen(common.PIPE, () => {
  server2 = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    res.end('ok');
  }).listen(() => {
    request({
      path: '/',
      socketPath: common.PIPE,
    });

    request({
      socketPath: common.PIPE,
    });

    request({
      path: '/',
      port: (server2.address() as AddressInfo).port,
    });

    request({
      port: (server2.address() as AddressInfo).port,
    });
  });
});
