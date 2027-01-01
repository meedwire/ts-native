import { expect, test } from "bun:test";
import ts from "typescript";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { collectNativeFfiBindingsFromSources } from "./bindings.ts";
import { resolveNativeFfiPass } from "./transform.ts";

// Handles `native:ffi` homonimos em modulos diferentes. O escopo de topo e plano:
// o rename por colisao separa os nomes na IR, e a FFI tem que acompanhar.

function source(fileName: string, body: string): ts.SourceFile {
  return ts.createSourceFile(fileName, `import { foreign } from "native:ffi";\n${body}`, ts.ScriptTarget.Latest, true);
}

function keyOf(sourceFile: ts.SourceFile, name: string): string {
  const offset = sourceFile.text.indexOf(`const ${name} `);
  if (offset < 0) throw new Error(`declaracao ausente: ${name}`);
  return `${sourceFile.fileName}:${offset + "const ".length}`;
}

const checker = ts.createProgram([], {}).getTypeChecker();

test("cada binding usa o handle declarado no PROPRIO arquivo, nao o ultimo homonimo", () => {
  const a = source("/m/a.ts", `const env = foreign.table("jni", { receiver: 0 });\nconst versionA = env.fn<(self: ptr, other: ptr) => i32>("GetVersion");`);
  const b = source("/m/b.ts", `const env = foreign.table("jni", { receiver: 1 });\nconst versionB = env.fn<(self: ptr, other: ptr) => i32>("GetVersion");`);
  const bindings = collectNativeFfiBindingsFromSources([a, b], checker);
  expect(bindings.errors).toEqual([]);
  // Com o mapa global por nome, `versionA` herdava receiver=1 do modulo B.
  expect(bindings.functionBindings.get("versionA")!.ffi.receiverIndex).toBe(0);
  expect(bindings.functionBindings.get("versionB")!.ffi.receiverIndex).toBe(1);
});

test("a passada FFI casa as declaracoes pelo nome que o rename deu", () => {
  const a = source("/m/a.ts", `const libc = foreign.lib("c");\nconst pid = libc.fn<() => i32>("getpid");`);
  const b = source("/m/b.ts", `const libc = foreign.lib("c");\nconst pid = libc.fn<(value: i32) => i32>("abs");`);
  const bindings = collectNativeFfiBindingsFromSources([a, b], checker);
  expect(bindings.errors).toEqual([]);
  expect(bindings.functionBindingsByDeclKey.size).toBe(2);

  const renames = new Map<string, string>([
    [keyOf(a, "libc"), "libc__m_a"],
    [keyOf(b, "libc"), "libc__m_b"],
    [keyOf(a, "pid"), "pid__m_a"],
    [keyOf(b, "pid"), "pid__m_b"],
  ]);
  // O inicializador so precisa existir: a passada decide pelo nome da declaracao.
  const foreignLib: IRNode = { kind: "Identifier", name: "foreign" };
  const statements: TopLevelStmt[] = [
    { kind: "decl", name: "libc__m_a", initializer: foreignLib },
    { kind: "decl", name: "pid__m_a", initializer: foreignLib },
    { kind: "decl", name: "libc__m_b", initializer: foreignLib },
    { kind: "decl", name: "pid__m_b", initializer: foreignLib },
  ];

  const out = resolveNativeFfiPass({ statements, bindings, topLevelRenames: renames });
  // Nenhum handle sobra como `decl`: se sobrar, o emissor avalia `foreign`.
  expect(out.filter((stmt) => stmt.kind === "decl")).toEqual([]);
  const fns = out.flatMap((stmt) => (stmt.kind === "function" ? [stmt] : []));
  expect(fns.map((fn) => fn.name).sort()).toEqual(["__ntsc_ffi_pid__m_a", "__ntsc_ffi_pid__m_b"]);
  expect(fns.find((fn) => fn.name === "__ntsc_ffi_pid__m_a")!.ffi!.symbol).toBe("getpid");
  expect(fns.find((fn) => fn.name === "__ntsc_ffi_pid__m_b")!.ffi!.symbol).toBe("abs");

  // Sem plano de rename, o caminho antigo continua valendo byte a byte.
  const plain = resolveNativeFfiPass({ statements, bindings });
  expect(plain.filter((stmt) => stmt.kind === "decl").length).toBe(4);
});

test("a FFI de um arquivo que so da tipos ao programa nao toma o nome de uma funcao de outro", () => {
  const types = source("/m/disk.ts", `const libc = foreign.lib("c");\nconst drop = libc.fn<() => i32>("getpid");`);
  const main = source("/m/main.ts", `const pid = foreign.lib("c").fn<() => i32>("getpid");`);
  const bindings = collectNativeFfiBindingsFromSources([types, main], checker);
  const statements: TopLevelStmt[] = [
    { kind: "function", name: "drop", params: [], body: [] },
    { kind: "decl", name: "pid", initializer: { kind: "Identifier", name: "foreign" } },
    { kind: "expr", ir: { kind: "Identifier", name: "drop" } },
  ];
  const [drop, pid, read] = resolveNativeFfiPass({ statements, bindings, orderedSources: [main] });
  expect(drop).toMatchObject({ kind: "function", name: "drop" });
  expect(pid).toMatchObject({ kind: "function", name: "__ntsc_ffi_pid" });
  expect(read).toMatchObject({ ir: { name: "drop" } });
});

test("uma local com o nome de uma funcao da FFI e dela no bloco inteiro, e so nele", () => {
  const a = source("/m/a.ts", `const libc = foreign.lib("c");\nconst end = libc.fn<() => i32>("getpid");`);
  const bindings = collectNativeFfiBindingsFromSources([a], checker);
  const read = (): TopLevelStmt => ({ kind: "expr", ir: { kind: "Identifier", name: "end" } });
  const local: TopLevelStmt = { kind: "decl", name: "end", initializer: { kind: "Literal", value: 1 } };
  const run = (body: TopLevelStmt[], params: string[] = []): string[] => {
    const names: string[] = [];
    JSON.stringify(resolveNativeFfiPass({ statements: [{ kind: "function", name: "f", params, body }], bindings }), (_, value) => {
      if (value?.kind === "Identifier") names.push(value.name);
      return value;
    });
    return names;
  };
  const ffi = "__ntsc_ffi_end", yes: IRNode = { kind: "Literal", value: true };
  expect(run([read()])).toEqual([ffi]);
  expect(run([local, read()])).toEqual(["end"]);
  expect(run([read()], ["end"])).toEqual(["end"]);
  expect(run([{ kind: "if", condition: yes, then: [local, read()] }, read()])).toEqual(["end", ffi]);
  expect(run([{ kind: "for", init: [local], condition: yes, body: [read()] }, read()])).toEqual(["end", ffi]);
  expect(run([{ kind: "forOf", variable: "end", iterable: yes, body: [read()] }, read()])).toEqual(["end", ffi]);
  expect(run([{ kind: "try", tryBody: [read()], catchClause: { variable: "end", body: [read()] }, finallyBlock: [read()] }])).toEqual([ffi, "end", ffi]);
});
