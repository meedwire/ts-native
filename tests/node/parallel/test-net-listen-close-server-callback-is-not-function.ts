// Port of test/parallel/test-net-listen-close-server-callback-is-not-function.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: invalid arguments are passed on purpose (@ts-expect-error: the test checks the error they cause).
import "native:string";
import * as common from "../common/index.ts";
import net from "native:net";

const server = net.createServer(common.mustNotCall());

server.on('close', common.mustCall());

server.listen(0, common.mustNotCall());

// @ts-expect-error: a non-function callback on purpose (the test name).
server.close('bad argument');
