// Port of test/parallel/test-http-request-agent.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { console } from "native:console";
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";

// This test ensures that a http request callback is called when the agent
// option is set.
// See https://github.com/nodejs/node-v0.x-archive/issues/1531

import https from "native:https";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const server = https.createServer(options, function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200);
  res.end('hello world\n');
});

server.listen(0, common.mustCall(function(this: import("native:http").Server) {
  console.error('listening');
  https.get({
    agent: false,
    path: '/',
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false
  }, common.mustCall(function(res: IncomingMessage) {
    console.error(res.statusCode, res.headers);
    res.resume();
    server.close();
  })).on('error', function(e: unknown) {
    console.error(e);
    process.exit(1);
  });
}));
