// Port of test/parallel/test-http2-tls-disconnect.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import { setTimeout } from "native:timers";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import child_process from "native:child_process";
import http2 from "native:http2";
import fs from "native:fs";

const key = fixtures.readKey('agent8-key.pem', 'binary');
const cert = fixtures.readKey('agent8-cert.pem', 'binary');

const server = http2.createSecureServer({ key, cert }, (request, response) => {
  fs.createReadStream(process.execPath).pipe(response);
});

// This should be doable with a reproduction purely written in Node;
// that just requires somebody to take the time and actually do it.
server.listen(0, () => {
  const proc = child_process.spawn('h2load', [
    '-n', '1000',
    `https://localhost:${(server.address() as AddressInfo).port}/`,
  ]);
  proc.on('error', (err: { code: string; }) => {
    if (err.code === 'ENOENT')
      common.skip('no h2load');
  });
  proc.on('exit', () => server.close());
  setTimeout(() => proc.kill(2), 100);
});
