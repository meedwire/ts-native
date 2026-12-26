import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";
import { generateC } from "./generate.ts";
import { readHeader } from "./sdk.ts";

const place = mkdtempSync(join(tmpdir(), "ts-native-c-test-"));
afterAll(() => rmSync(place, { recursive: true, force: true }));
let made = 0;
function errorsOf(source: string, platform: "darwin" | "linux" = "darwin"): string {
  const entry = join(place, `case${made += 1}.ts`);
  writeFileSync(entry, source);
  return compileToAssembly({ entry, platform, diagnosticsOnly: true }).diagnostics.filter((one) => one.severity === "error").map((one) => one.message).join("\n");
}

describe.skipIf(process.platform !== "darwin")("c:", () => {
  const source = (header: string, words: string[], arch = "arm64"): string => generateC({ index: readHeader("darwin", arch, header), words: new Set(words), arch, platform: "darwin" });

  test("only what the program names is written, with the types of the header", () => {
    const code = source("unistd.h", ["getpid", "access", "F_OK"]);
    expect([...code.matchAll(/^export .*?(?= \{| =)/gm)].map((one) => one[0])).toEqual(["export const F_OK", "export function access(value0: string | null, value1: number): number", "export function getpid(): number"]);
  });
  test("what a number, a text or an address cannot say is not there", () => {
    // Variadic, a list of arguments, a function that answers a function, a structure by value.
    expect(source("stdio.h", ["printf", "vprintf"])).not.toContain("export function");
    expect(source("signal.h", ["signal"])).not.toContain("export function");
    expect(source("stdlib.h", ["div"])).not.toContain("export function");
    // The address of a function: a program has none to give.
    expect(source("stdlib.h", ["atexit"])).toContain("export function atexit(value0: null): number");
  });
  test("a library that is not the one of the system is linked, and a symbol of another name is called by it", () => {
    expect(source("sqlite3.h", ["sqlite3_libversion_number"])).toContain('library("sqlite3");');
    expect(source("unistd.h", ["getpid"])).not.toContain("library(");
    expect(source("sys/stat.h", ["stat"], "x86_64")).toContain('("stat$INODE64")');
  });
  test("a wrong argument, a forgotten null and a wrong name do not compile", () => {
    expect(errorsOf('import { getpid } from "c:unistd.h";\ngetpid();\n')).toBe("");
    expect(errorsOf('import { getpid } from "c:unistd.h";\ngetpid(1);\n')).toContain("Expected 0 arguments");
    expect(errorsOf('import { strlen } from "c:string.h";\nstrlen(1);\n')).toContain("'number' is not assignable to parameter of type 'string");
    expect(errorsOf('import { zlibVersion } from "c:zlib.h";\nconst text: string = zlibVersion();\ntext.length;\n')).toContain("'null' is not assignable");
    expect(errorsOf('import { getpit } from "c:unistd.h";\ngetpit();\n')).toContain("import não resolvido: getpit");
  }, 60000);
  test("a header that does not exist, and a system without one, are errors", () => {
    expect(errorsOf('import { a } from "c:nowhere.h";\na();\n')).toContain("c:nowhere.h: the SDK of darwin has no header of this name");
    expect(errorsOf('import { a } from "c:../a.h";\na();\n')).toContain("is not the name of a header");
    expect(errorsOf('import { getpid } from "c:unistd.h";\ngetpid();\n', "linux")).toContain("this program is for linux");
  }, 60000);
});
