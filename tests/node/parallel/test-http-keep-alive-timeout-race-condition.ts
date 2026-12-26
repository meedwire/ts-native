// Port of test/parallel/test-http-keep-alive-timeout-race-condition.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { Agent, IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";

const makeRequest = (port: number, agent: Agent) =>
  new Promise<void>((resolve, reject) => {
    const req = http.get(
      { path: '/', port, agent },
      (res: IncomingMessage) => {
        res.resume();
        res.on('end', () => resolve());
      },
    );
    req.on('error', (e: Error) => reject(e));
    req.end();
  });

const server = http.createServer(
  { keepAliveTimeout: common.platformTimeout(2000), keepAlive: true },
  common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    const body = 'hello world\n';
    res.writeHead(200, { 'Content-Length': body.length });
    res.write(body);
    res.end();
  }, 2)
);

const agent = new http.Agent({ maxSockets: 5, keepAlive: true });

server.listen(0, common.mustCall(async function(this: import("native:http").Server) {
  await makeRequest((this.address() as AddressInfo).port, agent);
  // Block the event loop for 2 seconds
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
  await makeRequest((this.address() as AddressInfo).port, agent);
  server.close();
  agent.destroy();
}));
