/**
 * native:globals feature orchestrator: the global conversion and number
 * functions (`Number()`, `parseInt`, `parseFloat`, `isNaN`, `isFinite`,
 * `Number.*`, `Math.abs/round/trunc/sign/sqrt/log/exp/log2/log10/pow` and the
 * `**` operator). Lowering rewrites each call into
 * its runtime function (`runtime/index.ts`), woven only when a source names one.
 */
import ts from "typescript";
import { GLOBAL_FUNCTION_VALUES, isGlobalFunctionValuePosition, isLibErrorToString, isObjectPrototypeMember } from "../../parser/lower.ts";
import { resolve } from "path";
import type { LibraryRuntime, NativeGlobalsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { typeIsString } from "../../parser/string-iterable.ts";
import type { FeatureModule } from "../contracts.ts";
import { libraryRuntimes } from "./library.ts";

interface GlobalsBindings {
  /** The pieces of the library with a runtime of their own (library.ts). */
  library: LibraryRuntime[];
  used: boolean;
  /** A source turns a value of object type into text (sourceConvertsObjectsToText). */
  valueText: boolean;
  /** A source calls toString(radix)/toFixed/toPrecision/toExponential (by name; lowering checks the type). */
  numberMethods: boolean;
  /** A source calls Math.sin/cos/tan/... (MATH_ANGLES). */
  mathAngles: boolean;
  /** A source calls Math.sinh/expm1/fround/... (MATH_HYPERBOLIC). */
  mathHyperbolic: boolean;
  /** A program source can produce a double and one turns values into text (sourceMayProduceDoubles/sourceMayConvertNumbers). */
  mayProduceDoubles: boolean;
}

const GLOBAL_FUNCTIONS = new Set([
  "Number", "parseInt", "parseFloat", "isNaN", "isFinite",
  "encodeURIComponent", "encodeURI", "decodeURIComponent", "decodeURI", "Symbol",
]);
const MATH_FUNCTIONS = new Set(["abs", "round", "trunc", "sign", "sqrt", "log", "exp", "log2", "log10", "pow", "random"]);
/** The functions of runtime/math.ts, woven apart. */
const MATH_ANGLES = new Set(["sin", "cos", "tan", "asin", "acos", "atan", "atan2", "cbrt", "hypot", "imul", "clz32"]);
/** The functions of runtime/math-hyperbolic.ts, woven apart. */
const MATH_HYPERBOLIC = new Set(["sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "expm1", "log1p", "fround"]);
const NUMBER_STATICS = new Set(["isNaN", "isFinite", "isInteger", "isSafeInteger", "parseInt", "parseFloat"]);
const OBJECT_STATICS = new Set(["keys", "values", "entries", "assign", "hasOwn", "fromEntries", "is"]);
const STRING_STATICS = new Set(["fromCharCode", "fromCodePoint"]);

/**
 * `+x` / `-x` of an operand whose type is not number-like: lowering turns it
 * into __ntsc_to_number (ToNumber), so the runtime is woven.
 */
export function sourceConvertsToNumber(sourceFile: ts.SourceFile, checker: ts.TypeChecker): boolean {
  let found = false;
  const numberLike = (type: ts.Type): boolean => (type.getFlags() & ts.TypeFlags.NumberLike) !== 0 ||
    (type.isUnion() && type.types.every((member) => (member.getFlags() & ts.TypeFlags.NumberLike) !== 0));
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (
      ts.isPrefixUnaryExpression(node) &&
      (node.operator === ts.SyntaxKind.PlusToken || node.operator === ts.SyntaxKind.MinusToken) &&
      !numberLike(checker.getTypeAtLocation(node.operand))
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** A call of one of the global functions the runtime implements (by name; the runtime is small). */
export function sourceUsesGlobals(sourceFile: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    // `a ** b` and `a **= b` run Number::exponentiate of the runtime.
    if (ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken ||
      node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskEqualsToken)) {
      found = true;
      return;
    }
    // `for (k in v)` walks the own keys with __ntsc_object_for_in_keys; `{ ...x }` and `{ a, ...rest }` copy them.
    if (ts.isForInStatement(node) || ts.isSpreadAssignment(node) || (ts.isBindingElement(node) && node.dotDotDotToken !== undefined && ts.isObjectBindingPattern(node.parent))) {
      found = true;
      return;
    }
    // A global function read as a value (`xs.map(Number)`) is its runtime function.
    if (ts.isIdentifier(node) && Object.prototype.hasOwnProperty.call(GLOBAL_FUNCTION_VALUES, node.text) && isGlobalFunctionValuePosition(node)) {
      found = true;
      return;
    }
    // `new AggregateError(...)` fills `errors` with __ntsc_aggregate_error_init.
    if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && ts.isIdentifier(node.expression) && node.expression.text === "AggregateError") {
      found = true;
      return;
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && GLOBAL_FUNCTIONS.has(callee.text)) found = true;
      // `fn.bind(...)` (by name: weaving a little extra for another `bind` is harmless).
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === "bind") found = true;
      if (ts.isPropertyAccessExpression(callee) && (callee.name.text === "hasOwnProperty" || isObjectPrototypeMember(callee.expression, "hasOwnProperty"))) found = true;
      if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
        if (callee.expression.text === "Math" && (MATH_FUNCTIONS.has(callee.name.text) || MATH_ANGLES.has(callee.name.text) || MATH_HYPERBOLIC.has(callee.name.text))) found = true;
        if (callee.expression.text === "Number" && NUMBER_STATICS.has(callee.name.text)) found = true;
        if (callee.expression.text === "Symbol" && (callee.name.text === "for" || callee.name.text === "keyFor")) found = true;
        if (callee.expression.text === "Object" && OBJECT_STATICS.has(callee.name.text)) found = true;
        if (callee.expression.text === "String" && STRING_STATICS.has(callee.name.text)) found = true;
      }
      if (found) return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** A call of a function of a `Math` runtime that is woven apart. */
function sourceCallsMath(sourceFile: ts.SourceFile, names: ReadonlySet<string>): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "Math" && names.has(node.expression.name.text)) found = true;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}
const callsMathAngles = (source: ts.SourceFile): boolean => sourceCallsMath(source, MATH_ANGLES);
const callsMathHyperbolic = (source: ts.SourceFile): boolean => sourceCallsMath(source, MATH_HYPERBOLIC);

const DOUBLE_SOURCES = new Set([
  "parseFloat", "Number", "performance", "Date", "uptime", "hrtime", "Float32Array", "Float64Array", "DataView",
  "getFloat32", "getFloat64", "readFloatLE", "readFloatBE", "readDoubleLE", "readDoubleBE", "toFixed", "toPrecision",
]);

const COMPARISONS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken,
]);

/**
 * Whether a source can produce a double for a number-to-string conversion: a
 * fractional or exponent literal, a division, `**`, Math, parsing, JSON, clocks
 * or float views. Number::toString of the runtime (number-format.ts) is woven
 * only then; a program of integers keeps the core's conversion, which is exact
 * below 10^15. A division that is compared where it is written (`1 / a === 1 / b`,
 * which tells 0 from -0) gives a boolean, and its value goes nowhere else.
 */
export function sourceMayProduceDoubles(sourceFile: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isNumericLiteral(node)) {
      const text = node.getText(sourceFile);
      const value = Number(text.replaceAll("_", ""));
      if (/[.eE]/.test(text) && !/^0[xXbBoO]/.test(text) || !Number.isSafeInteger(value) || Math.abs(value) >= 1e15) found = true;
    } else if (ts.isBinaryExpression(node)) {
      const kind = node.operatorToken.kind;
      if (COMPARISONS.has(kind)) {
        for (const side of [node.left, node.right]) {
          const value = ts.skipParentheses(side);
          if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.SlashToken) ts.forEachChild(value, visit);
          else visit(side);
        }
        return;
      }
      if (kind === ts.SyntaxKind.SlashToken || kind === ts.SyntaxKind.SlashEqualsToken ||
        kind === ts.SyntaxKind.AsteriskAsteriskToken || kind === ts.SyntaxKind.AsteriskAsteriskEqualsToken) found = true;
    } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      if (node.expression.text === "Math" || node.expression.text === "JSON" && node.name.text === "parse") found = true;
    } else if (ts.isIdentifier(node) && DOUBLE_SOURCES.has(node.text)) {
      found = true;
    }
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** A type that is (or may be) an object: what ToPrimitive applies to. */
function typeMayBeObject(type: ts.Type): boolean {
  const flags = type.getFlags();
  // A symbol is an object of the globals runtime here (its toString gives "Symbol(...)", §226).
  if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Object | ts.TypeFlags.NonPrimitive | ts.TypeFlags.TypeParameter |
    ts.TypeFlags.ESSymbolLike)) return true;
  if (type.isUnion() || type.isIntersection()) return type.types.some(typeMayBeObject);
  return false;
}

/** A list whose join prints an object by its toString. A list inside a list prints through its own join. */
function listHoldsObjects(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (type.isUnion()) return type.types.some((member) => listHoldsObjects(member, checker));
  if (!checker.isArrayType(type) && !checker.isTupleType(type)) return false;
  const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
  if (!element) return false;
  const members = element.isUnion() ? element.types : [element];
  return members.some((member) =>
    checker.isArrayType(member) || checker.isTupleType(member) ? listHoldsObjects(member, checker) : typeMayBeObject(member));
}

/**
 * Whether a source turns a value of object type into text: `+` with a string
 * side, a template span or String(x) whose operand may be an object, and the
 * join or toString of a list of objects.
 */
export function sourceConvertsObjectsToText(sourceFile: ts.SourceFile, checker: ts.TypeChecker | undefined): boolean {
  if (!checker) return false;
  let found = false;
  const isStringType = (node: ts.Expression): boolean => typeIsString(checker.getTypeAtLocation(node));
  const mayBeObject = (node: ts.Expression): boolean => typeMayBeObject(checker.getTypeAtLocation(node));
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.PlusToken || node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken)) {
      if (isStringType(node.left) && mayBeObject(node.right) || isStringType(node.right) && mayBeObject(node.left)) found = true;
    } else if (ts.isTemplateSpan(node)) {
      if (mayBeObject(node.expression)) found = true;
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "String" &&
      node.arguments.length === 1 && mayBeObject(node.arguments[0]!)) {
      found = true;
    } else if (ts.isPropertyAccessExpression(node) && node.name.text === "toString" && isLibErrorToString(node, checker)) {
      found = true;
    } else if (ts.isPropertyAccessExpression(node) && (node.name.text === "join" || node.name.text === "toString") &&
      listHoldsObjects(checker.getTypeAtLocation(node.expression), checker)) {
      found = true;
    }
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

const NUMBER_METHODS = new Set(["toFixed", "toPrecision", "toExponential"]);

/** A call of toFixed/toPrecision/toExponential, or toString with a radix. */
export function sourceCallsNumberMethods(sourceFile: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      if (NUMBER_METHODS.has(name) || name === "toString" && node.arguments.length > 0) found = true;
    }
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

const VALUE_FORMATTING_MODULES = new Set(["native:assert", "native:test", "native:util"]);
const STRING_CONVERSION_METHODS = new Set(["toString", "join", "toFixed", "toPrecision", "toExponential"]);

/**
 * Whether a source turns values into text: a template, console.*, `+` with a
 * string operand, String(), toString/join/toFixed, JSON.stringify, or a module
 * whose runtime formats values (assertion messages).
 */
export function sourceMayConvertNumbers(sourceFile: ts.SourceFile): boolean {
  let found = false;
  const isStringy = (node: ts.Expression): boolean =>
    ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node);
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isTemplateExpression(node)) found = true;
    else if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) &&
      VALUE_FORMATTING_MODULES.has(node.moduleSpecifier.text)) found = true;
    else if (ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.PlusToken || node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) &&
      (isStringy(node.left) || isStringy(node.right))) found = true;
    else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && callee.text === "String") found = true;
      else if (ts.isPropertyAccessExpression(callee)) {
        if (ts.isIdentifier(callee.expression) && callee.expression.text === "console") found = true;
        else if (ts.isIdentifier(callee.expression) && callee.expression.text === "JSON" && callee.name.text === "stringify") found = true;
        else if (STRING_CONVERSION_METHODS.has(callee.name.text)) found = true;
      }
    }
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

export const nativeGlobalsFeature: FeatureModule<GlobalsBindings, NativeGlobalsRuntimeCapabilities> = {
  id: "native:globals",
  collectBindings(program: ts.Program): GlobalsBindings {
    const sources = program.getSourceFiles().filter((source) => !source.isDeclarationFile);
    return {
      library: libraryRuntimes(sources, () => program.getTypeChecker()),
      used: sources.some(sourceUsesGlobals) || sources.some((source) => sourceConvertsToNumber(source, program.getTypeChecker())),
      numberMethods: sources.some(sourceCallsNumberMethods),
      mathAngles: sources.some(callsMathAngles),
      mathHyperbolic: sources.some(callsMathHyperbolic),
      valueText: sources.some((source) => sourceConvertsObjectsToText(source, program.getTypeChecker())),
      mayProduceDoubles: sources.some(sourceMayProduceDoubles) && sources.some(sourceMayConvertNumbers),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.used) params.manifest.nativeGlobals.used = true;
    params.manifest.nativeGlobals.library = params.bindings.library;
    if (params.bindings.numberMethods) params.manifest.nativeGlobals.numberMethods = true;
    if (params.bindings.mathAngles) params.manifest.nativeGlobals.mathAngles = true;
    if (params.bindings.mathHyperbolic) params.manifest.nativeGlobals.mathHyperbolic = true;
    if (params.bindings.valueText) params.manifest.nativeGlobals.valueText = true;
    // index.ts keeps it only for executables.
    if (params.bindings.mayProduceDoubles) params.manifest.nativeGlobals.numberFormat = true;
  },
  collectRuntimeCapabilitiesFromRuntimeSources(params): void {
    if (params.orderedSources.some(sourceUsesGlobals)) params.manifest.nativeGlobals.used = true;
    for (const source of params.orderedSources) {
      const checker = params.checkerByFile.get(source.fileName);
      if (checker && sourceConvertsToNumber(source, checker)) {
        params.manifest.nativeGlobals.used = true;
        break;
      }
    }
    const { library } = params.manifest.nativeGlobals, asked = libraryRuntimes(params.orderedSources, (source) => params.checkerByFile.get(source.fileName));
    if (asked.some((one) => !library.includes(one))) params.manifest.nativeGlobals.library = [...new Set([...library, ...asked])].sort();
    if (params.orderedSources.some(sourceCallsNumberMethods)) params.manifest.nativeGlobals.numberMethods = true;
    if (params.orderedSources.some(callsMathAngles)) params.manifest.nativeGlobals.mathAngles = true;
    if (params.orderedSources.some(callsMathHyperbolic)) params.manifest.nativeGlobals.mathHyperbolic = true;
    // valueText follows the program only: a runtime converts values of known types
    // (weaving it for the string runtime's own conversions put helpers into every program).
  },
  runtimeCapabilitiesFromManifest(params): NativeGlobalsRuntimeCapabilities {
    return params.manifest.nativeGlobals;
  },
  runtimeModules(params) {
    const modules = [];
    if (params.capabilities.used) modules.push({ entryPath: resolve(import.meta.dir, "runtime/index.ts") });
    if (params.capabilities.valueText) modules.push({ entryPath: resolve(import.meta.dir, "runtime/value-text.ts") });
    if (params.capabilities.mathAngles) modules.push({ entryPath: resolve(import.meta.dir, "runtime/math.ts") });
    if (params.capabilities.mathHyperbolic) modules.push({ entryPath: resolve(import.meta.dir, "runtime/math-hyperbolic.ts") });
    for (const runtime of params.capabilities.library) modules.push({ entryPath: resolve(import.meta.dir, `runtime/${runtime}.ts`) });
    // number-methods.ts imports number-format.ts: one entry weaves both.
    if (params.capabilities.numberMethods) modules.push({ entryPath: resolve(import.meta.dir, "runtime/number-methods.ts") });
    else if (params.capabilities.numberFormat) modules.push({ entryPath: resolve(import.meta.dir, "runtime/number-format.ts") });
    return modules;
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
