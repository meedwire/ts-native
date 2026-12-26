/**
 * Which function of the new text of a file is which one of the text that is running (`documentation/reference/HOT_RELOAD.md`).
 *
 * The handler of a button has no name: the compiler numbers it. Whoever has the function already (a timer, a list of listeners)
 * gets its new code only if the new one has the number of the old one, and only when that is safe: the same place in the source,
 * the same parameters, and the same variables around it, with the same types. Any other is a new function, and the old one goes on
 * as it was for who has it.
 */
import ts from "typescript";
import { isNamedDeclaration } from "../parser/enum.ts";
import type { LexicalState } from "../parser/lexical-scopes.ts";

interface Numbered { readonly number: number; readonly records: string }

const isPlace = (node: ts.Node): boolean =>
  (ts.isFunctionLike(node) && "body" in node && node.body !== undefined) || ts.isClassLike(node) || (ts.isJsxExpression(node) && node.expression !== undefined);

function placesIn(node: ts.Node): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (child: ts.Node): void => { if (isPlace(child)) found.push(child); else ts.forEachChild(child, visit); };
  ts.forEachChild(node, visit);
  return found;
}

/** The environment records that a function made here reaches, by the names each one keeps. */
function recordsOf(lexical: LexicalState): string {
  return lexical.scopes.flatMap((scope) => scope.record === null ? [] : [[...scope.bindings].flatMap(([name, slot]) => slot === null ? [] : [`${name}=${slot}`]).sort().join(",")]).join(";");
}

export function typeText(checker: ts.TypeChecker, node: ts.Node): string {
  const flags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseFullyQualifiedType | ts.TypeFormatFlags.WriteArrowStyleSignature;
  return checker.typeToString(checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(node)), undefined, flags);
}

/** The type of the function and of all it reads that is neither its own nor of the top level of a module. */
function surroundings(node: ts.Node, checker: ts.TypeChecker): string {
  const found = new Map<string, string>();
  const visit = (child: ts.Node): void => {
    if (ts.isIdentifier(child)) {
      const symbol = ts.isShorthandPropertyAssignment(child.parent) && child.parent.name === child ? checker.getShorthandAssignmentValueSymbol(child.parent) : checker.getSymbolAtLocation(child);
      const declared = symbol?.valueDeclaration;
      if (declared !== undefined && declared.getSourceFile() === node.getSourceFile() && (declared.pos < node.pos || declared.end > node.end) && isInFunction(declared)) {
        if (ts.isVariableDeclaration(declared) || ts.isParameter(declared) || ts.isBindingElement(declared) || ts.isFunctionDeclaration(declared)) found.set(child.text, typeText(checker, declared));
      }
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  const own = ts.isFunctionLike(node) ? typeText(checker, node) : "";
  return [own, ...[...found].sort(([a], [b]) => a < b ? -1 : 1).map(([name, type]) => `${name}: ${type}`)].join("\n");
}

function isInFunction(node: ts.Node): boolean {
  for (let at: ts.Node | undefined = node.parent; at !== undefined; at = at.parent) if (isPlace(at) || ts.isBlock(at) || ts.isIterationStatement(at, false)) return true;
  return false;
}

/** What the top level of a file is made of, each part by what it declares. */
export function partsOf(file: ts.SourceFile): Map<string, ts.Node> {
  const parts = new Map<string, ts.Node>(), again = new Map<string, number>();
  for (const statement of file.statements) {
    const name = ts.isVariableStatement(statement) ? statement.declarationList.declarations.map((one) => one.name.getText(file)).join(",")
      : isNamedDeclaration(statement) && statement.name !== undefined ? statement.name.text : `=${ts.SyntaxKind[statement.kind]}`;
    const times = again.get(name) ?? 0;
    again.set(name, times + 1);
    parts.set(times === 0 ? name : `${name}#${times}`, statement);
  }
  return parts;
}

export class FunctionNumbers {
  /** Some are lowered more than once, and each time is a function of its own: here in that order. */
  private numbered = new Map<ts.Node, Numbered[]>();
  /** The same, of what is being lowered now: the program does not have it yet. */
  private lowered = new Map<ts.Node, Numbered[]>();
  private matched = new Map<ts.Node, ts.Node>();

  /** What the lowering calls (`LoweringState.numberOf`). */
  readonly numberOf = (node: ts.Node, lexical: LexicalState, next: () => number): number => {
    const records = recordsOf(lexical), old = this.matched.get(node), own = this.lowered.get(node) ?? [], before = old && this.numbered.get(old)?.[own.length];
    const number = before !== undefined && before.records === records ? before.number : next();
    own.push({ number, records });
    this.lowered.set(node, own);
    return number;
  };

  /** Before a patch. What the last one lowered is forgotten, if it did not get to the program. */
  begin(): void {
    this.lowered.clear();
    this.matched.clear();
  }

  /** Before the new text of a file is lowered. `old` may be the same, of a file that is lowered again because of another. */
  match(old: ts.SourceFile, checkerOfOld: ts.TypeChecker, now: ts.SourceFile, checker: ts.TypeChecker): void {
    const before = partsOf(old);
    for (const [name, part] of partsOf(now)) {
      const one = before.get(name);
      if (one !== undefined) this.pair([one], [part], (a, b) => a.kind === b.kind, checkerOfOld, checker);
    }
  }

  /** What was lowered is in the program: the functions of the texts that no longer run are forgotten. */
  settle(gone: readonly ts.SourceFile[]): void {
    for (const node of [...this.numbered.keys()]) if (gone.includes(node.getSourceFile())) this.numbered.delete(node);
    for (const [node, its] of this.lowered) this.numbered.set(node, its);
    this.begin();
  }

  private pair(old: readonly ts.Node[], now: readonly ts.Node[], fit: (a: ts.Node, b: ts.Node) => boolean, checkerOfOld: ts.TypeChecker, checker: ts.TypeChecker): void {
    const pairs: Array<readonly [ts.Node, ts.Node]> = [];
    const between = (oldFrom: number, oldTo: number, from: number, to: number): void => {
      // What is between two that did not change is taken by its place, when there are as many as before.
      if (oldTo - oldFrom !== to - from) return;
      for (let i = 0; i < to - from; i++) {
        const a = old[oldFrom + i], b = now[from + i];
        if (a !== undefined && b !== undefined && fit(a, b)) pairs.push([a, b]);
      }
    };
    let oldFrom = 0, from = 0;
    now.forEach((node, at) => {
      const text = node.getText(), same = old.findIndex((one, i) => i >= oldFrom && one.kind === node.kind && one.getText() === text);
      if (same < 0) return;
      between(oldFrom, same, from, at);
      const one = old[same];
      if (one !== undefined) pairs.push([one, node]);
      oldFrom = same + 1;
      from = at + 1;
    });
    between(oldFrom, old.length, from, now.length);
    for (const [a, b] of pairs) {
      if (this.numbered.has(a) && surroundings(a, checkerOfOld) === surroundings(b, checker)) this.matched.set(b, a);
      this.pair(placesIn(a), placesIn(b), (x, y) => x.kind === y.kind, checkerOfOld, checker);
    }
  }
}
