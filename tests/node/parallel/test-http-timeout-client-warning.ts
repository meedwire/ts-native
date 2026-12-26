// Port of test/parallel/test-http-timeout-client-warning.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a process 'warning' listener receives the warning Error (its stack is set).
import process from "native:process";
import { setTimeout } from "native:timers";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

// Checks that the setTimeout duration overflow warning is emitted
// synchronously and therefore contains a meaningful stacktrace.

process.on('warning', common.mustCall((warning: Error) => {
  assert(warning.stack!.includes(process.argv[1]));
}));

const server = http.createServer((req, resp) => resp.end());
server.listen(common.mustCall(() => {
  http.request(`http://localhost:${(server.address() as AddressInfo).port}`)
    .setTimeout(2 ** 40)
    .on('response', common.mustCall(() => {
      server.close();
    }))
    .end();
}));
