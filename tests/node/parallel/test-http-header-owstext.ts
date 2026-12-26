// Port of test/parallel/test-http-header-owstext.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed keys of string-indexed objects go through common.getKey/setKey.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

// This test ensures that the http-parser strips leading and trailing OWS from
// header values. It sends the header values in chunks to force the parser to
// build the string up through multiple calls to on_header_value().

import assert from "native:assert";
import http from "native:http";
import net from "native:net";

function check(hdr: string, snd: string[], rcv: string) {
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    assert.strictEqual(common.getKey(req.headers, hdr)!, rcv);
    req.pipe(res);
  }));

  server.listen(0, common.mustCall(function(this: import("native:http").Server) {
    const client = net.connect((this.address() as AddressInfo).port, start);
    function start() {
      client.write('GET / HTTP/1.1\r\n' + hdr + ':', drain);
    }

    function drain() {
      if (snd.length === 0) {
        return client.write('\r\nConnection: close\r\n\r\n');
      }
      client.write(snd.shift()!, drain);
    }

    const bufs: Buffer[] = [];
    client.on('data', function(chunk: Buffer) {
      bufs.push(chunk);
    });
    client.on('end', common.mustCall(function() {
      const head = Buffer.concat(bufs)
        .toString('latin1')
        .split('\r\n')[0];
      assert.strictEqual(head, 'HTTP/1.1 200 OK');
      server.close();
    }));
  }));
}

check('host', [' \t foo.com\t'], 'foo.com');
check('host', [' \t foo\tcom\t'], 'foo\tcom');
check('host', [' \t', ' ', ' foo.com\t', '\t '], 'foo.com');
check('host', [' \t', ' \t'.repeat(100), '\t '], '');
check('host', [' \t', ' - - - -   ', '\t '], '- - - -');
