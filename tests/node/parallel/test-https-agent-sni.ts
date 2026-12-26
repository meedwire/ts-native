// Port of test/parallel/test-https-agent-sni.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted: tls.Server(...)/https.Server(...)/https.Agent(...) without `new` take `new` (Node's constructors return `new` themselves).
// Adaptation: req.socket is narrowed to TLSSocket with an instanceof guard (the server socket always is one) and the null case of servername is excluded; same behavior.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import https from "native:https";
import { TLSSocket } from "native:tls";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const TOTAL = 4;
let waiting = TOTAL;

const server: import("native:https").Server = new https.Server(options, function(req: IncomingMessage, res: ServerResponse) {
  if (--waiting === 0) server.close();

  if (!(req.socket instanceof TLSSocket)) throw new Error('not a TLS socket');
  const servername = req.socket.servername;

  if (servername !== false && servername !== null) {
    res.setHeader('x-sni', servername);
  }

  res.end('hello world');
});

server.listen(0, function(this: import("native:http").Server) {
  function expectResponse(id: number | boolean) {
    return common.mustCall(function(res: IncomingMessage) {
      res.resume();
      assert.strictEqual(res.headers['x-sni'],
                         id === false ? undefined : `sni.${id}`);
    });
  }

  const agent = new https.Agent({
    maxSockets: 1
  });
  for (let j = 0; j < TOTAL; j++) {
    https.get({
      agent: agent,

      path: '/',
      port: (this.address() as AddressInfo).port,
      host: '127.0.0.1',
      servername: `sni.${j}`,
      rejectUnauthorized: false
    }, expectResponse(j));
  }
  https.get({
    agent: agent,

    path: '/',
    port: (this.address() as AddressInfo).port,
    host: '127.0.0.1',
    servername: '',
    rejectUnauthorized: false
  }, expectResponse(false));
});
