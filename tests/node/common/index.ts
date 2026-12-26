// Typed port of the parts of Node's `test/common` the ported tests use. The
// call-count checks run when the process exits, as in Node.
import process from "native:process";
import assert from "native:assert";
import { console } from "native:console";
import { Map } from "native:map";
import net from "native:net";
import "native:string";

interface PendingCall {
  expected: number;
  actual: number;
  atLeast: boolean;
}

const pending: PendingCall[] = [];
let exitCheckInstalled = false;

function installExitCheck(): void {
  if (exitCheckInstalled) return;
  exitCheckInstalled = true;
  process.on("exit", (): void => {
    for (const call of pending) {
      const satisfied = call.atLeast ? call.actual >= call.expected : call.actual === call.expected;
      if (satisfied) continue;
      const times = call.atLeast ? "at least " + call.expected : "exactly " + call.expected;
      console.error("Mismatched function calls. Expected " + times + ", actual " + call.actual + ".");
      process.exitCode = 1;
    }
  });
}

function noop(): undefined {
  return undefined;
}

// The wrappers keep the `this` type of the callback (a listener's `this` is
// its emitter, a listen callback's is the server), as in Node they pass it on.
function track<T, A extends unknown[], R>(fn: (this: T, ...args: A) => R, expected: number, atLeast: boolean): (this: T, ...args: A) => R {
  const call: PendingCall = { expected, actual: 0, atLeast };
  pending.push(call);
  installExitCheck();
  return function (this: T, ...args: A): R {
    call.actual++;
    return fn.apply(this, args);
  };
}

// Overloads: with a callback the wrapper returns what it returns (so it can
// stand in for a method, `agent.keepSocketAlive = mustCall(...)`); without one
// it is a no-op that returns undefined. A number in place of the callback is
// the count of a no-op (`mustCall(2)`), as in Node's _mustCallInner.
export function mustCall(fn?: undefined | number, exact?: number): (...args: unknown[]) => undefined;
export function mustCall<T, A extends unknown[], R>(fn: (this: T, ...args: A) => R, exact?: number): (this: T, ...args: A) => R;
export function mustCall<T, A extends unknown[], R>(fn?: (this: T, ...args: A) => R, exact?: number): (this: T, ...args: A) => R | undefined;
export function mustCall<T, A extends unknown[], R>(fn?: ((this: T, ...args: A) => R) | number, exact: number = 1): (this: T, ...args: A) => R | undefined {
  if (typeof fn === "number") return track<T, A, R | undefined>(noop, fn, false);
  return track<T, A, R | undefined>(fn ?? noop, exact, false);
}

export function mustCallAtLeast(fn?: undefined | number, minimum?: number): (...args: unknown[]) => undefined;
export function mustCallAtLeast<T, A extends unknown[], R>(fn: (this: T, ...args: A) => R, minimum?: number): (this: T, ...args: A) => R;
export function mustCallAtLeast<T, A extends unknown[], R>(fn?: (this: T, ...args: A) => R, minimum?: number): (this: T, ...args: A) => R | undefined;
export function mustCallAtLeast<T, A extends unknown[], R>(fn?: ((this: T, ...args: A) => R) | number, minimum: number = 1): (this: T, ...args: A) => R | undefined {
  if (typeof fn === "number") return track<T, A, R | undefined>(noop, fn, true);
  return track<T, A, R | undefined>(fn ?? noop, minimum, true);
}

export function mustNotCall(message?: string | ((...args: never[]) => unknown)): (...args: unknown[]) => never {
  // Node formats the argument into the failure text (`${msg}`); a function documents the call.
  const text = typeof message === "string" ? message : "function should not have been called";
  return (...args: unknown[]): never => {
    assert.fail(text + (args.length > 0 ? " (called with arguments)" : ""));
  };
}

export function mustSucceed<T, A extends unknown[], R>(fn?: (this: T, ...args: A) => R, exact: number = 1): (this: T, error?: unknown, ...args: A) => R | undefined {
  return mustCall(function (this: T, error?: unknown, ...args: A): R | undefined {
    assert.ifError(error);
    return fn === undefined ? undefined : fn.apply(this, args);
  }, exact);
}

/** A mustCall that expects one error matching `validator` (an object of expected properties). */
export function expectsError(validator: object, exact: number = 1): (error: unknown) => boolean | undefined {
  return mustCall((error: unknown): boolean => {
    assert.throws((): void => {
      throw error;
    }, validator);
    return true;
  }, exact);
}

/** util.inspect of a primitive, as invalidArgTypeHelper prints it. */
function inspectPrimitive(input: unknown): string {
  if (typeof input === "string") {
    if (input.indexOf("'") < 0) return "'" + input + "'";
    if (input.indexOf("\"") < 0) return "\"" + input + "\"";
    return "`" + input + "`";
  }
  if (typeof input === "number") return 1 / input === -Infinity ? "-0" : String(input);
  if (typeof input === "bigint") return String(input) + "n";
  return String(input);
}

/** Node's common.invalidArgTypeHelper: the " Received ..." tail of ERR_INVALID_ARG_TYPE. */
export function invalidArgTypeHelper(input: unknown): string {
  if (input === null || input === undefined) return " Received " + String(input);
  if (typeof input === "function") return " Received function " + ((input as { name?: string }).name ?? "");
  if (typeof input === "object") {
    if (Array.isArray(input)) return " Received an instance of Array";
    const owner = (input as { constructor?: { name?: string } }).constructor;
    const name = owner === undefined ? undefined : owner.name;
    return " Received an instance of " + (name === undefined || name === "" ? "Object" : name);
  }
  let inspected = inspectPrimitive(input);
  // Node's helper slices with (inspected, 0, 25), which is empty: a long value shows as "...".
  if (inspected.length > 28) inspected = "...";
  return " Received type " + typeof input + " (" + inspected + ")";
}

export function platformTimeout(ms: number): number {
  return ms;
}

export function printSkipMessage(message: string): void {
  console.log("1..0 # Skipped: " + message);
}

export function skip(message: string): void {
  printSkipMessage(message);
  process.exit(0);
}

/** A process warning: an Error with its name and, for deprecations, its code. */
interface ProcessWarning {
  name: string;
  message: string;
  code?: string;
}

/** The expected warnings of `expectWarning`: [message, code] pairs, used up in order. */
type WarningExpectation = [string | RegExp, string | undefined];

const warningCatchers: Map<string, (warning: ProcessWarning) => void> = new Map<string, (warning: ProcessWarning) => void>();
let warningListenerInstalled = false;

function expectWarningNamed(name: string, expected: string | WarningExpectation | WarningExpectation[], code?: string): (warning: ProcessWarning) => void {
  let pairs: WarningExpectation[];
  if (typeof expected === "string") pairs = [[expected, code]];
  else if (expected.length !== 0 && !Array.isArray(expected[0])) pairs = [[expected[0] as string | RegExp, expected[1] as string | undefined]];
  else pairs = expected as WarningExpectation[];
  // Deprecation codes are mandatory, everything else is not.
  if (name === "DeprecationWarning") {
    for (const pair of pairs) assert(pair[1], "Missing deprecation code: " + String(pairs));
  }
  return mustCall((warning: ProcessWarning): void => {
    const expectedProperties = pairs.shift();
    if (!expectedProperties) {
      assert.fail("Unexpected extra warning received: " + warning.name + ": " + warning.message);
    }
    const [message, expectedCode] = expectedProperties;
    assert.strictEqual(warning.name, name);
    if (typeof message === "string") {
      assert.strictEqual(warning.message, message);
    } else {
      assert.match(warning.message, message);
    }
    assert.strictEqual(warning.code, expectedCode);
  }, pairs.length);
}

/**
 * Node's common.expectWarning (the `name, expected[, code]` form): each warning
 * of `name` must arrive with the expected message (and code), in order; a
 * warning of a name not expected throws.
 */
export function expectWarning(name: string, expected: string | WarningExpectation | WarningExpectation[], code?: string): void {
  if (!warningListenerInstalled) {
    warningListenerInstalled = true;
    process.on("warning", (warning: ProcessWarning): void => {
      const catcher = warningCatchers.get(warning.name);
      if (catcher === undefined) {
        throw new TypeError("\"" + warning.name + "\" was triggered without being expected.\n" + warning.name + ": " + warning.message);
      }
      catcher(warning);
    });
  }
  warningCatchers.set(name, expectWarningNamed(name, expected, code));
}

// When using high concurrency or in the CI we need much more time for each connection attempt
// (Node's common does this when it loads; test-net-autoselectfamily-attempt-timeout-* check it).
net.setDefaultAutoSelectFamilyAttemptTimeout(platformTimeout(net.getDefaultAutoSelectFamilyAttemptTimeout() * 10));
export const defaultAutoSelectFamilyAttemptTimeout = net.getDefaultAutoSelectFamilyAttemptTimeout();

export const isWindows = process.platform === "win32";
export const isMacOS = process.platform === "darwin";
export const isLinux = process.platform === "linux";
export const isSunOS = process.platform === "sunos";
export const isFreeBSD = process.platform === "freebsd";
export const isOpenBSD = process.platform === "openbsd";
// Node asks os.type() ('AIX' / 'OS400'); without native:os in every test the platform
// name says the same except on IBMi builds that report 'aix'.
export const isAIX = process.platform === "aix";
export const isIBMi = process.platform === "os400";
// Node runs `sysctl -n security.jail.jailed` on FreeBSD only; the ports never run there.
export const inFreeBSDJail = false;
export const hasCrypto = true;
export const hasIPv6 = true;
export const localhostIPv4 = "127.0.0.1";
export const PORT = 12346;

/**
 * Root of the ported tests (Node's `test/`): `tests/node` under the directory
 * the tests run from (the repository root), or NODE_TEST_DIR.
 */
export const testRoot = process.env.NODE_TEST_DIR ?? process.cwd() + "/tests/node";
/** Node's tmpdir for this test job (`common/tmpdir.ts` creates it). */
export const tmpdirPath = testRoot + "/.tmp." + (process.env.TEST_SERIAL_ID || process.env.TEST_THREAD_ID || "0");

/**
 * Unix socket path for the tests, relative to the working directory as in
 * Node (a socket path is limited to ~100 bytes): `<tmpdir>/node-test.<pid>.sock`.
 */
export const PIPE = (tmpdirPath.startsWith(process.cwd() + "/") ? tmpdirPath.slice(process.cwd().length + 1) : tmpdirPath) +
  "/node-test." + process.pid + ".sock";

/**
 * `record[key]` with a computed key, for TS Native Strong (which only takes
 * literal keys): the same lookup in JavaScript — the own enumerable property
 * of that name, undefined when there is none.
 */
export function getKey<T>(record: Readonly<Record<string, T>>, key: string | number): T | undefined {
  const name = String(key);
  for (const [entryKey, value] of Object.entries(record)) {
    if (entryKey === name) return value;
  }
  return undefined;
}

/** `record[key] = value` with a computed key: the same store in JavaScript. */
export function setKey<T>(record: Record<string, T>, key: string | number, value: T): void {
  Object.assign(record, Object.fromEntries([[String(key), value]]));
}

/**
 * `err.code` of a caught value. `catch (err)` gives `unknown`, and TS Native
 * Strong has no cast from it: the same read in JavaScript, undefined when the
 * value has no `code`.
 */
export function errorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
}

/** `err.name` of a caught value (`catch (err)` gives `unknown`): the same read, undefined without one. */
export function errorName(error: unknown): unknown {
  return typeof error === "object" && error !== null && "name" in error ? error.name : undefined;
}
