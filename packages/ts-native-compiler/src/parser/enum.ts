import ts from "typescript";
import type { IRNode, IRObjectLiteral, SourceLoc } from "../ir/nodes.ts";

/** A function, a class or an enumeration: a statement that gives its one name a value. */
export type NamedDeclaration = ts.FunctionDeclaration | ts.ClassDeclaration | ts.EnumDeclaration;

export function isNamedDeclaration(node: ts.Node): node is NamedDeclaration {
  return ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node);
}

/** The value of `Rpc.OK`, which is known before the program runs; undefined for any other property. */
export function enumMemberValue(node: ts.PropertyAccessExpression, checker: ts.TypeChecker | undefined): string | number | undefined {
  if (checker === undefined || node.pos < 0 || !ts.isEntityNameExpression(node.expression)) return undefined;
  const declaration = checker.getSymbolAtLocation(node.name)?.valueDeclaration;
  return declaration !== undefined && ts.isEnumMember(declaration) ? checker.getConstantValue(declaration) : undefined;
}

/** The object an enumeration is, in the order JavaScript gives its keys: the name of each number (`Rpc[1]`), then the value of each name. */
export function enumObject(node: ts.EnumDeclaration, checker: ts.TypeChecker, loc: SourceLoc): IRObjectLiteral {
  const places = new Map<number, string>(), named = new Map<string, string | number>();
  for (const member of node.members) {
    const value = checker.getConstantValue(member), name = ts.isComputedPropertyName(member.name) ? "" : member.name.text;
    if (value === undefined || name === "") {
      const { line, character } = ts.getLineAndCharacterOfPosition(member.getSourceFile(), member.getStart());
      throw new Error(`[lower] um membro de enum precisa de um valor constante: ${node.name.text}.${member.name.getText()} em ${member.getSourceFile().fileName}:${line + 1}:${character + 1}`);
    }
    named.set(name, value);
    if (typeof value !== "number") continue;
    if (Number.isInteger(value) && value >= 0 && !Object.is(value, -0)) places.set(value, name);
    else named.set(String(value), name);
  }
  const literal = (value: string | number): IRNode => typeof value === "number" ? { kind: "Literal", value, loc } : { kind: "StringLiteral", value, loc };
  const inOrder = [...places].sort(([one], [other]) => one - other);
  return { kind: "ObjectLiteral", loc, properties: [...inOrder, ...named].map(([key, value]) => ({ key: String(key), value: literal(value) })) };
}
