import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

const place = mkdtempSync(join(tmpdir(), "ts-native-threads-test-"));
afterAll(() => rmSync(place, { recursive: true, force: true }));

let made = 0;
/** The errors of a module that uses the threads; its source starts at line 2. */
function errorsOf(source: string): string {
  const entry = join(place, `case${made += 1}.ts`);
  writeFileSync(entry, `import { background, parallel, worker } from "native:threads"; import "native:string";\n${source}`);
  return compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics
    .filter((one) => one.severity === "error").map((one) => one.message.replaceAll(`${entry}:`, "")).join("\n");
}

describe("what a task may take", () => {
  test("values, constants that never change, functions and classes of the module", () => {
    expect(errorsOf(`
      const LIMITS = { low: 1, names: ["a", "b"] } as const;
      const WORDS: readonly string[] = ["x"];
      const TOTAL = WORDS.length + LIMITS.low;
      const twice = (n: number): number => n * 2;
      class Sum { private total = 0; add(n: number): number { this.total += n; return this.total; } }
      function deep(n: number): number { return new Sum().add(twice(n)) + TOTAL; }
      let base = 1;
      interface Item { id: number; tags: string[]; next?: Item }
      export async function run(items: readonly Item[], more: { by: number }): Promise<number> {
        const local = [1, 2, 3];
        base += 1;
        const one = await background(() => { let sum = base; for (const n of local) sum += deep(n) * more.by; return { sum, items }; });
        const two = await parallel(items, (item, index) => item.id + index + LIMITS.names.length);
        const three = await parallel(local, deep);
        const four = worker(() => { const seen: number[] = []; return (n: number) => { seen.push(n); return seen.length; }; });
        four.close();
        return one.sum + two.length + three.length;
      }
    `)).toBe("");
  }, 60000);

  test("the calls of native:fs that wait, by whatever name the module has", () => {
    expect(errorsOf(`
      import fs, { readFileSync } from "native:fs"; import * as files from "native:fs"; import * as path from "native:path";
      export const read = (): Promise<number> => background(() => readFileSync(path.join("/a", "b")).length + fs.readFileSync("/a").length + files.readFileSync("/a").length + fs.constants.O_RDONLY);
    `)).toBe("");
  }, 60000);

  test("one generic function can wrap the call", () => {
    expect(errorsOf("export function later<T extends string | { id: number }>(value: T): Promise<T> { return background(() => value); }")).toBe("");
  }, 60000);
});

test("a function of the system reached through a constant with its library", () => {
  expect(errorsOf(`import { foreign } from "native:ffi"; import type { i32 } from "native:ffi";
    const system = foreign.lib("c");
    const pid = system.fn<() => i32>("getpid");
    function ask(): number { return pid(); }
    export function run(): Promise<number> { return background(() => ask() + pid()); }`)).toBe("");
}, 60000);

describe("what a task may not take says the variable and the reason", () => {
  const cases: ReadonlyArray<readonly [name: string, source: string, ...expected: string[]]> = [
    ["a function around it", "export function run(send: () => void): void { void background(() => { send(); return 1; }); }",
      "`send` cannot go to another thread: it is a function", "at 2:71"],
    ["an object with a function inside", "export function run(user: { name: string; events: { done: () => void } }): void { void background(() => user.name); }",
      "`user` cannot go to another thread: `events.done` is a function"],
    ["an object of a class", "class User { name = \"a\"; greet(): string { return this.name; } }\nexport function run(user: User): void { void background(() => user.name); }",
      "`user` cannot go to another thread", "class `User`"],
    ["what has no type", "export function run(value: unknown): void { void background(() => typeof value); }", "`value` cannot go to another thread: it has the type `unknown`"],
    ["a generic that takes anything", "export function later<T>(value: T): Promise<T> { return background(() => value); }", "`value` cannot go to another thread: it has the type `unknown`"],
    ["an answer with no type", "export function run(text: string): void { void background(() => JSON.parse(text)); }", "what the task returns cannot come back from its thread: it has the type `any`"],
    ["a Map", "export function run(ages: Map<string, number>): void { void background(() => ages.size); }", "`ages` cannot go to another thread: it is a Map"],
    ["a write to a variable around it", "export function run(): void { let total = 0; void background(() => { total += 1; return 1; }); void total; }",
      "the task changes `total`, but it has only a copy of it"],
    ["a write inside an object around it", "export function run(box: { n: number }): void { void background(() => { box.n = 2; return 1; }); }", "the task changes `box`"],
    ["a push to a list around it", "export function run(list: number[]): void { void background(() => { list.push(1); return 1; }); }", "the task changes `list`"],
    ["`this`", "export class Screen { size = 1; run(): Promise<number> { return background(() => this.size); } }", "`this` cannot go to another thread"],
    ["a function made inside another", "export function run(): void { const by = 2; function twice(n: number): number { return n * by; } void background(() => twice(1)); }",
      "`twice` is a function made inside another function"],
    ["a promise", "export function run(): void { void background(async () => 1); }", "an `async` function cannot run in a task"],
    ["a timer", "import { setTimeout } from \"native:timers\";\nexport function run(): void { void background(() => { setTimeout(() => {}, 1); return 1; }); }",
      "`setTimeout` of native:timers belongs to the program's thread"],
    ["a module variable that a called function reads", "let count = 0;\nexport function add(): void { count += 1; }\nfunction read(): number { return count; }\nexport function run(): void { void background(() => read()); }",
      "`count` is a variable of the program's thread, and this code also runs in a task: it can change", "reached by the task at"],
    ["a module list that can change", "const seen: string[] = [];\nfunction size(): number { return seen.length; }\nexport function run(): void { void background(() => size()); }",
      "`seen` is a variable of the program's thread", "Make its type `readonly`"],
    ["a static property that can change", "class Ids { static next = 1; }\nexport function run(): void { void background(() => Ids.next); }", "`Ids.next` is a static property that can change"],
    ["a result that is a function", "export function run(): void { void background(() => () => 1); }", "what the task returns cannot come back from its thread: it is a function"],
    ["items with functions", "export function run(list: Array<{ go: () => void }>): void { void parallel(list, () => 1); }", "the items of `parallel` cannot go to another thread: `go` is a function"],
    ["a task known only when the program runs", "export function run(task: () => number): void { void background(task); }", "the task of `background` must be written in the call"],
    ["readFile in a function that the task calls", "import { readFile } from \"native:fs\";\nclass Files { load(): number { readFile(\"/a\", () => {}); return 1; } }\nfunction load(): number { return new Files().load(); }\nexport function run(): void { void background(() => load()); }", "`readFile` of native:fs belongs to the program's thread", "at 3:32"],
    ["readFile of the default", "import fs from \"native:fs\";\nexport function run(): void { void background(() => { fs.readFile(\"/a\", () => {}); return 1; }); }", "`readFile` of native:fs belongs to the program's thread"],
    ["readFile of the module", "import * as fs from \"native:fs\";\nexport function run(): void { void background(() => { fs.readFile(\"/a\", () => {}); return 1; }); }", "`readFile` of native:fs belongs to the program's thread"],
    ["readFile by a key", "import fs from \"native:fs\";\nexport function run(): void { void background(() => { fs[\"readFile\"](\"/a\", () => {}); return 1; }); }", "`readFile` of native:fs belongs to the program's thread"],
    ["the whole of the files", "import * as fs from \"native:fs\";\nexport function run(): void { void background(() => { const { readFile } = fs; readFile(\"/a\", () => {}); return 1; }); }", "`fs` is the whole of native:fs"],
    ["a request by a key", "import * as http from \"native:http\";\nexport function run(): void { void background(() => { http[\"get\"](\"http://a\", () => {}); return 1; }); }", "`get` of native:http belongs to the program's thread"],
    ["what a function of the system answered when the program started", "import { foreign } from \"native:ffi\"; import type { i32 } from \"native:ffi\";\nconst system = foreign.lib(\"c\");\nconst pid = system.fn<() => i32>(\"getpid\");\nconst mine = pid();\nfunction read(): number { return mine; }\nexport function run(): void { void background(() => read()); }",
      "`mine` is a variable of the program's thread"],
    ["a call without a name", "export const calls = [background];", "`background` can only be called"],
  ];
  for (const [name, source, ...expected] of cases) {
    test(name, () => {
      const errors = errorsOf(source);
      for (const text of expected) expect(errors).toContain(text);
    }, 60000);
  }
});

describe("the copy of the program", () => {
  const assemblyOf = (source: string, arch: "arm64" | "x86_64" | "armv7", platform: "darwin" | "linux" | "android" | "windows"): string => {
    const entry = join(place, `case${made += 1}.ts`);
    writeFileSync(entry, source);
    const format = platform === "darwin" ? "macho" : platform === "windows" ? "coff" : "elf";
    const result = compileToAssembly({ entry, platform, format, arch, artifactMode: platform === "android" ? "shared" : "executable" });
    return result.success ? result.assembly : result.diagnostics.map((one) => one.message).join("\n");
  };
  const task = 'import { background } from "native:threads";\nvoid background(() => 1);\n';

  test("is only in a program that uses them", () => {
    expect(assemblyOf('import { console } from "native:console";\nconsole.log(1);\n', "arm64", "darwin")).not.toContain("ntsc_thread");
    expect(assemblyOf(task, "arm64", "darwin")).toContain("_ntsc_threads_loop__thread:");
  }, 60000);

  test("has the whole of each function: its collector asks for the stack of its own thread", () => {
    for (const [arch, platform] of [["arm64", "linux"], ["x86_64", "linux"], ["arm64", "android"]] as const) {
      const body = /^\s*ntsc_gc_query_stack_bounds__thread:$([\s\S]*?)^\s*ret/m.exec(assemblyOf(task, arch, platform))?.[1] ?? "";
      expect(`${platform} ${arch} ${body.includes("pthread_getattr_np") && body.includes("pthread_attr_getstack")}`).toBe(`${platform} ${arch} true`);
    }
  }, 120000);

  test("has all the variables of a thread between the marks of its collector", () => {
    // The place of the end mark is the size of the whole instance; with the marks together no worker's state would be alive.
    for (const [arch, platform] of [["arm64", "darwin"], ["x86_64", "darwin"], ["x86_64", "linux"], ["x86_64", "windows"]] as const) {
      const assembly = assemblyOf(task, arch, platform);
      const bytes = Number(/^\.L_ntsc_threads_table:\n\.quad (\d+)/m.exec(assembly)?.[1] ?? 0);
      const copy = assembly.slice(assembly.indexOf("ntsc_gc_ensure_init__thread:"));
      const end = arch === "arm64" ? `add x9, x9, #${bytes & 4095}` : `leaq ${bytes}(%`;
      expect(`${platform} ${arch} ${bytes > 1000 && copy.replace(/\blea /g, "leaq ").includes(end)}`).toBe(`${platform} ${arch} true`);
    }
  }, 120000);

  test("makes the same constants of the module again on every system", () => {
    const source = 'import { background } from "native:threads";\nconst WORDS: readonly string[] = ["a", "b"];\nvoid background(() => WORDS.length);\n';
    const made = ([["arm64", "darwin"], ["x86_64", "darwin"], ["arm64", "linux"], ["x86_64", "linux"], ["x86_64", "windows"], ["arm64", "android"]] as const)
      .map(([arch, platform]) => {
        const initializer = /^_?ntsc_threads_init__thread:$([\s\S]*?)^\s*ret/m.exec(assemblyOf(source, arch, platform))?.[1] ?? "";
        // One piece is the end of the module; the others make its constants.
        return `${platform} ${arch} ${(initializer.match(/thread_init_\d+__thread:/g) ?? []).length > 1}`;
      });
    expect(made).toEqual(["darwin arm64 true", "darwin x86_64 true", "linux arm64 true", "linux x86_64 true", "windows x86_64 true", "android arm64 true"]);
  }, 120000);

  test("has the constants and classes of a module with an `await` outside of a function, and refuses what the module computes", () => {
    const reach = (declared: string, read: string): string =>
      assemblyOf(`import { background } from "native:threads";\nconst make = (): number => 4;\n${declared}\nvoid (await background(() => ${read}));\n`, "arm64", "darwin");
    for (const [declared, read] of [
      ["class A { static readonly step = 2; n = A.step; }\nclass B extends A { m = 1; }", "new B().n"],
      ["class Refused extends RangeError {}", "new Refused().message"],
      ["const LIST: readonly number[] = [1, 2];", "LIST.length"],
      ["const NAMES = { a: 1, inner: { b: [2] } } as const;", "NAMES.inner.b[0]"],
    ] as const) expect(reach(declared, read)).toContain("_ntsc_threads_loop__thread:");
    for (const [name, declared, read] of [
      ["N", "const N = make();", "N"],
      ["A", "class A { static readonly step: number = make(); n = 1; }", "new A().n"],
      ["B", "class A { static readonly step: number = make(); n = 1; }\nclass B extends A {}", "new B().n"],
      ["LIST", "const LIST: readonly number[] = [make()];", "LIST.length"],
    ] as const) expect(reach(declared, read)).toContain(`a task reaches \`${name}\`, which its module computes as it runs`);
  }, 120000);

  test("counts as ready the variables that a thread never makes, or its functions would all run the general version", () => {
    const source = `import "native:string";
import { background } from "native:threads";
import { console } from "native:console";
const STEP = 2, NAME = "pedido", TITLE = "caixa";
function here(n: number): number { let sum = 0; for (let i = 0; i < n; i++) sum = (sum + TITLE.charCodeAt(i % 5)) & 0xffff; return sum; }
function work(n: number): number { let sum = 0; for (let i = 0; i < n; i++) sum = (sum + i * STEP + NAME.charCodeAt(i % 6)) & 0xffff; return sum; }
console.log(here(9), work(3));
void background(() => work(1000));
`;
    for (const [arch, platform] of [["arm64", "darwin"], ["arm64", "linux"], ["x86_64", "linux"], ["x86_64", "windows"]] as const) {
      const entry = join(place, `case${made += 1}.ts`);
      writeFileSync(entry, source);
      const result = compileToAssembly({ entry, platform, format: platform === "darwin" ? "macho" : platform === "windows" ? "coff" : "elf", arch, artifactMode: "executable", optLevel: "O2" });
      const assembly = result.success ? result.assembly : result.diagnostics.map((one) => one.message).join("\n");
      const initializer = /^_?ntsc_threads_init__thread:$([\s\S]*?)^\s*ret/m.exec(assembly)?.[1] ?? assembly.slice(0, 400);
      const all = Number(/cmp x16, #(\d+)\n\s*b\.ne \.L_num_\d+_early/.exec(assembly)?.[1] ?? /cmpq \$(\d+), _?_?ntsc_num_ready/.exec(assembly)?.[1] ?? 0);
      const left = Number(/(?:mov x0, #|movq \$)(\d+)(?:, %rax)?\n(?:bl|call) _*ntsc_num_absent__thread/.exec(initializer)?.[1] ?? 0);
      const own = (initializer.match(/_num_publish_/g) ?? []).length;
      expect(`${platform} ${arch} ${all > 0 && left > 0 && own > 0} ${left + own - all}`).toBe(`${platform} ${arch} true 0`);
    }
  }, 120000);

  test("is refused where a thread has no place for it", () => {
    expect(assemblyOf(task, "armv7", "android")).toContain("native:threads does not run on android armv7");
    expect(assemblyOf(task, "x86_64", "android")).toContain("native:threads does not run on android x86_64");
  }, 60000);
});

/** Loads a library, runs its module and then its loop, as a host does. */
const HOST = `#include <dlfcn.h>
int main(int argc, char **argv) {
  void *library = dlopen(argv[1], RTLD_NOW);
  if (!library) return 1;
  int (*program)(int, char **) = dlsym(library, "main");
  long (*loop)(long) = dlsym(library, "_ntsc_timers_run_until_idle");
  if (!program || !loop) return 2;
  program(argc, argv);
  loop(10);
  return 0;
}`;

test.skipIf(process.platform !== "darwin")("the collector of each thread runs in the middle of the tasks", () => {
  const [assembly, library, source, host] = ["memory.s", "memory.dylib", "host.c", "host"].map((name) => join(place, name)) as [string, string, string, string];
  const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/native-threads/native_threads_memory.ts");
  // Every 997th allocation collects, in the program and in the threads.
  const compiled = spawnSync("bun", ["cli.ts", "compile", entry, "-O2", "--artifact=shared", "-o", assembly], {
    cwd: resolve(import.meta.dir, "../../../../.."), encoding: "utf8", env: { ...process.env, NTSC_GC_STRESS: "997" },
  });
  expect(compiled.status, compiled.stdout + compiled.stderr).toBe(0);
  writeFileSync(source, HOST);
  for (const args of [["-dynamiclib", assembly, "-o", library], [source, "-o", host]]) {
    const linked = spawnSync("clang", args, { encoding: "utf8" });
    expect(linked.status, linked.stderr).toBe(0);
  }
  const run = spawnSync(host, [library], { encoding: "utf8", timeout: 120000 });
  expect(run.stdout).toContain("NATIVE_THREADS_MEMORY_DONE");
  expect(run.stdout).not.toContain("false");
}, 240000);
