// Port of test/parallel/test-https-agent-disable-session-reuse.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: clientSessions is typed (Buffer | undefined)[] and res.socket is narrowed to TLSSocket with an instanceof guard; the sessions are read with ! as in the original, which assumes they exist.
import process from "native:process";
import "native:string";
import type { Buffer } from "native:buffer";
import { TLSSocket } from "native:tls";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";

import assert from "native:assert";
import https from "native:https";

const TOTAL_REQS = 2;

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const clientSessions: (Buffer | undefined)[] = [];
let serverRequests = 0;

const agent = new https.Agent({
  maxCachedSessions: 0
});

const server: import("native:https").Server = https.createServer(options, function(req: IncomingMessage, res: ServerResponse) {
  serverRequests++;
  res.end('ok');
}).listen(0, function() {
  let waiting = TOTAL_REQS;
  function request() {
    const options = {
      agent: agent,
      port: (server.address() as AddressInfo).port,
      rejectUnauthorized: false
    };

    https.request(options, function(res: IncomingMessage) {
      assert.ok(res.socket instanceof TLSSocket);
      clientSessions.push(res.socket.getSession());

      res.resume();
      res.on('end', function() {
        if (--waiting !== 0)
          return request();
        server.close();
      });
    }).end();
  }
  request();
});

process.on('exit', function() {
  assert.strictEqual(serverRequests, TOTAL_REQS);
  assert.strictEqual(clientSessions.length, TOTAL_REQS);
  assert.notStrictEqual(clientSessions[0]!.toString('hex'),
                        clientSessions[1]!.toString('hex'));
});
