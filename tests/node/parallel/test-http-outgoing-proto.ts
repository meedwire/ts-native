// Port of test/parallel/test-http-outgoing-proto.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
import { Buffer } from "native:buffer";
import "native:string";
import "../common/index.ts";
import assert from "native:assert";

import http from "native:http";
const OutgoingMessage = http.OutgoingMessage;
const ClientRequest = http.ClientRequest;
const ServerResponse = http.ServerResponse;

assert.strictEqual(
  typeof ClientRequest.prototype._implicitHeader, 'function');
assert.strictEqual(
  typeof ServerResponse.prototype._implicitHeader, 'function');

// validateHeader
assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  // @ts-expect-error: an invalid or missing argument on purpose (the test checks the error)
  outgoingMessage.setHeader();
}, {
  code: 'ERR_INVALID_HTTP_TOKEN',
  name: 'TypeError',
  message: 'Header name must be a valid HTTP token ["undefined"]'
});

assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  // @ts-expect-error: an invalid or missing argument on purpose (the test checks the error)
  outgoingMessage.setHeader('test');
}, {
  code: 'ERR_HTTP_INVALID_HEADER_VALUE',
  name: 'TypeError',
  message: 'Invalid value "undefined" for header "test"'
});

assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  // @ts-expect-error: an invalid or missing argument on purpose (the test checks the error)
  outgoingMessage.setHeader(404);
}, {
  code: 'ERR_INVALID_HTTP_TOKEN',
  name: 'TypeError',
  message: 'Header name must be a valid HTTP token ["404"]'
});

assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage.setHeader.call({ _header: 'test' }, 'test', 'value');
}, {
  code: 'ERR_HTTP_HEADERS_SENT',
  name: 'Error',
  message: 'Cannot set headers after they are sent to the client'
});

assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage.setHeader('200', 'あ');
}, {
  code: 'ERR_INVALID_CHAR',
  name: 'TypeError',
  message: 'Invalid character in header content ["200"]'
});

// write
{
  const outgoingMessage = new OutgoingMessage();

  assert.throws(
    () => {
      outgoingMessage.write('');
    },
    {
      code: 'ERR_METHOD_NOT_IMPLEMENTED',
      name: 'Error',
      message: 'The _implicitHeader() method is not implemented'
    }
  );
}

assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  // @ts-expect-error: an invalid or missing argument on purpose (the test checks the error)
  outgoingMessage.write.call({ _header: 'test', _hasBody: 'test' });
}, {
  code: 'ERR_INVALID_ARG_TYPE',
  name: 'TypeError',
  message: 'The "chunk" argument must be of type string or an instance of ' +
           'Buffer or Uint8Array. Received undefined'
});

assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  // @ts-expect-error: an invalid or missing argument on purpose (the test checks the error)
  outgoingMessage.write.call({ _header: 'test', _hasBody: 'test' }, 1);
}, {
  code: 'ERR_INVALID_ARG_TYPE',
  name: 'TypeError',
  message: 'The "chunk" argument must be of type string or an instance of ' +
           'Buffer or Uint8Array. Received type number (1)'
});

assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  // @ts-expect-error: an invalid or missing argument on purpose (the test checks the error)
  outgoingMessage.write.call({ _header: 'test', _hasBody: 'test' }, null);
}, {
  code: 'ERR_STREAM_NULL_VALUES',
  name: 'TypeError'
});

// addTrailers()
// The `Error` comes from the JavaScript engine so confirm that it is a
// `TypeError` but do not check the message. It will be different in different
// JavaScript engines.
assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  // @ts-expect-error: an invalid or missing argument on purpose (the test checks the error)
  outgoingMessage.addTrailers();
}, TypeError);

assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage.addTrailers({ 'あ': 'value' });
}, {
  code: 'ERR_INVALID_HTTP_TOKEN',
  name: 'TypeError',
  message: 'Trailer name must be a valid HTTP token ["あ"]'
});

assert.throws(() => {
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage.addTrailers({ 404: 'あ' });
}, {
  code: 'ERR_INVALID_CHAR',
  name: 'TypeError',
  message: 'Invalid character in trailer content ["404"]'
});

{
  const outgoingMessage = new OutgoingMessage();
  assert.strictEqual(outgoingMessage.destroyed, false);
  outgoingMessage.destroy();
  assert.strictEqual(outgoingMessage.destroyed, true);
}
