// Port of test/parallel/test-tls-destroy-whilst-write.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { console } from "native:console";
import { setImmediate } from "native:timers";
import "native:string";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import tls from "native:tls";
import stream from "native:stream";

const delay = new stream.Duplex({
  read: function read() {
  },
  write: function write(data, enc, cb) {
    console.log('pending');
    setImmediate(function() {
      console.log('done');
      cb();
    });
  }
});

const secure = tls.connect({
  socket: delay
});
setImmediate(function() {
  secure.destroy();
});
