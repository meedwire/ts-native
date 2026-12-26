// Port of test/parallel/test-net-connect-after-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Regression test for https://github.com/nodejs/node-v0.x-archive/issues/819.
import "native:string";
import "../common/index.ts";
import net from "native:net";

// Connect to something that we need to DNS resolve
const c = net.createConnection(80, 'google.com');
c.destroy();
