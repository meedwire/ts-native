// Port of test/parallel/test-http-outgoing-internal-headernames-setter.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";

import { OutgoingMessage } from "native:http";

const warn = 'OutgoingMessage.prototype._headerNames is deprecated';
common.expectWarning('DeprecationWarning', warn, 'DEP0066');

{
  // Tests for _headerNames set method
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage._headerNames = {
    'x-flow-id': '61bba6c5-28a3-4eab-9241-2ecaa6b6a1fd'
  };
}
