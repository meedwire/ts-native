// Port of test/parallel/test-http-uncaught-from-request-callback.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import asyncHooks from "native:async_hooks";
import http from "native:http";

// Regression test for https://github.com/nodejs/node/issues/31796

asyncHooks.createHook({
  after: () => {}
}).enable();


process.once('uncaughtException', common.mustCall(() => {
  server.close();
}));

const server = http.createServer(common.mustCall((request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/plain' });
  response.end();
}));

server.listen(0, common.mustCall(() => {
  http.get({
    host: 'localhost',
    port: (server.address() as AddressInfo).port
  }, common.mustCall(() => {
    throw new Error('whoah');
  }));
}));
