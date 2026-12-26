// Port of test/parallel/test-http-server-keep-alive-timeout.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, Server, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";

const tests: { (cb: ((error?: Error) => void) | undefined): void; (cb: ((error?: Error) => void) | undefined): void; }[] = [];

function test(fn: { (cb: ((error?: Error) => void) | undefined): void; (cb: ((error?: Error) => void) | undefined): void; }) {
  if (!tests.length) {
    process.nextTick(run);
  }
  tests.push(fn);
}

function run() {
  const fn = tests.shift();
  if (fn) fn(run);
}

function done(server: Server, socket: Socket, cb: ((error?: Error) => void) | undefined) {
  socket.destroy();
  server.close(cb);
}

function serverTest(withPipeline: boolean, cb: ((error?: Error) => void) | undefined) {
  let gotAll = false;
  let timedout = false;
  const server: Server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    if (withPipeline)
      res.end();
    if (req.url === '/3') {
      gotAll = true;
      if (timedout)
        done(server, req.socket, cb);
    }
  }, 3));
  server.setTimeout(500, common.mustCallAtLeast((socket: Socket) => {
    // End this test and call `run()` for the next test (if any).
    timedout = true;
    if (gotAll)
      done(server, socket, cb);
  }));
  server.keepAliveTimeout = 50;
  server.listen(0, common.mustCall(() => {
    const options = {
      port: (server.address() as AddressInfo).port,
      allowHalfOpen: true
    };
    const c: Socket = net.connect(options, () => {
      c.write('GET /1 HTTP/1.1\r\nHost: localhost\r\n\r\n');
      c.write('GET /2 HTTP/1.1\r\nHost: localhost\r\n\r\n');
      c.write('GET /3 HTTP/1.1\r\nHost: localhost\r\n\r\n');
    });
  }));
}

test(function serverEndKeepAliveTimeoutWithPipeline(cb: ((error?: Error) => void) | undefined) {
  serverTest(true, cb);
});

test(function serverNoEndKeepAliveTimeoutWithPipeline(cb: ((error?: Error) => void) | undefined) {
  serverTest(false, cb);
});
