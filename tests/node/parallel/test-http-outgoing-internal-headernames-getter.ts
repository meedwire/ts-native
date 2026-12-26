// Port of test/parallel/test-http-outgoing-internal-headernames-getter.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";

import { OutgoingMessage } from "native:http";
import assert from "native:assert";

const warn = 'OutgoingMessage.prototype._headerNames is deprecated';
common.expectWarning('DeprecationWarning', warn, 'DEP0066');

{
  // Tests for _headerNames get method
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage._headerNames; // eslint-disable-line no-unused-expressions
}

{
  // Tests _headerNames getter result after setting a header.
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage.setHeader('key', 'value');
  const expect: Record<string, null | string> = { __proto__: null };
  expect.key = 'key';
  assert.deepStrictEqual(outgoingMessage._headerNames, expect);
}
