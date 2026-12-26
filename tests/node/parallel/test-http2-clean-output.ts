// Port of test/parallel/test-http2-clean-output.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import { hasCrypto, mustCall, skip } from "../common/index.ts";
if (!hasCrypto)
  skip('missing crypto');

import { strictEqual } from "native:assert";
import { createServer, connect } from "native:http2";
import { spawnSync } from "native:child_process";

// Validate that there is no unexpected output when
// using http2
if (process.argv[2] !== 'child') {
  const {
    stdout, stderr, status
  } = spawnSync(process.execPath, [process.argv[1], 'child'], { encoding: 'utf8' });
  strictEqual(stderr, '');
  strictEqual(stdout, '');
  strictEqual(status, 0);
} else {
  const server = createServer();
  server.listen(0, mustCall(() => {
    const client = connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    client.on('connect', mustCall(() => {
      client.close();
      server.close();
    }));
  }));
}
