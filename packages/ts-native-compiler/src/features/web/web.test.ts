import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ts from "typescript";
import { compileToAssembly } from "../../index.ts";

const runtime = resolve(import.meta.dir, "runtime");
const files = readdirSync(runtime).filter((name) => name.endsWith(".ts"));
const platforms = ["macos", "ios", "android", "windows", "linux"];
const scratch = mkdtempSync(join(tmpdir(), "ntsc-web-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function parse(name: string): ts.SourceFile {
  return ts.createSourceFile(name, readFileSync(join(runtime, name), "utf8"), ts.ScriptTarget.Latest, true);
}

/** The names of the top level that hold a value, with the number of a constant that is one. */
function declared(name: string): Map<string, number | undefined> {
  const names = new Map<string, number | undefined>();
  for (const statement of parse(name).statements) {
    if (ts.isVariableStatement(statement)) {
      for (const { name: identifier, initializer } of statement.declarationList.declarations) {
        names.set(identifier.getText(), initializer && ts.isNumericLiteral(initializer) ? Number(initializer.text) : undefined);
      }
    } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
      names.set(statement.name.text, undefined);
    }
  }
  return names;
}

function platformOf(name: string): string | undefined {
  return platforms.find((platform) => name.endsWith(`.${platform}.ts`));
}

function compile(name: string, source: string, target: Pick<Parameters<typeof compileToAssembly>[0], "arch" | "platform" | "format">) {
  const entry = join(scratch, `${name}.ts`);
  writeFileSync(entry, source);
  return compileToAssembly({ entry, artifactMode: "shared", ...target });
}

const client = `
  fetch("http://127.0.0.1:1/").then((response: Response): Promise<string> => response.text());
  const socket = new WebSocket("ws://127.0.0.1:1/");
  const source = new EventSource("http://127.0.0.1:1/");
  socket.close();
  source.close();
`;

// The files a program gets are woven into one scope.
test("no two files of the runtime of one platform declare the same name", () => {
  for (const platform of platforms) {
    const owners = new Map<string, string>();
    const clashes: string[] = [];
    for (const file of files) {
      const own = platformOf(file);
      if (own !== undefined && own !== platform) continue;
      if (own === undefined && files.includes(file.replace(/\.ts$/, `.${platform}.ts`))) continue;
      for (const name of declared(file).keys()) {
        const other = owners.get(name);
        if (other !== undefined) clashes.push(`${platform}: ${name} (${other}, ${file})`);
        owners.set(name, file);
      }
    }
    expect(clashes).toEqual([]);
  }
});

// A constant does not cross between a "use raw" file and the others: it is written in both.
test("the threads and the program give the same number to each kind of record", () => {
  const raw = declared("mailbox.ts");
  const kinds = [...declared("records.ts")].filter(([name]) => name.startsWith("WEB_"));
  expect(kinds.length).toBeGreaterThan(0);
  for (const [name, value] of kinds) expect(raw.get(name.replace("WEB_", "WEB_RAW_")), name).toBe(value);
});

test("a program without the network has none of it, and one with fetch has no WebSocket", () => {
  const target = { arch: "arm64", platform: "macos", format: "macho" } as const;
  const without = compile("without", `import { console } from "native:console";\nconsole.log("hi");`, target);
  expect(without.success, JSON.stringify(without.diagnostics)).toBe(true);
  expect(without.assembly).not.toContain("ntsc_web_");
  const only = compile("only-fetch", `fetch("http://127.0.0.1:1/").then((response: Response): number => response.status);`, target);
  expect(only.success, JSON.stringify(only.diagnostics)).toBe(true);
  expect(only.assembly).toContain("ntsc_web_");
  expect(only.assembly).not.toContain("__ntsc_web_Link");
  expect(only.assembly).not.toContain("__ntsc_web_jar");
  expect(only.assembly).not.toContain("__ntsc_url_Url");
}, 60_000);

test("the client compiles for Android, iOS and Windows, which gets the names it imports from each DLL", () => {
  for (const target of [
    { arch: "arm64", platform: "android", format: "elf" },
    { arch: "armv7", platform: "android", format: "elf" },
    { arch: "arm64", platform: "ios", format: "macho" },
    { arch: "x86_64", platform: "windows", format: "coff" },
  ] as const) {
    const result = compile(`${target.platform}-${target.arch}`, client, target);
    expect(result.success, `${target.platform} ${target.arch}: ${JSON.stringify(result.diagnostics)}`).toBe(true);
    if (target.platform !== "windows") continue;
    expect(Object.keys(result.importLibraries ?? {})).toEqual(["kernel32", "winhttp"]);
    expect(result.importLibraries?.winhttp).toContain("WinHttpWebSocketReceive");
  }
}, 120_000);

// Linux has no client of the system: the program carries its own, over native:net and native:tls. The others must not.
for (const arch of ["arm64", "x86_64"] as const) {
  test(`the client compiles for Linux ${arch}, with a TLS of its own`, () => {
    const result = compile(`linux-${arch}`, client, { arch, platform: "linux", format: "elf" });
    expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
    expect(result.assembly).toContain("__ntsc_web_OwnLine");
    expect(result.assembly).toContain("__ntsc_tls_TLSSocket");
  }, 600_000);
}

test("macOS carries neither that client nor that TLS", () => {
  const result = compile("mac-client", client, { arch: "arm64", platform: "macos", format: "macho" });
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  expect(result.assembly).not.toContain("__ntsc_tls_");
  expect(result.assembly).not.toContain("__ntsc_web_own_");
}, 120_000);

test("a program says the permission of Android that its use of the network needs", () => {
  const target = { arch: "arm64", platform: "android", format: "elf" } as const;
  const needs = (name: string, source: string): string[] | undefined => {
    const result = compile(name, source, target);
    expect(result.success, `${name}: ${JSON.stringify(result.diagnostics)}`).toBe(true);
    return result.androidPermissions;
  };
  const internet = ["android.permission.INTERNET"];
  expect(needs("needs-fetch", `fetch("http://127.0.0.1:1/").then((response: Response): number => response.status);`)).toEqual(internet);
  expect(needs("needs-socket", `const socket = new WebSocket("ws://127.0.0.1:1/");\nsocket.close();`)).toEqual(internet);
  expect(needs("needs-http", `import { createServer } from "native:http";\ncreateServer().listen(0);`)).toEqual(internet);
  expect(needs("needs-nothing", `import { console } from "native:console";\nconsole.log("hi");`)).toEqual([]);
  // What is only the shape of the data asks for nothing, nor does the socket that the standard input is read by.
  expect(needs("needs-shape", `const headers = new Headers();\nheaders.set("a", "b");`)).toEqual([]);
  expect(needs("needs-stdin", `import { process } from "native:process";\nprocess.stdin.on("data", (): void => {});`)).toEqual([]);
}, 120_000);
