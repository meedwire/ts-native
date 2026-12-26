// Port of test/parallel/test-http-header-validators.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: isFunc takes any object; the valid [name, value] pairs are typed as tuples.
import { console } from "native:console";
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
import { validateHeaderName, validateHeaderValue } from "native:http";

// Expected static methods
isFunc(validateHeaderName, 'validateHeaderName');
isFunc(validateHeaderValue, 'validateHeaderValue');

// Expected to be useful as static methods
console.log('validateHeaderName');
// - when used with valid header names - should not throw
[
  'user-agent',
  'USER-AGENT',
  'User-Agent',
  'x-forwarded-for',
].forEach((name) => {
  console.log('does not throw for "%s"', name);
  validateHeaderName(name);
});

// - when used with invalid header names:
[
  'איקס-פורוורד-פור',
  'x-forwarded-fםr',
].forEach((name) => {
  console.log('throws for: "%s"', name.slice(0, 50));
  assert.throws(
    () => validateHeaderName(name),
    { code: 'ERR_INVALID_HTTP_TOKEN' }
  );
});

console.log('validateHeaderValue');
// - when used with valid header values - should not throw
([
  ['x-valid', 1],
  ['x-valid', '1'],
  ['x-valid', 'string'],
] as [string, number | string][]).forEach(([name, value]) => {
  console.log('does not throw for "%s"', name);
  validateHeaderValue(name, value);
});

// - when used with invalid header values:
[
  // [header, value, expectedCode]
  ['x-undefined', undefined, 'ERR_HTTP_INVALID_HEADER_VALUE'],
  ['x-bad-char', 'לא תקין', 'ERR_INVALID_CHAR'],
].forEach(([name, value, code]) => {
  console.log('throws %s for: "%s: %s"', code, name, value);
  assert.throws(
    () => validateHeaderValue(name!, value),
    { code }
  );
});

// Misc.
function isFunc(v: object, ttl: string) {
  assert.ok(v.constructor === Function, `${ttl} is expected to be a function`);
}
