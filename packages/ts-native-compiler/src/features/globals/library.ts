/**
 * The pieces of the standard library with a runtime file of their own: which of them the sources use. A program that uses none carries none.
 */
import ts from "typescript";
import { errorCause, ownPropertyQuestion, readTypeOf } from "../../parser/lower.ts";
import { typeIsString } from "../../parser/string-iterable.ts";
import { builtinErrorIndex } from "../ts/catalog.ts";
import { isStructuredClone } from "./structured-clone.ts";
import { isObjectPrototypeValue } from "./object-forms.ts";
import type { LibraryRuntime } from "../../runtime/capability-types.ts";

interface LibraryPiece {
  /** A word that has to be in the source: a file without it is not walked. */
  word: RegExp;
  uses: (node: ts.Node, checker: ts.TypeChecker) => boolean;
}

/** `Object.<name>(...)` */
function callsObject(node: ts.Node, name: string): boolean {
  return ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name &&
    ts.isIdentifier(node.expression.expression) && node.expression.expression.text === "Object";
}

/** `text.concat(...parts)`, by the proof of its lowering (parser/lower.ts); without a spread it is `+`. */
function isStringConcatSpread(node: ts.Node, checker: ts.TypeChecker): boolean {
  return ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "concat" &&
    node.arguments.some(ts.isSpreadElement) && typeIsString(readTypeOf(node.expression.expression, checker));
}

const PIECES: Record<LibraryRuntime, LibraryPiece> = {
  clone: { word: /\bstructuredClone\b/, uses: isStructuredClone },
  "error-cause": {
    word: /\bcause\b/,
    uses: (node) => (ts.isNewExpression(node) || ts.isCallExpression(node)) && ts.isIdentifier(node.expression) && builtinErrorIndex(node.expression.text) >= 0 &&
      errorCause(node.expression.text, node.arguments ?? []) !== null,
  },
  frozen: { word: /\bfreeze\b/, uses: (node) => callsObject(node, "freeze") },
  "own-property": {
    word: /\bhasOwn(Property)?\b/,
    uses: (node, checker) => callsObject(node, "hasOwn") || ts.isCallExpression(node) && ownPropertyQuestion(node, checker) !== null,
  },
  prototype: {
    word: /\b(create|getPrototypeOf|setPrototypeOf)\b|\bObject\.prototype\b/,
    uses: (node, checker) => ["create", "getPrototypeOf", "setPrototypeOf"].some((name) => callsObject(node, name)) || isObjectPrototypeValue(node, checker),
  },
  "string-concat": { word: /\bconcat\b/, uses: isStringConcatSpread },
  "group-by": { word: /\bgroupBy\b/, uses: (node) => callsObject(node, "groupBy") },
};

export function libraryRuntimes(sources: readonly ts.SourceFile[], checkerOf: (source: ts.SourceFile) => ts.TypeChecker | undefined): LibraryRuntime[] {
  const found: LibraryRuntime[] = [];
  for (const [name, piece] of Object.entries(PIECES) as [LibraryRuntime, LibraryPiece][]) {
    const used = sources.some((source) => {
      const checker = checkerOf(source);
      if (source.isDeclarationFile || checker === undefined || !piece.word.test(source.text)) return false;
      const visit = (node: ts.Node): boolean => piece.uses(node, checker) || (ts.forEachChild(node, (child) => visit(child) ? true : undefined) ?? false);
      return visit(source);
    });
    if (used) found.push(name);
  }
  return found.sort();
}
