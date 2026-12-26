// Repro (ntsc, 2026-10-03): an object literal whose contextual type is a UNION of
// object types gets an untyped layout (resolveTypedObjectLiteral ->
// getClosedObjectType returns null for a non-nullish union), while a read after
// narrowing by `kind` uses the typed layout of the matching interface. The
// compiled program reads a wrong slot and dies with SIGSEGV in ntsc_strcat.
//
//   ntsc compile tools/repro-union-literal-layout.ts -o repro && ./repro bad   # crashes
//   ./repro good1   # literal built into the specific interface first: works
//   ./repro good2   # literal in the interface's field order: works
import process from "native:process";
import { console } from "native:console";
import "native:string";

interface Pos { line: number; col: number }
interface Base { pos: Pos; ty: number | null }
interface Lit extends Base { kind: "Lit"; value: number }
interface Ident extends Base { kind: "Ident"; name: string }
type Expr = Lit | Ident;

function bad(n: string): Expr { return { kind: "Ident", name: n, pos: { line: 3, col: 4 }, ty: null }; }
function good1(n: string): Expr { const x: Ident = { kind: "Ident", name: n, pos: { line: 3, col: 4 }, ty: null }; return x; }
function good2(n: string): Expr { return { pos: { line: 3, col: 4 }, ty: null, kind: "Ident", name: n }; }

function nameOf(e: Expr): string {
  if (e.kind !== "Ident") return "?";
  return e.name;
}

const which = process.argv[2];
const e = which === "good1" ? good1("position") : which === "good2" ? good2("position") : bad("position");
console.log(which + " name=" + nameOf(e));
