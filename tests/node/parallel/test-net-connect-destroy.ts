// Port of test/parallel/test-net-connect-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
import net from "native:net";

const socket = new net.Socket();
socket.on('close', common.mustCall());
socket.destroy();
