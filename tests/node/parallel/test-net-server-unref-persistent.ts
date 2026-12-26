// Port of test/parallel/test-net-server-unref-persistent.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import * as common from "../common/index.ts";
import net from "native:net";
const server = net.createServer();

// Unref before listening
server.unref();
server.listen();

// If the timeout fires, that means the server held the event loop open
// and the unref() was not persistent. Close the server and fail the test.
setTimeout(common.mustNotCall(), 1000).unref();
