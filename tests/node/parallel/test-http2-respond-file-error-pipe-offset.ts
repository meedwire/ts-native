// Port of test/parallel/test-http2-respond-file-error-pipe-offset.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: spawnSync's error is a system error (it has code).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
if (common.isWindows)
  common.skip('no mkfifo on Windows');
import child_process from "native:child_process";
import fs from "native:fs";
import http2 from "native:http2";
import assert from "native:assert";

import * as tmpdir from "../common/tmpdir.ts";
tmpdir.refresh();

const pipeName = tmpdir.resolve('pipe');

const mkfifo = child_process.spawnSync('mkfifo', [ pipeName ]);
if (mkfifo.error && (mkfifo.error as import("native:net").ErrnoException).code === 'ENOENT') {
  common.skip('missing mkfifo');
}

const server = http2.createServer();
server.on('stream', (stream) => {
  stream.respondWithFile(pipeName, {
    'content-type': 'text/plain'
  }, {
    offset: 10,
    onError(err: unknown) {
      common.expectsError({
        code: 'ERR_HTTP2_SEND_FILE_NOSEEK',
        name: 'Error',
        message: 'Offset or length can only be specified for regular files'
      })(err);

      stream.respond({ ':status': 404 });
      stream.end();
    },
    statCheck: common.mustNotCall()
  });
});
server.listen(0, () => {

  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request();

  req.on('response', common.mustCall((headers) => {
    assert.strictEqual(headers[':status'], 404);
  }));
  req.on('data', common.mustNotCall());
  req.on('end', common.mustCall(() => {
    client.close();
    server.close();
  }));
  req.end();
});

fs.writeFile(pipeName, 'Hello, world!\n', common.mustCall((err) => {
  // It's possible for the reading end of the pipe to get the expected error
  // and break everything down before we're finished, so allow `EPIPE` but
  // no other errors.
  if (err?.code !== 'EPIPE') {
    assert.ifError(err);
  }
}));
