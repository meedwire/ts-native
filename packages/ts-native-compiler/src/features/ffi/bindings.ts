/**
 * Binding discovery and validation for `native:ffi`.
 */
import ts from "typescript";
import type {
  IRFfiBinding,
  IRFfiType,
  IRRawJniAbiKind,
  IRTypeHint,
} from "../../ir/nodes.ts";
import { resolveJniTableEntry } from "./jni-table.ts";

const SUPPORTED_LIBRARY_NAMES = new Set([
  "android",
  "c",
  "dl",
  "EGL",
  "GLES",
  "GLESv2",
  "GLESv3",
  "jvm",
  "log",
  "m",
]);
/**
 * Nome de biblioteca de SISTEMA (uma DLL do Windows: `kernel32`, `d3d12`,
 * `vulkan-1`...). Nao ha lista no compilador: qualquer nome sintaticamente
 * seguro e aceito aqui e resolvido pela ligacao do alvo (so `windows`, ver
 * `collectSystemLibraryImports` e a validacao em `features/ffi/index.ts`). Sufixo
 * `.dll` opcional; a que mora num `.drv` (`winspool.drv`, a fila de impressao) leva
 * a extensao, na chave tambem; a chave e minuscula porque o Windows nao distingue caixa.
 */
const SYSTEM_LIBRARY_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}(?:\.(?:dll|drv))?$/i;

export function normalizeSystemLibraryName(name: string): string | null {
  if (!SYSTEM_LIBRARY_NAME.test(name)) return null;
  return name.replace(/\.dll$/i, "").toLowerCase();
}

// `jni`/`jvm`: catalogo canonico (simbolo -> slot). `vtable`: o slot e um literal
// declarado em `.fn<T>(slot)` (metodo COM ou funcao virtual C++ de heranca simples):
// o receptor aponta para um objeto cujo primeiro campo e a tabela de ponteiros.
const SUPPORTED_TABLE_NAMES = new Set(["jni", "jvm", "vtable"]);
const INTEGER_TYPE_NAMES = new Set([
  "usize",
  "isize",
  "u8",
  "u16",
  "u32",
  "i8",
  "i16",
  "i32",
]);
const FLOAT_TYPE_NAMES = new Set(["f32", "f64"]);
const SIGNED_64_TYPE_NAMES = new Set(["i64", "jlong"]);
const UNSIGNED_64_TYPE_NAMES = new Set(["u64"]);
const RAW_JNI_BOOLEAN_TYPE_NAMES = new Set(["JBoolean", "jboolean", "Boolean"]);
const RAW_JNI_INTEGER_TYPE_NAMES = new Set([
  "JInt",
  "jint",
  "JSize",
  "jsize",
  "Number",
]);
const RAW_JNI_LONG_TYPE_NAMES = new Set(["JLong", "jlong", "i64", "u64"]);
const RAW_JNI_FLOAT_TYPE_NAMES = new Set(["JFloat", "jfloat", "f32"]);
const RAW_JNI_DOUBLE_TYPE_NAMES = new Set(["JDouble", "jdouble", "f64"]);
const RAW_JNI_STRING_TYPE_NAMES = new Set(["jstring", "StringRef", "String"]);
const RAW_JNI_OPAQUE_TYPE_NAMES = new Set([
  "JNIEnv",
  "Env",
  "Vm",
  "jobject",
  "ObjectRef",
  "jclass",
  "ClassRef",
  "ThrowableRef",
  "MethodHandle",
  "StaticMethodHandle",
  "FieldHandle",
  "StaticFieldHandle",
  "Local",
  "Global",
  "WeakGlobal",
  "opaque",
  "ptr",
  "voidptr",
]);
const DIRECT_POINTER_TYPE_NAMES = new Set([
  "JNIEnv",
  "Env",
  "Vm",
  "JavaVM",
  "jobject",
  "jclass",
  "jstring",
  "jarray",
  "jobjectArray",
  "jbyteArray",
  "jshortArray",
  "jcharArray",
  "jintArray",
  "jlongArray",
  "jfloatArray",
  "jdoubleArray",
  "jbooleanArray",
  "jmethodID",
  "jfieldID",
  "AAssetManager",
  "ANativeWindow",
  "EGLDisplay",
  "EGLSurface",
  "EGLContext",
  "EGLConfig",
  "EGLNativeWindowType",
  "EGLNativeDisplayType",
]);
const DIRECT_BOOL_TYPE_NAMES = new Set([
  "jboolean",
  "JBoolean",
  "GLboolean",
  "EGLBoolean",
]);
const DIRECT_INT_TYPE_NAMES = new Set([
  "jbyte",
  "jshort",
  "jchar",
  "jint",
  "jsize",
  "JInt",
  "JSize",
  "GLenum",
  "GLuint",
  "GLint",
  "GLsizei",
  "GLbitfield",
  "EGLenum",
  "EGLint",
]);
const DIRECT_I64_TYPE_NAMES = new Set([
  "jlong",
  "JLong",
  "GLintptr",
  "GLsizeiptr",
]);
const DIRECT_F32_TYPE_NAMES = new Set(["jfloat", "JFloat", "GLfloat"]);
const DIRECT_F64_TYPE_NAMES = new Set(["jdouble", "JDouble"]);
const RAW_JNI_ARRAY_TYPE_NAMES = new Map<string, IRRawJniAbiKind>([
  ["JArray", "jarray"],
  ["jarray", "jarray"],
  ["JBooleanArray", "jbooleanArray"],
  ["jbooleanArray", "jbooleanArray"],
  ["JIntArray", "jintArray"],
  ["jintArray", "jintArray"],
  ["JLongArray", "jlongArray"],
  ["jlongArray", "jlongArray"],
  ["JFloatArray", "jfloatArray"],
  ["jfloatArray", "jfloatArray"],
  ["JDoubleArray", "jdoubleArray"],
  ["jdoubleArray", "jdoubleArray"],
  ["JObjectArray", "jobjectArray"],
  ["jobjectArray", "jobjectArray"],
]);

interface SourceLocText {
  file: string;
  line: number;
  column: number;
}

interface FfiLibraryBinding {
  localName: string;
  libraryName: string;
  abi?: string;
}

interface FfiTableBinding {
  localName: string;
  tableName: string;
  receiverIndex: number;
  abi?: string;
}

export interface NativeFfiFunctionBinding {
  localName: string;
  /**
   * Posicao da declaracao (`${arquivo}:${inicio do nome}`), a mesma chave do
   * plano de rename por colisao. Com ela a passada FFI acha o nome que o
   * lowering de fato deu a declaracao.
   */
  declKey?: string;
  emittedName: string;
  params: string[];
  paramHints: IRTypeHint[];
  ffi: IRFfiBinding;
  // Declarado dentro de um modulo `"use raw"`: o wrapper recebe palavras CRUAS dos
  // chamadores raw e marshalla sem inspecionar tag (ver ffi.ts, emitMarshalToRaw).
  rawLane?: boolean;
}

export interface NativeFfiBindings {
  hasNativeFfi: boolean;
  removedDeclNames: Set<string>;
  functionBindings: Map<string, NativeFfiFunctionBinding>;
  /** Declaracoes removidas por posicao (chave de `declKey`) -> nome local. */
  removedDeclKeys: Map<string, string>;
  /**
   * Todos os bindings de funcao por posicao. `functionBindings` e por nome, e
   * dois modulos com o mesmo nome deixam so o ultimo ali; aqui ficam os dois.
   */
  functionBindingsByDeclKey: Map<string, NativeFfiFunctionBinding>;
  errors: string[];
}

function ffiDeclKey(sourceFile: ts.SourceFile, name: ts.Identifier): string {
  return `${sourceFile.fileName}:${name.getStart(sourceFile)}`;
}

function resolveTypeReferenceIdentifier(
  node: ts.TypeReferenceNode,
  checker?: ts.TypeChecker,
): string | null {
  if (!ts.isIdentifier(node.typeName)) return null;
  if (!checker) return node.typeName.text;
  const symbol = getAliasedSymbol(checker, checker.getSymbolAtLocation(node.typeName));
  return symbol?.name ?? node.typeName.text;
}

export function classifyRawJniAbiType(
  node: ts.TypeNode | undefined,
  checker?: ts.TypeChecker,
  seenAliases = new Set<ts.Symbol>(),
): IRRawJniAbiKind {
  if (!node) return "jvoid";

  if (ts.isParenthesizedTypeNode(node)) {
    return classifyRawJniAbiType(node.type, checker, seenAliases);
  }

  if (
    node.kind === ts.SyntaxKind.VoidKeyword ||
    node.kind === ts.SyntaxKind.UndefinedKeyword
  ) {
    return "jvoid";
  }
  if (node.kind === ts.SyntaxKind.BooleanKeyword) {
    return "jboolean";
  }
  if (node.kind === ts.SyntaxKind.NumberKeyword) {
    return "jint";
  }
  if (node.kind === ts.SyntaxKind.BigIntKeyword) {
    return "jlong";
  }
  if (node.kind === ts.SyntaxKind.StringKeyword) {
    return "jstring";
  }
  if (ts.isArrayTypeNode(node) || ts.isTupleTypeNode(node)) {
    return "jarray";
  }

  if (ts.isTypeReferenceNode(node)) {
    const name = resolveTypeReferenceIdentifier(node, checker);
    if (name) {
      if (RAW_JNI_ARRAY_TYPE_NAMES.has(name)) {
        return RAW_JNI_ARRAY_TYPE_NAMES.get(name)!;
      }
      if (RAW_JNI_STRING_TYPE_NAMES.has(name)) {
        return "jstring";
      }
      if (RAW_JNI_BOOLEAN_TYPE_NAMES.has(name)) {
        return "jboolean";
      }
      if (RAW_JNI_INTEGER_TYPE_NAMES.has(name)) {
        return "jint";
      }
      if (RAW_JNI_LONG_TYPE_NAMES.has(name)) {
        return "jlong";
      }
      if (RAW_JNI_FLOAT_TYPE_NAMES.has(name)) {
        return "jfloat";
      }
      if (RAW_JNI_DOUBLE_TYPE_NAMES.has(name)) {
        return "jdouble";
      }
      if (RAW_JNI_OPAQUE_TYPE_NAMES.has(name)) {
        return "jopaque";
      }
    }

    if (checker && ts.isIdentifier(node.typeName)) {
      const symbol = getAliasedSymbol(checker, checker.getSymbolAtLocation(node.typeName));
      const declaration = symbol?.declarations?.[0];
      if (
        symbol &&
        declaration &&
        ts.isTypeAliasDeclaration(declaration) &&
        !seenAliases.has(symbol)
      ) {
        seenAliases.add(symbol);
        return classifyRawJniAbiType(declaration.type, checker, seenAliases);
      }
    }
  }

  return "jopaque";
}

function formatLoc(node: ts.Node): SourceLocText {
  const sourceFile = node.getSourceFile();
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  );
  return {
    file: sourceFile.fileName,
    line: line + 1,
    column: character + 1,
  };
}

function formatError(node: ts.Node, message: string): string {
  const loc = formatLoc(node);
  return `[compile] [native:ffi] ${message} at ${loc.file}:${loc.line}:${loc.column}`;
}

function getAliasedSymbol(
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
): ts.Symbol | undefined {
  if (!symbol) return undefined;
  if (symbol.flags & ts.SymbolFlags.Alias) {
    return checker.getAliasedSymbol(symbol);
  }
  return symbol;
}

function nativeTypeModule(node: ts.Node | undefined): string | undefined {
  let current: ts.Node | undefined = node;
  while (current) {
    if (
      ts.isModuleDeclaration(current) &&
      ts.isStringLiteral(current.name) &&
      (current.name.text === "native:ffi" || current.name.text === "native:jni")
    ) {
      return current.name.text;
    }
    current = current.parent;
  }
  return undefined;
}

export function isNativeFfiDeclaration(node: ts.Node | undefined): boolean {
  return nativeTypeModule(node) === "native:ffi";
}

function parseStringLiteralArg(node: ts.Expression | undefined): string | null {
  if (!node || !ts.isStringLiteralLike(node)) return null;
  return node.text;
}

function parseIntegerLiteral(node: ts.Expression | undefined): number | null {
  if (!node) return null;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  ) {
    return -Number(node.operand.text);
  }
  return null;
}

function parseAbiOption(
  optionsNode: ts.Expression | undefined,
): string | undefined {
  if (!optionsNode || !ts.isObjectLiteralExpression(optionsNode)) return undefined;
  for (const property of optionsNode.properties) {
    if (
      !ts.isPropertyAssignment(property) ||
      !ts.isIdentifier(property.name) ||
      property.name.text !== "abi"
    ) {
      continue;
    }
    return parseStringLiteralArg(property.initializer) ?? undefined;
  }
  return undefined;
}

function parseReceiverOption(node: ts.Expression | undefined): number | null {
  if (!node || !ts.isObjectLiteralExpression(node)) return null;
  for (const property of node.properties) {
    if (
      !ts.isPropertyAssignment(property) ||
      !ts.isIdentifier(property.name) ||
      property.name.text !== "receiver"
    ) {
      continue;
    }
    return parseIntegerLiteral(property.initializer);
  }
  return null;
}

function resolveForeignLocalNames(sourceFile: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt)) continue;
    if (
      !ts.isStringLiteral(stmt.moduleSpecifier) ||
      stmt.moduleSpecifier.text !== "native:ffi"
    ) {
      continue;
    }
    const named = stmt.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) continue;
    for (const element of named.elements) {
      const imported = element.propertyName?.text ?? element.name.text;
      if (imported === "foreign") {
        names.add(element.name.text);
      }
    }
  }
  return names;
}

type ResolvedFactory =
  | { kind: "lib"; libraryName: string; abi?: string }
  | { kind: "table"; tableName: string; receiverIndex: number; abi?: string };

function parseDirectFactoryCall(
  node: ts.Expression,
  foreignNames: ReadonlySet<string>,
  errors: string[],
): ResolvedFactory | null {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) {
    return null;
  }
  const base = node.expression.expression;
  if (!ts.isIdentifier(base) || !foreignNames.has(base.text)) return null;
  const method = node.expression.name.text;
  if (method === "lib") {
    const libraryName = parseStringLiteralArg(node.arguments[0]);
    if (!libraryName) {
      errors.push(formatError(node, "`foreign.lib(name)` exige string literal"));
      return null;
    }
    if (!SUPPORTED_LIBRARY_NAMES.has(libraryName)) {
      // Biblioteca de sistema: o nome canonico (minusculo, sem `.dll`) vira a chave.
      const systemName = normalizeSystemLibraryName(libraryName);
      if (!systemName) {
        errors.push(
          formatError(
            node,
            `nome de biblioteca inválido em foreign.lib: ${libraryName}`,
          ),
        );
        return null;
      }
      return {
        kind: "lib",
        libraryName: systemName,
        abi: parseAbiOption(node.arguments[1]),
      };
    }
    return {
      kind: "lib",
      libraryName,
      abi: parseAbiOption(node.arguments[1]),
    };
  }
  if (method === "table") {
    const tableName = parseStringLiteralArg(node.arguments[0]);
    if (!tableName) {
      errors.push(formatError(node, "`foreign.table(name, options)` exige string literal"));
      return null;
    }
    if (!SUPPORTED_TABLE_NAMES.has(tableName)) {
      errors.push(
        formatError(node, `table lógica não suportada no V1: ${tableName}`),
      );
      return null;
    }
    const receiverIndex = parseReceiverOption(node.arguments[1]);
    if (!Number.isInteger(receiverIndex) || receiverIndex === null || receiverIndex < 0) {
      errors.push(
        formatError(
          node,
          "`foreign.table(...)` exige `receiver` inteiro >= 0",
        ),
      );
      return null;
    }
    return {
      kind: "table",
      tableName,
      receiverIndex,
      abi: parseAbiOption(node.arguments[1]),
    };
  }
  if (method === "struct" || method === "array") {
    errors.push(
      formatError(
        node,
        `\`foreign.${method}(...)\` ainda não está implementado; use ponteiros/handles no V1`,
      ),
    );
    return null;
  }
  return null;
}

function resolveFactoryForExpression(
  node: ts.Expression,
  foreignNames: ReadonlySet<string>,
  libraries: ReadonlyMap<string, FfiLibraryBinding>,
  tables: ReadonlyMap<string, FfiTableBinding>,
  errors: string[],
  fileLibraries?: ReadonlyMap<string, FfiLibraryBinding>,
  fileTables?: ReadonlyMap<string, FfiTableBinding>,
): ResolvedFactory | null {
  if (ts.isIdentifier(node)) {
    // Um `const` de topo do proprio arquivo e exatamente o que o identificador
    // resolve em TS. O mapa global e por nome e guarda so o ULTIMO homonimo:
    // consultado primeiro, um `foreign.table` de outro modulo com receiver
    // diferente viraria o receptor deste.
    const lib = fileLibraries?.get(node.text) ?? (fileTables?.has(node.text) ? undefined : libraries.get(node.text));
    if (lib) {
      return {
        kind: "lib",
        libraryName: lib.libraryName,
        abi: lib.abi,
      };
    }
    const table = fileTables?.get(node.text) ?? (fileLibraries?.has(node.text) ? undefined : tables.get(node.text));
    if (table) {
      return {
        kind: "table",
        tableName: table.tableName,
        receiverIndex: table.receiverIndex,
        abi: table.abi,
      };
    }
  }
  return parseDirectFactoryCall(node, foreignNames, errors);
}

function classifyTypeReference(
  node: ts.TypeReferenceNode,
  checker: ts.TypeChecker,
  seenAliases: Set<ts.Symbol>,
  allowNumeric64Input: boolean,
): IRFfiType | null {
  if (!ts.isIdentifier(node.typeName)) return null;
  const symbol = getAliasedSymbol(checker, checker.getSymbolAtLocation(node.typeName));
  const name = symbol?.name ?? node.typeName.text;

  // Alias de ponteiro declarado pelo PROJETO. Um host pode ter um `type X =
  // string` que, na fronteira FFI, viaja como ponteiro para os bytes. O nome
  // desses aliases e do projeto, nao do compilador — ter o nome de um framework
  // especifico escrito aqui fazia o ts-native saber que ele existe.
  if (isRegisteredFfiPointerTypeAlias(name)) {
    return { kind: "pointer", typeName: name };
  }

  // Project aliases inherit their actual declared type. A local `i64 = number`
  // must never acquire the opaque native i64 representation from its spelling.
  const declaration = symbol?.declarations?.[0];
  if (declaration && ts.isTypeAliasDeclaration(declaration) && !nativeTypeModule(declaration)) {
    if (seenAliases.has(symbol!)) return { kind: "unsupported", typeName: name };
    seenAliases.add(symbol!);
    return classifyFfiType(declaration.type, checker, seenAliases, allowNumeric64Input);
  }
  if (declaration && !nativeTypeModule(declaration)) return null;

  if (name === "ptr") {
    const typeArg = node.typeArguments?.[0];
    if (
      typeArg &&
      ts.isTypeReferenceNode(typeArg) &&
      ts.isIdentifier(typeArg.typeName)
    ) {
      const inner = classifyTypeReference(typeArg, checker, seenAliases, false);
      if (inner?.kind === "integer" && inner.typeName === "u8") {
        return { kind: "pointer", typeName: "ptr<u8>" };
      }
    }
    return { kind: "pointer", typeName: "ptr" };
  }

  if (name === "opaque" || name === "voidptr") {
    return { kind: "pointer", typeName: name };
  }
  if (DIRECT_POINTER_TYPE_NAMES.has(name)) {
    return { kind: "pointer", typeName: name };
  }
  if (DIRECT_BOOL_TYPE_NAMES.has(name)) {
    return { kind: "bool", typeName: name };
  }
  if (DIRECT_INT_TYPE_NAMES.has(name)) {
    return { kind: "integer", typeName: name };
  }
  if (DIRECT_I64_TYPE_NAMES.has(name)) {
    return { kind: "i64", typeName: name };
  }
  if (DIRECT_F32_TYPE_NAMES.has(name)) {
    return { kind: "f32", typeName: name };
  }
  if (DIRECT_F64_TYPE_NAMES.has(name)) {
    return { kind: "f64", typeName: name };
  }
  if (name === "utf8") {
    return { kind: "utf8", typeName: "utf8" };
  }
  if (SIGNED_64_TYPE_NAMES.has(name)) {
    if (name === "i64" && !isNativeFfiDeclaration(declaration)) return null;
    return { kind: "i64", typeName: name };
  }
  if (UNSIGNED_64_TYPE_NAMES.has(name)) {
    if (!isNativeFfiDeclaration(declaration)) return null;
    return { kind: "u64", typeName: name };
  }
  if (INTEGER_TYPE_NAMES.has(name)) {
    return { kind: "integer", typeName: name };
  }
  if (FLOAT_TYPE_NAMES.has(name)) {
    return { kind: name === "f32" ? "f32" : "f64", typeName: name };
  }

  if (declaration && ts.isTypeAliasDeclaration(declaration) && !isNativeFfiDeclaration(declaration)) {
    if (seenAliases.has(symbol!)) return { kind: "unsupported", typeName: name };
    seenAliases.add(symbol!);
    return classifyFfiType(declaration.type, checker, seenAliases, allowNumeric64Input);
  }

  return null;
}

export function classifyFfiType(
  node: ts.TypeNode | undefined,
  checker: ts.TypeChecker,
  seenAliases = new Set<ts.Symbol>(),
  allowNumeric64Input = false,
): IRFfiType | null {
  if (!node) return { kind: "void", typeName: "void" };

  if (ts.isParenthesizedTypeNode(node)) {
    return classifyFfiType(node.type, checker, seenAliases, allowNumeric64Input);
  }

  // A number alternative is an explicit input conversion, never a claim that
  // an exact opaque native return is a TS number. Mixed ABI unions are rejected.
  if (ts.isUnionTypeNode(node)) {
    // A text of C may be nothing, and both ways already cross as an address of zero.
    const [text, nothing] = node.types;
    if (node.types.length === 2 && nothing !== undefined && ts.isLiteralTypeNode(nothing) && nothing.literal.kind === ts.SyntaxKind.NullKeyword) {
      return classifyFfiType(text, checker, seenAliases, false)?.kind === "utf8" ? { kind: "utf8", typeName: "utf8 | null" } : null;
    }
    if (!allowNumeric64Input || node.types.length !== 2) return null;
    const members = node.types.map(member => classifyFfiType(member, checker, new Set(seenAliases), false));
    const wide = members.find(member => member?.kind === "i64" || member?.kind === "u64");
    const numeric = members.find(member => member?.kind === "integer" && member.typeName === "number");
    return wide && numeric ? wide : null;
  }

  if (ts.isImportTypeNode(node)) {
    const qualifier = node.qualifier;
    if (qualifier && ts.isIdentifier(qualifier)) {
      return classifyTypeReference(
        ts.factory.createTypeReferenceNode(qualifier, node.typeArguments),
        checker,
        seenAliases,
        allowNumeric64Input,
      );
    }
    return null;
  }

  if (ts.isTypeReferenceNode(node)) {
    return classifyTypeReference(node, checker, seenAliases, allowNumeric64Input);
  }

  if (node.kind === ts.SyntaxKind.VoidKeyword || node.kind === ts.SyntaxKind.UndefinedKeyword) {
    return { kind: "void", typeName: "void" };
  }
  if (node.kind === ts.SyntaxKind.BooleanKeyword) {
    return { kind: "bool", typeName: "boolean" };
  }
  if (node.kind === ts.SyntaxKind.NumberKeyword) {
    return { kind: "integer", typeName: "number" };
  }
  if (node.kind === ts.SyntaxKind.BigIntKeyword) {
    return { kind: "i64", typeName: "bigint" };
  }
  if (node.kind === ts.SyntaxKind.StringKeyword) {
    return { kind: "utf8", typeName: "string" };
  }
  if (ts.isLiteralTypeNode(node) && ts.isStringLiteral(node.literal)) {
    return { kind: "pointer", typeName: "opaque" };
  }

  return null;
}

function typeHintForFfiType(type: IRFfiType): IRTypeHint {
  switch (type.kind) {
    case "bool":
      return "boolean";
    case "integer":
      return "number";
    case "f32":
    case "f64":
      return "unknown";
    case "i64":
    case "u64":
      return "unknown";
    case "utf8":
      return type.typeName === "utf8 | null" ? "unknown" : "string";
    default:
      return "unknown";
  }
}

function parseFunctionSignature(
  node: ts.TypeNode,
  checker: ts.TypeChecker,
  errors: string[],
): {
  params: string[];
  paramTypes: IRFfiType[];
  paramHints: IRTypeHint[];
  rawJniParamAbiKinds: IRRawJniAbiKind[];
  returnType: IRFfiType;
  rawJniReturnAbiKind: IRRawJniAbiKind;
} | null {
  if (!ts.isFunctionTypeNode(node)) {
    errors.push(
      formatError(node, "`.fn<T>(...)` exige `T` como function type explícito"),
    );
    return null;
  }

  const params: string[] = [];
  const paramTypes: IRFfiType[] = [];
  const paramHints: IRTypeHint[] = [];
  const rawJniParamAbiKinds: IRRawJniAbiKind[] = [];
  for (const param of node.parameters) {
    if (!ts.isIdentifier(param.name)) {
      errors.push(
        formatError(param, "destructuring não é suportado em assinaturas FFI"),
      );
      return null;
    }
    const ffiType = classifyFfiType(param.type, checker, new Set(), true);
    if (!ffiType) {
      errors.push(
        formatError(
          param,
          `tipo de parâmetro FFI não suportado: ${param.type?.getText() ?? "<missing>"}`,
        ),
      );
      return null;
    }
    if (ffiType.kind === "unsupported") {
      errors.push(
        formatError(
          param,
          `tipo FFI ainda não suportado no backend atual: ${ffiType.typeName ?? param.type?.getText() ?? "unknown"}`,
        ),
      );
      return null;
    }
    params.push(param.name.text);
    paramTypes.push(ffiType);
    paramHints.push(typeHintForFfiType(ffiType));
    rawJniParamAbiKinds.push(classifyRawJniAbiType(param.type, checker));
  }

  const returnType = classifyFfiType(node.type, checker);
  if (!returnType) {
    errors.push(
      formatError(
        node.type,
        `tipo de retorno FFI não suportado: ${node.type.getText()}`,
      ),
    );
    return null;
  }
  if (returnType.kind === "unsupported") {
    errors.push(
      formatError(
        node.type,
        `tipo FFI ainda não suportado no backend atual: ${returnType.typeName ?? node.type.getText()}`,
      ),
    );
    return null;
  }

  return {
    params,
    paramTypes,
    paramHints,
    rawJniParamAbiKinds,
    returnType,
    rawJniReturnAbiKind: classifyRawJniAbiType(node.type, checker),
  };
}

function collectTopLevelFactoryBindings(
  sourceFile: ts.SourceFile,
  foreignNames: ReadonlySet<string>,
  libraries: Map<string, FfiLibraryBinding>,
  tables: Map<string, FfiTableBinding>,
  removedDeclNames: Set<string>,
  errors: string[],
  fileLibraries: Map<string, FfiLibraryBinding>,
  fileTables: Map<string, FfiTableBinding>,
  removedDeclKeys: Map<string, string>,
): void {
  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0;
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
      const resolved = parseDirectFactoryCall(decl.initializer, foreignNames, errors);
      if (!resolved) continue;
      if (!isConst) {
        errors.push(
          formatError(decl, "bindings de `native:ffi` devem usar `const` top-level"),
        );
        continue;
      }
      if (resolved.kind === "lib") {
        const library: FfiLibraryBinding = {
          localName: decl.name.text,
          libraryName: resolved.libraryName,
          abi: resolved.abi,
        };
        libraries.set(decl.name.text, library);
        fileLibraries.set(decl.name.text, library);
      } else {
        const table: FfiTableBinding = {
          localName: decl.name.text,
          tableName: resolved.tableName,
          receiverIndex: resolved.receiverIndex,
          abi: resolved.abi,
        };
        tables.set(decl.name.text, table);
        fileTables.set(decl.name.text, table);
      }
      removedDeclNames.add(decl.name.text);
      removedDeclKeys.set(ffiDeclKey(sourceFile, decl.name), decl.name.text);
    }
  }
}

// Espelho de sourceFileUsesRawLane do lowerer (parser/lower.ts): primeiro statement
// nao-import e a diretiva `"use raw"`. Duplicado aqui de proposito — runtime/ nao
// importa do parser/.
function sourceFileUsesRawLaneDirective(sourceFile: ts.SourceFile): boolean {
  const first = sourceFile.statements.find(
    (st) => !ts.isImportDeclaration(st) && !ts.isImportEqualsDeclaration(st),
  );
  return (
    first !== undefined &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === "use raw"
  );
}

function collectTopLevelFunctionBindings(
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  foreignNames: ReadonlySet<string>,
  libraries: ReadonlyMap<string, FfiLibraryBinding>,
  tables: ReadonlyMap<string, FfiTableBinding>,
  functionBindings: Map<string, NativeFfiFunctionBinding>,
  removedDeclNames: Set<string>,
  errors: string[],
  fileLibraries: ReadonlyMap<string, FfiLibraryBinding>,
  fileTables: ReadonlyMap<string, FfiTableBinding>,
  removedDeclKeys: Map<string, string>,
  functionBindingsByDeclKey: Map<string, NativeFfiFunctionBinding>,
): void {
  const record = (decl: ts.VariableDeclaration & { name: ts.Identifier }, binding: NativeFfiFunctionBinding): void => {
    const declKey = ffiDeclKey(sourceFile, decl.name);
    const keyed = { ...binding, declKey };
    functionBindings.set(decl.name.text, keyed);
    functionBindingsByDeclKey.set(declKey, keyed);
    removedDeclNames.add(decl.name.text);
    removedDeclKeys.set(declKey, decl.name.text);
  };
  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0;
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
      if (!ts.isCallExpression(decl.initializer)) continue;
      const init = decl.initializer;
      if (!ts.isPropertyAccessExpression(init.expression)) continue;
      const method = init.expression.name.text;
      if (method === "indirect" && ts.isIdentifier(init.expression.expression) && foreignNames.has(init.expression.expression.text)) {
        if (!isConst || init.arguments.length !== 0 || init.typeArguments?.length !== 1) {
          errors.push(formatError(init, "`foreign.indirect<T>()` exige const top-level, uma assinatura explícita e nenhum argumento"));
          continue;
        }
        const signature = parseFunctionSignature(init.typeArguments[0]!, checker, errors);
        if (!signature) continue;
        record(decl as ts.VariableDeclaration & { name: ts.Identifier }, {
          localName: decl.name.text,
          emittedName: `__ntsc_ffi_${decl.name.text}`,
          params: ["__functionAddress", ...signature.params],
          paramHints: ["unknown", ...signature.paramHints],
          ...(sourceFileUsesRawLaneDirective(sourceFile) ? { rawLane: true } : {}),
          ffi: {
            kind: "indirect",
            symbol: decl.name.text,
            paramTypes: [{ kind: "pointer", typeName: "ptr" }, ...signature.paramTypes],
            returnType: signature.returnType,
          },
        });
        continue;
      }
      const receiver = resolveFactoryForExpression(
        init.expression.expression,
        foreignNames,
        libraries,
        tables,
        errors,
        fileLibraries,
        fileTables,
      );
      if (!receiver) continue;

      if (!isConst) {
        errors.push(
          formatError(decl, "wrappers FFI devem usar `const` top-level"),
        );
        continue;
      }

      if (method === "var") {
        errors.push(
          formatError(
            init,
            "`.var<T>(...)` ainda não está implementado; use `.fn<T>(...)` no V1",
          ),
        );
        continue;
      }
      if (method !== "fn") {
        continue;
      }
      if (!init.typeArguments || init.typeArguments.length !== 1) {
        errors.push(
          formatError(init, "`.fn<T>(...)` exige type argument explícito"),
        );
        continue;
      }

      const signature = parseFunctionSignature(init.typeArguments[0]!, checker, errors);
      if (!signature) continue;
      const isVtable = receiver.kind === "table" && receiver.tableName === "vtable";
      let vtableSlot: number | undefined;
      let symbol: string | null;
      if (isVtable) {
        const literal = init.arguments.length === 1 ? parseIntegerLiteral(init.arguments[0]) : null;
        if (literal === null || !Number.isInteger(literal) || literal < 0 || literal > 4096) {
          errors.push(
            formatError(init, "`foreign.table(\"vtable\", ...).fn<T>(slot)` exige `slot` inteiro literal em 0..4096"),
          );
          continue;
        }
        vtableSlot = literal;
        symbol = `vtable[${literal}]`;
        const receiverType = signature.paramTypes[receiver.receiverIndex];
        if (receiverType?.kind !== "pointer") {
          errors.push(
            formatError(init, "o receptor de uma tabela `vtable` deve ser um ponteiro (`ptr`) na assinatura"),
          );
          continue;
        }
      } else {
        symbol = parseStringLiteralArg(init.arguments[0]);
      }
      if (!symbol) {
        errors.push(
          formatError(init, "`.fn<T>(symbol)` exige `symbol` string literal"),
        );
        continue;
      }
      let variadicFixedArity: number | undefined;
      if (init.arguments.length > 1) {
        const option = init.arguments[1];
        const property = option && ts.isObjectLiteralExpression(option) && option.properties.length === 1
          ? option.properties[0] : undefined;
        if (receiver.kind !== "lib" || !property || !ts.isPropertyAssignment(property) ||
          !ts.isIdentifier(property.name) || property.name.text !== "variadicFixedArity" ||
          !ts.isNumericLiteral(property.initializer)) {
          errors.push(formatError(init, "opções .fn exigem { variadicFixedArity: literal inteiro } em biblioteca C"));
          continue;
        }
        variadicFixedArity = Number(property.initializer.text);
        if (init.arguments.length !== 2 || !Number.isInteger(variadicFixedArity) ||
          variadicFixedArity < 1 || variadicFixedArity > signature.params.length ||
          signature.paramTypes.some((type) => !["integer", "pointer", "utf8", "bool"].includes(type.kind))) {
          errors.push(formatError(init, "variadicFixedArity deve estar entre 1 e a aridade; variádicas V1 aceitam somente inteiros/ponteiros/utf8/bool"));
          continue;
        }
      }
      if (receiver.kind === "table" && receiver.receiverIndex >= signature.params.length) {
        errors.push(
          formatError(
            init,
            `receiver=${receiver.receiverIndex} fora da aridade da assinatura FFI`,
          ),
        );
        continue;
      }
      if (signature.returnType.kind === "utf8" && receiver.kind === "table") {
        // Supported, but only via null-terminated C strings.
      }

      let tableSlot: number | undefined;
      if (receiver.kind === "table" && vtableSlot !== undefined) {
        tableSlot = vtableSlot;
      } else if (receiver.kind === "table") {
        const entry = resolveJniTableEntry(symbol);
        if (!entry) {
          errors.push(
            formatError(
              init,
              `símbolo JNI não catalogado no V1: ${symbol}`,
            ),
          );
          continue;
        }
        tableSlot = entry.slot;
      }

      record(decl as ts.VariableDeclaration & { name: ts.Identifier }, {
        localName: decl.name.text,
        emittedName: `__ntsc_ffi_${decl.name.text}`,
        params: signature.params,
        paramHints: signature.paramHints,
        ...(sourceFileUsesRawLaneDirective(sourceFile) ? { rawLane: true } : {}),
        ffi: {
          kind: receiver.kind,
          symbol,
          libraryName: receiver.kind === "lib" ? receiver.libraryName : undefined,
          tableName: receiver.kind === "table" ? receiver.tableName : undefined,
          receiverIndex: receiver.kind === "table" ? receiver.receiverIndex : undefined,
          tableSlot,
          abi: receiver.abi,
          variadicFixedArity,
          paramTypes: signature.paramTypes,
          returnType: signature.returnType,
          rawJniParamAbiKinds:
            receiver.kind === "table" && receiver.tableName === "jni"
              ? signature.rawJniParamAbiKinds
              : undefined,
          rawJniReturnAbiKind:
            receiver.kind === "table" && receiver.tableName === "jni"
              ? signature.rawJniReturnAbiKind
              : undefined,
        },
      });
    }
  }
}

/**
 * Bibliotecas de sistema usadas pelos bindings (`foreign.lib("<dll>")` fora do
 * conjunto logico) com os simbolos importados de cada uma, em ordem estavel.
 * Quem liga gera a biblioteca de importacao a partir disto.
 */
export function collectSystemLibraryImports(
  bindings: NativeFfiBindings,
): Map<string, string[]> {
  const imports = new Map<string, Set<string>>();
  for (const binding of bindings.functionBindingsByDeclKey.values()) {
    const library = binding.ffi.libraryName;
    if (binding.ffi.kind !== "lib" || !library || SUPPORTED_LIBRARY_NAMES.has(library)) continue;
    const symbols = imports.get(library) ?? new Set<string>();
    symbols.add(binding.ffi.symbol);
    imports.set(library, symbols);
  }
  return new Map(
    [...imports.entries()]
      .sort(([left], [right]) => (left < right ? -1 : 1))
      .map(([library, symbols]) => [library, [...symbols].sort()]),
  );
}

export function collectGlobalNativeFfiBindings(
  program: ts.Program,
): NativeFfiBindings {
  return collectNativeFfiBindingsFromSources(
    program.getSourceFiles(),
    program.getTypeChecker(),
  );
}

/**
 * Collect native:ffi bindings from an explicit set of source files (rather than
 * a whole Program). Used to resolve `foreign.lib(...).fn(...)` inside woven
 * runtime modules (e.g. the self-hosted timer kernel) whose sources are not part
 * of the user program that seeded the FFI feature's global bindings.
 */
// ---------------------------------------------------------------------------
// ALIASES DE PONTEIRO DECLARADOS PELO PROJETO.
//
// Registrado por quem gera o codigo que usa o alias, antes da compilacao.
// ---------------------------------------------------------------------------
const registeredPointerTypeAliases: string[] = [];

export function registerFfiPointerTypeAlias(name: string): void {
  if (name.length === 0) return;
  if (registeredPointerTypeAliases.indexOf(name) >= 0) return;
  registeredPointerTypeAliases.push(name);
}

export function clearRegisteredFfiPointerTypeAliases(): void {
  registeredPointerTypeAliases.length = 0;
}

function isRegisteredFfiPointerTypeAlias(name: string): boolean {
  return registeredPointerTypeAliases.indexOf(name) >= 0;
}

export function collectNativeFfiBindingsFromSources(
  sourceFiles: readonly ts.SourceFile[],
  checker: ts.TypeChecker,
): NativeFfiBindings {
  const bindings: NativeFfiBindings = {
    hasNativeFfi: false,
    removedDeclNames: new Set<string>(),
    functionBindings: new Map(),
    removedDeclKeys: new Map(),
    functionBindingsByDeclKey: new Map(),
    errors: [],
  };
  const libraries = new Map<string, FfiLibraryBinding>();
  const tables = new Map<string, FfiTableBinding>();
  const librariesByFile = new Map<string, Map<string, FfiLibraryBinding>>();
  const tablesByFile = new Map<string, Map<string, FfiTableBinding>>();

  const foreignNamesByFile = new Map<string, Set<string>>();
  for (const sourceFile of sourceFiles) {
    if (sourceFile.isDeclarationFile) continue;
    const foreignNames = resolveForeignLocalNames(sourceFile);
    if (foreignNames.size === 0) continue;
    bindings.hasNativeFfi = true;
    foreignNamesByFile.set(sourceFile.fileName, foreignNames);
    const fileLibraries = new Map<string, FfiLibraryBinding>();
    const fileTables = new Map<string, FfiTableBinding>();
    librariesByFile.set(sourceFile.fileName, fileLibraries);
    tablesByFile.set(sourceFile.fileName, fileTables);
    collectTopLevelFactoryBindings(
      sourceFile,
      foreignNames,
      libraries,
      tables,
      bindings.removedDeclNames,
      bindings.errors,
      fileLibraries,
      fileTables,
      bindings.removedDeclKeys,
    );
  }

  for (const sourceFile of sourceFiles) {
    if (sourceFile.isDeclarationFile) continue;
    const foreignNames = foreignNamesByFile.get(sourceFile.fileName);
    if (!foreignNames) continue;
    collectTopLevelFunctionBindings(
      sourceFile,
      checker,
      foreignNames,
      libraries,
      tables,
      bindings.functionBindings,
      bindings.removedDeclNames,
      bindings.errors,
      librariesByFile.get(sourceFile.fileName) ?? new Map(),
      tablesByFile.get(sourceFile.fileName) ?? new Map(),
      bindings.removedDeclKeys,
      bindings.functionBindingsByDeclKey,
    );
  }

  return bindings;
}
