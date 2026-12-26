// Port of test/parallel/test-http-chunk-problem.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// http://groups.google.com/group/nodejs/browse_thread/thread/f66cd3c960406919
import { console } from "native:console";
import process from "native:process";
import "native:string";
import __node_http from "native:http";
import __node_crypto, { type BinaryLike } from "native:crypto";
import type { IncomingMessage, Server, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import fs from "native:fs";
import assert from "native:assert";
import http from "native:http";
import cp from "native:child_process";
import * as tmpdir from "../common/tmpdir.ts";
// The CommonJS module body: it returns early at the top level.
function moduleBody() {
if (!common.hasCrypto) {
  common.skip('missing crypto');
}

if (process.argv[2] === 'request') {
  const http = __node_http;
  const options = {
    port: +process.argv[3],
    path: '/'
  };

  http.get(options, (res: IncomingMessage) => {
    res.pipe(process.stdout);
  });

  return;
}

if (process.argv[2] === 'shasum') {
  const crypto = __node_crypto;
  const shasum = crypto.createHash('sha1');
  process.stdin.on('data', (d: BinaryLike) => {
    shasum.update(d);
  });

  process.stdin.on('close', () => {
    process.stdout.write(shasum.digest('hex'));
  });

  return;
}

const filename = tmpdir.resolve('big');
let server: Server;

function executeRequest(cb: { (): Server; (): void; }) {
  // The execPath might contain chars that should be escaped in a shell context.
  // On non-Windows, we can pass the path via the env; `"` is not a valid char on
  // Windows, so we can simply pass the path.
  const node = `"${common.isWindows ? process.execPath : '$NODE'}"`;
  const file = `"${common.isWindows ? process.argv[1] : '$FILE'}"`;
  const env = common.isWindows ? process.env : { ...process.env, NODE: process.execPath, FILE: process.argv[1] };
  cp.exec([node,
           file,
           'request',
           (server.address() as AddressInfo).port,
           '|',
           node,
           file,
           'shasum' ].join(' '),
          { env },
          (err, stdout, stderr) => {
            if (stderr.trim() !== '') {
              console.log(stderr);
            }
            assert.ifError(err);
            assert.strictEqual(stdout.slice(0, 40),
                               '8c206a1a87599f532ce68675536f0b1546900d7a');
            cb();
          }
  );
}


tmpdir.refresh();


// Create a zero-filled file.
const fd = fs.openSync(filename, 'w');
fs.ftruncateSync(fd, 10 * 1024 * 1024);
fs.closeSync(fd);

server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200);

  // Create the subprocess
  const cat = cp.spawn('cat', [filename]);

  // Stream the data through to the response as binary chunks
  cat.stdout!.on('data', (data: string | Uint8Array<ArrayBufferLike>) => {
    res.write(data);
  });

  cat.stdout!.on('end', () => res.end());

  // End the response on exit (and log errors)
  cat.on('exit', (code: number) => {
    if (code !== 0) {
      console.error(`subprocess exited with code ${code}`);
      process.exit(1);
    }
  });

});

server.listen(0, () => {
  executeRequest(() => server.close());
});
}
moduleBody();
