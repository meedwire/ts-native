// Port of test/parallel/test-https-agent-session-eviction.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --tls-min-v1.0
// Adaptation: first/second take the real http Server type (address() can be null in the types) and second's unused session argument is optional because it is called with one argument.
import process from "native:process";
import "native:string";
import __node_crypto from "native:crypto";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { readKey } from "../common/fixtures.ts";
import { hasOpenSSL } from "../common/crypto.ts";

import https from "native:https";
const { SSL_OP_NO_TICKET } = __node_crypto.constants;

const options: Record<string, import("native:buffer").Buffer | number | string> = {
  key: readKey('agent1-key.pem'),
  cert: readKey('agent1-cert.pem'),
  secureOptions: SSL_OP_NO_TICKET,
};

if (!process.features.openssl_is_boringssl) {
  options.ciphers = 'RSA@SECLEVEL=0';
}

// Create TLS1.2 server
https.createServer(options, function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200, { 'Connection': 'close' });
  res.end('ohai');
}).listen(0, function(this: import("native:http").Server) {
  first(this);
});

// Do request and let agent cache the session
function first(server: import("native:http").Server) {
  const port = (server.address() as AddressInfo).port;
  const req = https.request({
    port: port,
    rejectUnauthorized: false
  }, function(res: IncomingMessage) {
    res.resume();

    server.close(function() {
      faultyServer(port);
    });
  });
  req.end();
}

// Create TLS1 server
function faultyServer(port: number) {
  options.secureProtocol = 'TLSv1_method';
  https.createServer(options, function(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200, { 'Connection': 'close' });
    res.end('hello faulty');
  }).listen(port, function(this: import("native:http").Server) {
    second(this);
  });
}

// Attempt to request using cached session
function second(server: import("native:http").Server, session?: undefined) {
  const req = https.request({
    port: (server.address() as AddressInfo).port,
    ciphers: (hasOpenSSL(3, 1) ? 'DEFAULT:@SECLEVEL=0' : 'DEFAULT'),
    rejectUnauthorized: false
  }, function(res: IncomingMessage) {
    res.resume();
  });

  // Although we have a TLS 1.2 session to offer to the TLS 1.0 server,
  // connection to the TLS 1.0 server should work.
  req.on('response', common.mustCall(function(res: IncomingMessage) {
    // The test is now complete for OpenSSL 1.1.0.
    server.close();
  }));

  req.end();
}
