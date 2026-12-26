/** What the entry of a program shows to Swift and to Kotlin: its exported functions, and the ones that it registers with `abi.c`. */
import ts from "typescript";
import { nativeAbiFunctionKey } from "../ffi/abi-annotation.ts";

/** The words of the program for a number that C holds in one way: every other number is a `number`. */
export const NUMBERS = ["f64", "f32", "i32", "u32"] as const;
export type NumberKind = typeof NUMBERS[number];
export type Shape = { kind: "number"; as: NumberKind } | { kind: "boolean" } | { kind: "text" } | { kind: "bytes" } | { kind: "numbers" } | { kind: "texts" };
/** `nothing` is what stands for no value, in a type that has one. */
export interface Crossing { shape: Shape; nothing: "null" | "undefined" | undefined }
export interface ExportedFunction {
  name: string;
  params: { name: string; type: Crossing; isOptional: boolean }[];
  /** `undefined` for `void`. */
  answer: Crossing | undefined;
  /** It says `@throws`: whoever calls it handles its errors. */
  throws: boolean;
  doc: string;
}
/** What has no form in the other language, and why: whoever tries to use it there reads this. */
export interface MissingExport { name: string; why: string; isFunction: boolean }
/** A function of C: its types are the words of `native:ffi`. */
export interface CExport { name: string; params: { name: string; type: string }[]; answer: string }
export interface ProgramExports { functions: ExportedFunction[]; missing: MissingExport[]; c: CExport[] }

function numberKind(node: ts.TypeNode | undefined): NumberKind {
  const written = node?.getText();
  return NUMBERS.find((one) => one === written) ?? "f64";
}

function crossing(checker: ts.TypeChecker, type: ts.Type, node: ts.TypeNode | undefined): Crossing | null {
  const parts = type.isUnion() ? type.types : [type];
  const none = parts.filter((one) => (one.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0);
  const nothing = none.length === 0 ? undefined : none.some((one) => (one.flags & ts.TypeFlags.Undefined) !== 0) ? "undefined" : "null";
  const known = parts.filter((one) => !none.includes(one)), [first] = known;
  if (first === undefined) return null;
  const every = (flag: ts.TypeFlags): boolean => known.every((one) => (one.flags & flag) !== 0);
  const written = node !== undefined && ts.isUnionTypeNode(node) ? node.types.find((one) => numberKind(one) !== "f64") ?? node : node;
  // A union of literals is not any number or any text: the other language could give one that is not in it.
  if (known.length === 1 && every(ts.TypeFlags.Number)) return { shape: { kind: "number", as: numberKind(written) }, nothing };
  if (known.length === 1 && every(ts.TypeFlags.String)) return { shape: { kind: "text" }, nothing };
  if (known.length === 2 && every(ts.TypeFlags.BooleanLiteral)) return { shape: { kind: "boolean" }, nothing };
  if (known.length !== 1) return null;
  if (first.symbol?.name === "Uint8Array") return { shape: { kind: "bytes" }, nothing };
  if (!checker.isArrayType(first)) return null;
  const item = checker.getTypeArguments(first as ts.TypeReference)[0];
  if (item !== undefined && (item.flags & ts.TypeFlags.Number) !== 0) return { shape: { kind: "numbers" }, nothing };
  return item !== undefined && (item.flags & ts.TypeFlags.String) !== 0 ? { shape: { kind: "texts" }, nothing } : null;
}

function readFunction(checker: ts.TypeChecker, name: string, declaration: ts.FunctionDeclaration): ExportedFunction | MissingExport {
  const missing = (why: string): MissingExport => ({ name, why, isFunction: true });
  const signature = checker.getSignatureFromDeclaration(declaration);
  if (signature === undefined) return missing("it has no signature");
  if (declaration.typeParameters !== undefined) return missing("it is generic");
  const params: ExportedFunction["params"] = [];
  for (const param of declaration.parameters) {
    if (!ts.isIdentifier(param.name)) return missing(`the parameter ${params.length + 1} is taken apart: give it a name`);
    if (param.dotDotDotToken !== undefined) return missing(`the parameter ${param.name.text} takes any number of values: make it a list`);
    const type = checker.getTypeAtLocation(param), found = crossing(checker, type, param.type);
    if (found === null) return missing(`the parameter ${param.name.text} is a ${checker.typeToString(type)}, which has no form outside of the program`);
    const isOptional = param.questionToken !== undefined || param.initializer !== undefined;
    params.push({ name: param.name.text, type: isOptional ? { ...found, nothing: "undefined" } : found, isOptional });
  }
  const answer = signature.getReturnType();
  const isVoid = (answer.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined | ts.TypeFlags.Never)) !== 0;
  const found = isVoid ? undefined : crossing(checker, answer, declaration.type);
  if (found === null) return missing(`it answers a ${checker.typeToString(answer)}, which has no form outside of the program`);
  const symbol = checker.getSymbolAtLocation(declaration.name ?? declaration);
  return {
    name, params, answer: found, throws: ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === "throws"),
    doc: ts.displayPartsToString(symbol?.getDocumentationComment(checker)),
  };
}

/** `registered` are the functions that go to C by name, of the files `own`: the entry and the ones written for it. */
export function readExports(program: ts.Program, entry: ts.SourceFile, own: readonly ts.SourceFile[], registered: ReadonlySet<string>): ProgramExports {
  const checker = program.getTypeChecker(), module = checker.getSymbolAtLocation(entry), functions: ExportedFunction[] = [], missing: MissingExport[] = [];
  for (const symbol of module === undefined ? [] : checker.getExportsOfModule(module)) {
    const target = (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol, declaration = target.valueDeclaration;
    // A default export has no name to be called by, and a type is not a value.
    if (symbol.name === "default" || declaration === undefined) continue;
    if (!ts.isFunctionDeclaration(declaration)) {
      missing.push({ name: symbol.name, why: "only functions go out of the program: export one that answers it", isFunction: false });
      continue;
    }
    if (registered.has(nativeAbiFunctionKey(declaration))) continue;
    const read = readFunction(checker, symbol.name, declaration);
    if ("why" in read) missing.push(read);
    else functions.push(read);
  }
  const c = own.flatMap((source) => source.statements.filter(ts.isFunctionDeclaration)).filter((one) => registered.has(nativeAbiFunctionKey(one))).map((one): CExport => ({
    name: one.name?.text ?? "",
    params: one.parameters.map((param) => ({ name: param.name.getText(), type: param.type?.getText() ?? "number" })),
    answer: one.type?.getText() ?? "void",
  }));
  return { functions, missing, c };
}
