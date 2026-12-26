// Port of test/parallel/test-net-write-fully-async-buffer.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong (types only): gc, which --expose-gc (the test's // Flags:) makes global, is declared on globalThis.
// Flags: --expose-gc
// Note: This is a variant of test-net-write-fully-async-hex-string.js.
// This always worked, but it seemed appropriate to add a test that checks the
// behavior for Buffers, too.
import { Buffer } from "native:buffer";
import "native:string";

declare global {
  var gc: (options?: { type?: string }) => void;
}
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";

const data = Buffer.alloc(1000000);

const server: import("native:net").Server = net.createServer(common.mustCall(function(conn: Socket) {
  conn.resume();
  server.close();
})).listen(0, common.mustCall(function(this: import("native:net").Server) {
  const conn: Socket = net.createConnection((this.address() as AddressInfo).port, common.mustCall(() => {
    let count = 0;

    function writeLoop() {
      if (count++ === 20) {
        conn.end();
        return;
      }

      while (conn.write(Buffer.from(data)));
      globalThis.gc({ type: 'minor' });
      // The buffer allocated above should still be alive.
    }

    conn.on('drain', writeLoop);

    writeLoop();
  }));
}));
