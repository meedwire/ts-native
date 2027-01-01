/**
 * `JsonReader<T>` of `native:json`: how a function that reads JSON for its caller gets the form of the caller's `T`, which does not exist while the
 * program runs. The function takes the reader as an optional last parameter; where a call or a `new` leaves it out, the compiler puts the one of that call's `T`
 * (`resolve-pass.ts`), and `strict/native-strong.ts` refuses the call whose `T` is still open or has a part that cannot be read.
 */
import ts from "typescript";

/** What a call leaves for the compiler to put: the place of the argument and the `T` it reads. */
export interface MissingReader {
  readonly index: number;
  readonly type: ts.Type;
}

function isDeclaredInNativeJson(declaration: ts.Declaration | undefined): boolean {
  const module = declaration?.parent?.parent;
  return module !== undefined && ts.isModuleDeclaration(module) && ts.isStringLiteral(module.name) && module.name.text === "native:json";
}

/** The `T` of a `JsonReader<T>`, `undefined` beside it or not; null for another type. */
function readType(checker: ts.TypeChecker, type: ts.Type): ts.Type | null {
  const reader = checker.getNonNullableType(type), symbol = reader.getSymbol();
  if (symbol?.name !== "JsonReader" || !isDeclaredInNativeJson(symbol.declarations?.[0])) return null;
  return checker.getTypeArguments(reader as ts.TypeReference)[0] ?? null;
}

/** Whether one of the sources asks for `JsonReader` or `jsonReader`: without it no call has a reader to put. */
export function namesJsonReader(sources: readonly ts.SourceFile[]): boolean {
  return sources.some((source) => source.statements.some((one) => ts.isImportDeclaration(one) && ts.isStringLiteral(one.moduleSpecifier) && one.moduleSpecifier.text === "native:json" &&
    one.importClause?.namedBindings !== undefined && ts.isNamedImports(one.importClause.namedBindings) &&
    one.importClause.namedBindings.elements.some((entry) => (entry.propertyName ?? entry.name).text.toLowerCase() === "jsonreader")));
}

/** The reader that `call` leaves out, or null. A spread argument hides how many there are: the index is then -1. */
export function missingReader(checker: ts.TypeChecker, call: ts.CallExpression | ts.NewExpression): MissingReader | null {
  const parameters = checker.getResolvedSignature(call)?.getParameters() ?? [];
  const last = parameters[parameters.length - 1];
  if (last === undefined) return null;
  const type = readType(checker, checker.getTypeOfSymbolAtLocation(last, call));
  if (type === null) return null;
  const index = parameters.length - 1, given = call.arguments ?? [];
  if (given.some(ts.isSpreadElement)) return { index: -1, type };
  const written = given[index];
  if (written !== undefined && (checker.getTypeAtLocation(written).flags & ts.TypeFlags.Undefined) === 0) return null;
  return { index, type };
}

/** A `T` that says nothing of the text: what was read is given as it came. */
export function readsAnything(type: ts.Type): boolean {
  return (type.flags & ts.TypeFlags.Unknown) !== 0;
}

/** A `T` without a value (`void`): the text is not read. */
export function readsNothing(type: ts.Type): boolean {
  return (type.flags & (ts.TypeFlags.VoidLike | ts.TypeFlags.Never)) !== 0;
}

/** Whether a type parameter is still in `type`: the function that has it knows no form to read. */
export function isOpenType(checker: ts.TypeChecker, type: ts.Type, seen = new Set<ts.Type>()): boolean {
  if (seen.has(type)) return false;
  seen.add(type);
  if ((type.flags & (ts.TypeFlags.TypeParameter | ts.TypeFlags.Instantiable)) !== 0) return true;
  if (type.isUnionOrIntersection()) return type.types.some((part) => isOpenType(checker, part, seen));
  if ((type.flags & ts.TypeFlags.Object) === 0) return false;
  if (checker.isArrayType(type) || checker.isTupleType(type)) return checker.getTypeArguments(type as ts.TypeReference).some((part) => isOpenType(checker, part, seen));
  const open = checker.getIndexTypeOfType(type, ts.IndexKind.String);
  return (open !== undefined && isOpenType(checker, open, seen)) || type.getProperties().some((one) => isOpenType(checker, checker.getTypeOfSymbol(one), seen));
}
