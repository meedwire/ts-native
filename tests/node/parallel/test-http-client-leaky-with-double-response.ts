// Port of test/parallel/test-http-client-leaky-with-double-response.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --expose-gc
import { setInterval, clearInterval } from "native:timers";
import { JSON } from "native:json";
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";
import { onGC } from "../common/gc.ts";

function createServer() {
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ hello: 'world' }));
    req.socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
  }));

  return new Promise((resolve) => {
    server.listen(0, common.mustCall(() => {
      resolve(server);
    }));
  });
}

async function main() {
  const server = await createServer();
  const req = http.get({
    port: (server.address() as AddressInfo).port,
  }, common.mustCall((res: IncomingMessage) => {
    const chunks = [];
    res.on('data', common.mustCallAtLeast((c) => chunks.push(c), 1));
    res.on('end', common.mustCall(() => {
      const body = Buffer.concat(chunks).toString('utf8');
      const data = JSON.parse(body);
      assert.strictEqual(data.hello, 'world');
    }));
  }));
  const timer = setInterval(global.gc, 300);
  onGC(req, {
    ongc: common.mustCall(() => {
      clearInterval(timer);
      server.close();
    })
  });
}

main();
