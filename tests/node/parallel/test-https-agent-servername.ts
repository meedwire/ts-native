// Port of test/parallel/test-https-agent-servername.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted: tls.Server(...)/https.Server(...)/https.Agent(...) without `new` take `new` (Node's constructors return `new` themselves).
import { console } from "native:console";
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";

if (!common.hasCrypto)
  common.skip('missing crypto');

import https from "native:https";
import * as fixtures from "../common/fixtures.ts";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
  ca: fixtures.readKey('ca1-cert.pem')
};


const server = new https.Server(options, (req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.end('hello world\n');
});


server.listen(0, function() {
  https.get({
    path: '/',
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: true,
    servername: 'agent1',
    ca: options.ca
  }, (res: IncomingMessage) => {
    res.resume();
    assert.strictEqual(res.statusCode, 200);
    server.close();
  }).on('error', (e) => {
    console.log(e.message);
    process.exit(1);
  });
});
