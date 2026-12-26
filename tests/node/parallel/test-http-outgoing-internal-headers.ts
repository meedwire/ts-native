// Port of test/parallel/test-http-outgoing-internal-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/http.
// Flags: --expose-internals
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";

const { kOutHeaders } = require('internal/http');
import { OutgoingMessage } from "native:http";

const warn = 'OutgoingMessage.prototype._headers is deprecated';
common.expectWarning('DeprecationWarning', warn, 'DEP0066');

{
  // Tests for _headers get method
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage.getHeaders = common.mustCall();
  outgoingMessage._headers; // eslint-disable-line no-unused-expressions
}

{
  // Tests for _headers set method
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage._headers = {
    host: 'risingstack.com',
    Origin: 'localhost'
  };

  assert.deepStrictEqual(
    Object.entries(outgoingMessage[kOutHeaders]),
    Object.entries({
      host: ['host', 'risingstack.com'],
      origin: ['Origin', 'localhost']
    }));
}

{
  // Tests for _headers set method `null`
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage._headers = null;

  assert.strictEqual(
    outgoingMessage[kOutHeaders],
    null
  );
}
