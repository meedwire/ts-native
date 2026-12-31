import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { namesCalledByHost } from "../features/registry.ts";

const ROOT = join(import.meta.dir, "../../../..");
const filesOf = (pattern: string): string[] =>
  [...new Bun.Glob(pattern).scanSync(ROOT)].filter((path) => !/node_modules|\.cache|\/(build|out|artifacts)\//.test(path));
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
/** `dlsym` of Mach-O takes off the first `_` of the symbol, and a function that begins with one has no other: `_ntsc_a` finds `__ntsc_a`. */
const functionOf = (looked: string): string => looked.startsWith("_") && !looked.startsWith("__") ? `_${looked}` : looked;

/** The functions of the runtime, by name, and whether something keeps them: `@abi`, `abi.c(name)`, or `calledByHost` of a feature. */
function runtimeFunctions(): Map<string, boolean> {
  const all = new Map<string, boolean>(), host = namesCalledByHost();
  for (const path of filesOf("packages/ts-native-compiler/src/**/runtime/**/*.ts")) {
    if (path.endsWith(".test.ts")) continue;
    const source = read(path), entries = new Set([...source.matchAll(/^abi\.\w+\(\s*(\w+)/gm)].map((one) => one[1]!));
    for (const [, marks, name] of source.matchAll(/((?:^@[^\n]*\n)*)^(?:export )?(?:async )?function (\w+)/gm)) {
      all.set(name!, all.get(name!) !== false && (marks!.includes("@abi") || entries.has(name!) || host.has(name!)));
    }
  }
  return all;
}

/** Each name of the runtime that is looked up when the program runs, and where. The code that is not TypeScript is only of hosts. */
function namesLookedUp(): Map<string, string> {
  const found = new Map<string, string>();
  for (const path of filesOf("{packages,fixtures,tests,scripts,examples,benchmarks}/**/*.{ts,tsx,swift,kt,java,c,h,m,mm,S}")) {
    const pattern = /\.tsx?$/.test(path) ? /(?:dlsym|GetProcAddress|symbolOf|\.fn(?:<[^\n]*?>)?)\([^\n"'`]*["'`](_*ntsc_\w+)/gi : /\b(_*ntsc_\w+)/g;
    for (const one of read(path).matchAll(pattern)) found.set(functionOf(one[1]!), path);
  }
  return found;
}

test("a function of the runtime that a host looks up by name is not taken out", () => {
  const functions = runtimeFunctions(), names = namesLookedUp();
  // The reading sees both kinds: `abi.c`, and what a feature says.
  expect(functions.get("ntsc_timer_wait_ready_host")).toBe(true);
  expect(functions.get("__ntsc_timers_run_until_idle")).toBe(true);
  expect(functions.get("__ntsc_timers_drain_ready")).toBe(false);
  for (const name of ["ntsc_timer_wait_ready_host", "__ntsc_timers_run_until_idle"]) expect(names.has(name)).toBe(true);
  expect([...names].filter(([name]) => functions.get(name) === false)).toEqual([]);
});
