// Port of test/parallel/test-https-resume-after-renew.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";
import https from "native:https";
import crypto from "native:crypto";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
  ca: fixtures.readKey('ca1-cert.pem')
};

const server = https.createServer(options, function(req: IncomingMessage, res: ServerResponse) {
  res.end('hello');
});

const aes = Buffer.alloc(16, 'S');
const hmac = Buffer.alloc(16, 'H');

server._sharedCreds.context.enableTicketKeyCallback();
server._sharedCreds.context.onticketkeycallback = function(name, iv, enc) {
  if (enc) {
    const newName = Buffer.alloc(16, 'A');
    const newIV = crypto.randomBytes(16);
    return [ 1, hmac, aes, newName, newIV ];
  }
  // Renew
  return [ 2, hmac, aes ];
};

server.listen(0, function(this: import("native:http").Server) {
  const addr = this.address();

  function doReq(callback: (() => void)) {
    https.request({
      method: 'GET',
      port: addr!.port,
      servername: 'agent1',
      ca: options.ca
    }, function(res: IncomingMessage) {
      res.resume();
      res.once('end', callback);
    }).end();
  }

  doReq(function() {
    doReq(function() {
      server.close();
    });
  });
});
