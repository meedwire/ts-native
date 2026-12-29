/**
 * What `structuredClone` copies, by the types: a deep copy of data. The copy has the type of the original, so what JavaScript would give back as something
 * else (an object of a class without its methods) or refuse when it runs (a function) is refused when compiling.
 */
import ts from "typescript";
import { typeIsTypedArray } from "../../parser/typed-array-type.ts";

/** `structuredClone(...)` of the language, not a function of the program with that name. */
export function isStructuredClone(node: ts.Node, checker: ts.TypeChecker): boolean {
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "structuredClone" &&
    checker.getSymbolAtLocation(node.expression)?.declarations?.every((one) => one.getSourceFile().isDeclarationFile) === true;
}

/** What a deep copy keeps, of the types that the library declares. */
const CLONED = new Set(["Array", "ReadonlyArray", "Map", "ReadonlyMap", "Set", "ReadonlySet", "Date"]);

/** Why `structuredClone` cannot give back a value of the type it was given, or null. */
function uncloneable(type: ts.Type, path: string, checker: ts.TypeChecker, seen: Set<ts.Type>): string | null {
  if (seen.has(type)) return null;
  seen.add(type);
  const what = path === "" ? "o valor" : `\`${path}\``;
  const inside = (part: ts.Type, more: string): string | null => uncloneable(part, path === "" ? more.replace(/^\./, "") : path + more, checker, seen);
  if (type.isUnion()) return firstReason(type.types, (part) => uncloneable(part, path, checker, seen));
  if ((type.flags & ts.TypeFlags.ESSymbolLike) !== 0) return `${what} é um símbolo, que não se copia`;
  if ((type.flags & ts.TypeFlags.TypeParameter) !== 0) return `${what} tem o tipo genérico \`${checker.typeToString(type)}\`, que não diz se dá para copiar; copie onde o tipo é conhecido`;
  if ((type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) === 0) return null;
  if (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) return `${what} é uma função, que não se copia; copie só os dados`;
  const symbol = type.getSymbol(), declared = symbol?.declarations?.[0]?.getSourceFile().isDeclarationFile === true;
  if (checker.isTupleType(type) || symbol !== undefined && declared && CLONED.has(symbol.name)) {
    const parts = checker.getTypeArguments(type as ts.TypeReference);
    return firstReason(parts, (part) => inside(part, "[]"));
  }
  if (symbol !== undefined && declared && (symbol.valueDeclaration !== undefined || symbol.name.endsWith("Array"))) {
    return `${what} é \`${symbol.name}\`, que \`structuredClone\` não copia no ts-native${typeIsTypedArray(type, checker, 0) ? "; use `.slice()`" : "; copie só os dados"}`;
  }
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Class) !== 0) return `${what} é da classe \`${symbol.name}\`, e a cópia viraria um objeto comum, sem os métodos que o tipo promete; copie só os dados`;
  const ofProperties = firstReason(checker.getPropertiesOfType(type), (property) => {
    if ((property.flags & ts.SymbolFlags.Accessor) !== 0) return `\`${path === "" ? "" : `${path}.`}${property.name}\` é calculado por um \`get\`; copie um objeto com o valor já lido`;
    const place = property.valueDeclaration ?? property.declarations?.[0];
    return inside(place === undefined ? checker.getTypeOfSymbol(property) : checker.getTypeOfSymbolAtLocation(property, place), `.${property.name}`);
  });
  return ofProperties ?? firstReason(checker.getIndexInfosOfType(type), (info) => inside(info.type, "[]"));
}

function firstReason<T>(items: readonly T[], reasonOf: (item: T) => string | null): string | null {
  for (const item of items) {
    const reason = reasonOf(item);
    if (reason !== null) return reason;
  }
  return null;
}

/** Whether a value of the type may hold a Map or a Set whose keys are objects: they are found by where they are in memory. */
export function mayHoldObjectKeys(type: ts.Type, checker: ts.TypeChecker, seen = new Set<ts.Type>()): boolean {
  if (seen.has(type)) return false;
  seen.add(type);
  if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.NonPrimitive)) !== 0) return true;
  if (type.isUnion()) return type.types.some((part) => mayHoldObjectKeys(part, checker, seen));
  if ((type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) === 0) return false;
  const name = type.getSymbol()?.name ?? "";
  const parts = checker.isTupleType(type) || CLONED.has(name) ? checker.getTypeArguments(type as ts.TypeReference) : [];
  if (/^(Readonly)?(Map|Set)$/.test(name) && parts[0] !== undefined &&
    (parts[0].isUnion() ? parts[0].types : [parts[0]]).some((key) => (key.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection | ts.TypeFlags.NonPrimitive | ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) !== 0)) return true;
  if (parts.length > 0) return parts.some((part) => mayHoldObjectKeys(part, checker, seen));
  return checker.getPropertiesOfType(type).some((property) => mayHoldObjectKeys(checker.getTypeOfSymbol(property), checker, seen)) ||
    checker.getIndexInfosOfType(type).some((info) => mayHoldObjectKeys(info.type, checker, seen));
}

/** Why the call is not taken, or null. */
export function refusedClone(node: ts.CallExpression, checker: ts.TypeChecker): string | null {
  const [value] = node.arguments;
  if (value === undefined) return null;
  if (node.arguments.length > 1 || ts.isSpreadElement(value)) return "`structuredClone` com opções (`transfer`) não é suportado no ts-native; chame só com o valor";
  const reason = uncloneable(checker.getTypeAtLocation(value), "", checker, new Set());
  return reason === null ? null : `\`structuredClone\` não é suportado no ts-native para este valor: ${reason}`;
}
