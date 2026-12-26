/**
 * What a header declares, read by clang.
 *
 * The whole tree of AppKit is 430 MB of JSON, so it goes through a file and is read one declaration at a time.
 */
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { keep, kept, removeScratch, scratchFolder } from "./cache-root.ts";

/** What `make` answers, kept on this machine: `key` has to change when the answer does. */
export function keptIndex<T>(folder: string, key: string, make: () => T): T {
  const place = kept(folder, `${key}.json`);
  if (existsSync(place)) return JSON.parse(readFileSync(place, "utf8"));
  const index = make(), mine = join(scratchFolder("index"), "index.json");
  writeFileSync(mine, JSON.stringify(index));
  keep(mine, place);
  return index;
}

/** What clang says of a declaration, or of a part of one. */
export interface ClangNode {
  id?: string;
  kind: string;
  /** What the linker calls it. */
  mangledName?: string;
  name?: string;
  type?: { qualType: string; desugaredQualType?: string };
  returnType?: ClangNode["type"];
  fixedUnderlyingType?: ClangNode["type"];
  instance?: boolean;
  class?: boolean;
  readonly?: boolean;
  weak?: boolean;
  assign?: boolean;
  unsafe_unretained?: boolean;
  range?: { begin?: { offset?: number; expansionLoc?: { offset?: number } } };
  getter?: { name: string };
  setter?: { name: string };
  super?: { name?: string };
  interface?: { name: string };
  protocols?: { name: string }[];
  value?: string;
  opcode?: string;
  storageClass?: string;
  variadic?: boolean;
  tagUsed?: string;
  isBitfield?: boolean;
  ownedTagDecl?: { id: string };
  isImplicit?: boolean;
  inner?: ClangNode[];
}
/** Shows `visit` the declarations of `kinds` that `code` sees, each with the header that has it. Answers what clang complained of, or nothing. */
export function readDeclarations(params: { command: readonly string[]; code: string; kinds: ReadonlySet<string>; visit: (node: ClangNode, header: string) => void }): string {
  const place = scratchFolder("clang");
  try {
    const source = join(place, "all.m"), tree = join(place, "all.json"), [clang = "clang", ...flags] = params.command;
    writeFileSync(source, `${params.code}\n`);
    const out = openSync(tree, "w");
    const read = spawnSync(clang, [...flags, "-fsyntax-only", "-Xclang", "-ast-dump=json", source], { stdio: ["ignore", out, "pipe"] });
    closeSync(out);
    eachDeclaration(tree, params.kinds, params.visit);
    return read.status === 0 ? "" : String(read.stderr) || "clang did not run";
  } finally { removeScratch(place); }
}

/** The declarations of the first level, each with the header that has it. The dump names a file only when it changes. */
function eachDeclaration(path: string, kinds: ReadonlySet<string>, visit: (node: ClangNode, header: string) => void): void {
  const file = openSync(path, "r");
  try {
    const chunk = Buffer.allocUnsafe(1 << 22), decoder = new StringDecoder("utf8");
    let rest = "", lines: string[] = [], inside = false, wanted = false, included = false, header = "", owner = "";
    for (;;) {
      const count = readSync(file, chunk, 0, chunk.length, null);
      if (count === 0) break;
      const text = rest + decoder.write(chunk.subarray(0, count));
      let from = 0;
      for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n", from)) {
        const line = text.slice(from, end);
        from = end + 1;
        if (!inside) {
          if (line === "    {") { inside = true; wanted = false; lines = ["{"]; }
          continue;
        }
        if (line === "    }" || line === "    },") {
          inside = false;
          if (wanted) { lines.push("}"); visit(JSON.parse(lines.join("\n")), owner); }
          continue;
        }
        if (line.startsWith('      "kind": "')) wanted = kinds.has(line.slice(15, line.indexOf('"', 15)));
        const at = line.indexOf('"file": "');
        if (at >= 0 && !included) header = line.slice(at + 9, line.lastIndexOf('"'));
        included = line.endsWith('"includedFrom": {');
        // The end of `loc`: what was named last is where the declaration is.
        if (line === "      }," && owner === "") owner = header;
        if (line.startsWith('      "loc": {')) owner = "";
        // The `id` comes before the kind.
        if (wanted || line.startsWith('      "id": "')) lines.push(line);
      }
      rest = text.slice(from);
    }
  } finally { closeSync(file); }
}
/** The number of `static const long A = 1`, when it is written as a number. */
export function numberOf(node: ClangNode): number | undefined {
  const inner = node.inner?.find((one) => one.kind !== "FullComment" && !one.kind.endsWith("Attr"));
  if (node.kind === "IntegerLiteral" || node.kind === "FloatingLiteral") return node.value === undefined ? undefined : Number(node.value);
  if (inner === undefined || !["VarDecl", "ImplicitCastExpr", "ParenExpr", "UnaryOperator"].includes(node.kind)) return undefined;
  const value = numberOf(inner);
  if (node.kind !== "UnaryOperator" || value === undefined) return value;
  return node.opcode === "-" ? -value : undefined;
}
/** The number that clang worked out for a member of an enumeration. */
export function constantOf(node: ClangNode): number | undefined {
  for (const one of node.inner ?? []) {
    if (one.kind === "ConstantExpr" && one.value !== undefined) return Number(one.value);
    const inner = constantOf(one);
    if (inner !== undefined) return inner;
  }
  return undefined;
}
