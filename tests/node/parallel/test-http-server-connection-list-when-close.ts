// Port of test/parallel/test-http-server-connection-list-when-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setImmediate } from "native:timers";
import "native:string";
import type { IncomingMessage, Server, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";

function request(server: Server) {
  http.get({
    port: (server.address() as AddressInfo).port,
    path: '/',
  }, (res: IncomingMessage) => {
    res.resume();
  });
}

{
  const server: Server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    //  Hack to not remove parser out of server.connectionList
    //  See `freeParser` in _http_common.js
    req.socket.parser.free = common.mustCall();
    req.socket.on('close', common.mustCall(() => {
      server.close();
    }));
    res.end('ok');
  }).listen(0, common.mustCall(() => {
    request(server);
  }));
}

{
  const server: Server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    // See `freeParser` in _http_common.js
    const { parser } = req.socket;
    parser.free = common.mustCall(() => {
      setImmediate(common.mustCall(() => {
        parser.close();
      }));
    });
    req.socket.on('close', common.mustCall(() => {
      setImmediate(common.mustCall(() => {
        server.close();
      }));
    }));
    res.end('ok');
  }).listen(0, common.mustCall(() => {
    request(server);
  }));
}
