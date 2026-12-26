// Port of test/parallel/test-net-better-error-messages-listen-path.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";
const fp = '/blah/fadfa';
const server = net.createServer(common.mustNotCall());
server.listen(fp, common.mustNotCall());
server.on('error', common.mustCall(function(e) {
  assert.strictEqual(e.address, fp);
}));
