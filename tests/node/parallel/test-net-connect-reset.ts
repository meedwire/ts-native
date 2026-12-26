// Port of test/parallel/test-net-connect-reset.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
import net from "native:net";

const socket = new net.Socket();
socket.resetAndDestroy();
// Emit error if socket is not connecting/connected
socket.on('error', common.mustCall(
  common.expectsError({
    code: 'ERR_SOCKET_CLOSED',
    name: 'Error'
  }))
);
