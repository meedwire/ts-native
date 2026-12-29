// Node module hooks for the oracle run of the ported Node tests: a `native:*`
// module of ts-native resolves to the Node module with the same behavior, and
// `native:console` to the global console. Used only to validate a port in Node;
// ts-native itself never references Node.
const NODE_MODULES = new Set([
  "http", "https", "http2", "net", "tls", "dns", "events", "stream", "timers", "process", "buffer", "url", "util", "crypto",
  "assert", "fs", "path", "os", "child_process", "querystring", "cluster", "perf_hooks",
  "domain", "async_hooks", "dgram", "worker_threads", "tty",
  "dns/promises", "timers/promises", "stream/promises", "v8",
]);

// native:string is ts-native's explicit string capability; in Node strings are built in.
const NATIVE_STRING = [
  "export const stringLength = (value) => value.length;",
  "export const stringCharCodeAt = (value, index) => value.charCodeAt(index);",
  "export const stringSlice = (value, start, end) => value.slice(start, end);",
  "export const stringFromCharCode = (code) => String.fromCharCode(code);",
].join("\n");

// native:test is ts-native's own runner (packages/ts-native-compiler/src/features/test/runtime): describe and it run their
// callback at once and print "describe <name>" and "  v <name>" / "  x <name>", expect(value).toBe(expected)
// compares with ===, and when the program ends it prints the summary and fails the exit code on a failed case.
// A callback ts-native's runner does not take (with parameters, async, or with options) is Node's test API, which
// the ported Node tests use: node:test runs those, and every other node:test export passes through.
const NATIVE_TEST = `
import * as nodeTest from "node:test";
export * from "node:test";
let total = 0;
let failed = 0;
let caseFailed = false;
const nodeStyle = (fn, rest) => typeof fn !== "function" || fn.length > 0 || fn.constructor.name === "AsyncFunction" || rest.length > 0;
export function describe(name, fn, ...rest) {
  if (nodeStyle(fn, rest)) return nodeTest.describe(name, fn, ...rest);
  console.log("describe " + name);
  fn();
}
export function it(name, fn, ...rest) {
  if (nodeStyle(fn, rest)) return nodeTest.it(name, fn, ...rest);
  total += 1;
  caseFailed = false;
  fn();
  console.log(caseFailed ? "  x " + name : "  v " + name);
}
export function expect(actual) {
  return {
    toBe(expected) {
      if (actual === expected) return;
      if (!caseFailed) {
        caseFailed = true;
        failed += 1;
      }
      console.log("Assertion failed: Expected values to be equal");
    },
  };
}
process.once("beforeExit", () => {
  console.log("test summary total=", total, "passed=", total - failed, "failed=", failed);
  if (failed > 0) process.exitCode = 1;
});
`;

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("native:")) {
    const name = specifier.slice("native:".length);
    if (name === "console") {
      return { url: "data:text/javascript,export const console = globalThis.console;", shortCircuit: true };
    }
    // Built-ins ts-native imports explicitly are Node's globals.
    const GLOBAL_EXPORTS = { json: "JSON", map: "Map", set: "Set", date: "Date", performance: "performance" };
    if (name in GLOBAL_EXPORTS) {
      const global = GLOBAL_EXPORTS[name];
      return { url: `data:text/javascript,export const ${global} = globalThis.${global};`, shortCircuit: true };
    }
    if (name === "string") {
      return { url: `data:text/javascript,${encodeURIComponent(NATIVE_STRING)}`, shortCircuit: true };
    }
    if (name === "test") {
      return { url: `data:text/javascript,${encodeURIComponent(NATIVE_TEST)}`, shortCircuit: true };
    }
    if (NODE_MODULES.has(name)) return { url: `node:${name}`, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
