// Port of test/parallel/test-http-agent-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const agent = new http.Agent();
const _err = new Error('kaboom');
agent.createSocket = function(req, options, cb: (arg0: Error) => void) {
  cb(_err);
};

const req: import("native:http").ClientRequest = http
  .request({
    agent
  })
  .on('error', common.mustCall((err) => {
    assert.strictEqual(err, _err);
  }))
  .on('close', common.mustCall(() => {
    assert.strictEqual(req.destroyed, true);
  }));
