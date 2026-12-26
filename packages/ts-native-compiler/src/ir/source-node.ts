/**
 * The source node an IR node was lowered from. The lowering knows it exactly; a `line:column` does not say it, since
 * `a`, `a.b` and `a.b()` start at the same place. It hangs on the `loc` object, which every pass hands on as it is.
 */
import ts from "typescript";
import type { SourceLoc } from "./nodes.ts";

const nodeOf = new WeakMap<SourceLoc, ts.Node>();
const generated = new WeakSet<ts.SourceFile>();

/**
 * Source the compiler itself writes (aliases of imports, the base classes of `Error`), to be lowered with the rest. It is in no
 * program, so there is no type to ask about it, and its nodes are never the source of anything: asking stops the checker.
 */
export function parseGeneratedSource(fileName: string, text: string, kind?: ts.ScriptKind): ts.SourceFile {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  generated.add(source);
  return source;
}

export function rememberSourceNode(loc: SourceLoc, node: ts.Node, source: ts.SourceFile): SourceLoc {
  if (!generated.has(source)) nodeOf.set(loc, node);
  return loc;
}

export function sourceNodeOf(loc: SourceLoc | undefined): ts.Node | undefined {
  return loc === undefined ? undefined : nodeOf.get(loc);
}
