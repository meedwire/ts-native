// Port of test/parallel/test-https-unix-socket-self-signed.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import * as tmpdir from "../common/tmpdir.ts";
tmpdir.refresh();

import * as fixtures from "../common/fixtures.ts";
import https from "native:https";
const options = {
  cert: fixtures.readKey('rsa_cert.crt'),
  key: fixtures.readKey('rsa_private.pem')
};

const server = https.createServer(options, common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end('bye\n');
  server.close();
}));

server.listen(common.PIPE, common.mustCall(() => {
  https.get({
    socketPath: common.PIPE,
    rejectUnauthorized: false
  });
}));
