// Port of test/parallel/test-http-pipeline-socket-parser-typeerror.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "../common/index.ts";

// This test ensures that Node.js doesn't crash because of a TypeError by
// checking in `connectionListener` that the socket still has the parser.
// https://github.com/nodejs/node/issues/3508

import http from "native:http";
import net from "native:net";

let once = false;
let first: ServerResponse | null = null;
let second: ServerResponse | null = null;

const chunk = Buffer.alloc(1024, 'X');

let size = 0;

let more: () => void;
let done: () => void;

const server: import("native:http").Server = http
  .createServer((req: IncomingMessage, res: ServerResponse) => {
    if (!once) server.close();
    once = true;

    if (first === null) {
      first = res;
      return;
    }
    if (second === null) {
      second = res;
      res.write(chunk);
    } else {
      res.end(chunk);
    }
    size += res.outputSize;
    if (size <= req.socket.writableHighWaterMark) {
      more();
      return;
    }
    done();
  })
  .on('upgrade', (req, socket) => {
    second!.end(chunk, () => {
      socket.end();
    });
    first!.end('hello');
  })
  .listen(0, () => {
    const s = net.connect((server.address() as AddressInfo).port);
    more = () => {
      s.write('GET / HTTP/1.1\r\nHost: example.com\r\n\r\n');
    };
    done = () => {
      s.write(
        'GET / HTTP/1.1\r\n\r\n' +
          'GET / HTTP/1.1\r\nConnection: upgrade\r\nUpgrade: ws\r\n\r\naaa'
      );
    };
    more();
    more();
    s.resume();
  });
