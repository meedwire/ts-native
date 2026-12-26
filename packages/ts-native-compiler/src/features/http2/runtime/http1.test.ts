import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

function classesOf(file: string): Map<string, ts.ClassDeclaration> {
  const path = join(import.meta.dir, file);
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  return new Map(source.statements.filter(ts.isClassDeclaration).map((node) => [node.name?.text ?? "", node]));
}

/** What the compiler calls for an accessor: `__ntsc_get_x`, `__ntsc_set_x`. */
function accessors(node: ts.ClassDeclaration | undefined): string[] {
  if (node === undefined) throw new Error("class not found");
  return node.members.flatMap((member) => (ts.isGetAccessor(member) ? [`__ntsc_get_${member.name.getText()}`] : ts.isSetAccessor(member) ? [`__ntsc_set_${member.name.getText()}`] : []));
}

function methods(node: ts.ClassDeclaration | undefined): Set<string> {
  if (node === undefined) throw new Error("class not found");
  return new Set(node.members.filter(ts.isMethodDeclaration).map((member) => member.name.getText()));
}

// The listener of 'request' reads `request.url` of an http2 class by calling the accessor; without its pair the HTTP/1 side fails at run time.
test.each([
  ["Http2ServerRequest", "__NtscHttp2Http1Request", "incoming.ts", ["__ntsc_http_IncomingMessage"]],
  ["Http2ServerResponse", "__NtscHttp2Http1Response", "outgoing.ts", ["__ntsc_http_OutgoingMessage"]],
])("every accessor of %s has its pair in %s", (http2, http1, baseFile, bases) => {
  const wanted = [...classesOf("compat.ts")].filter(([name]) => name.endsWith(http2)).flatMap(([, node]) => accessors(node));
  const inherited = classesOf(join("../../http/runtime", baseFile));
  const has = new Set([...methods(classesOf("http1.ts").get(http1)), ...bases.flatMap((name) => accessors(inherited.get(name)))]);
  expect(wanted.length).toBeGreaterThan(0);
  expect(wanted.filter((name) => !has.has(name))).toEqual([]);
});
