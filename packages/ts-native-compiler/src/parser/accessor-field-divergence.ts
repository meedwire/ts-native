import ts from "typescript";
import { isLiteralAccessor } from "./literal-accessor.ts";
import type {} from "../typescript-internals.ts";

/**
 * A read `x.p` is a slot read when the static type declares `p` as a property and a call of `__ntsc_get_p`
 * when it declares a getter (lower.ts `propertyAccessor`). An object whose class implements `p` as a getter
 * but reaches code through a type that declares `p` as a plain property would be read as a slot that does
 * not exist (garbage, SIGSEGV). Rejected where the object enters that type: a value whose class has the
 * getter, used where the contextual type declares the field.
 */
export interface AccessorFieldDivergence {
  node: ts.Node;
  property: string;
  message: string;
}

/** One of an object literal is found by its name, whatever the type says (`literal-accessor.ts`). */
function isGetter(declaration: ts.Declaration): boolean {
  return ts.isGetAccessorDeclaration(declaration) && !isLiteralAccessor(declaration) && !declaration.getSourceFile().hasNoDefaultLib;
}

/** Plain property declarations: an interface/type-literal member or a class field. */
function isPlainProperty(declaration: ts.Declaration): boolean {
  return ts.isPropertySignature(declaration) || ts.isPropertyDeclaration(declaration);
}

function getterNames(type: ts.Type, cache: Map<ts.Type, readonly string[]>): readonly string[] {
  const known = cache.get(type);
  if (known !== undefined) return known;
  const names = type.getProperties()
    .filter((property) => (property.declarations ?? []).some(isGetter))
    .map((property) => property.name);
  cache.set(type, names);
  return names;
}

export function findAccessorFieldDivergences(sources: readonly ts.SourceFile[], checker: ts.TypeChecker): AccessorFieldDivergence[] {
  const found: AccessorFieldDivergence[] = [];
  const cache = new Map<ts.Type, readonly string[]>();
  // No class with a getter in the program: nothing to check (the common case costs one syntactic walk).
  const getters = sources.filter((source) => !source.isDeclarationFile).map(gettersOf);
  if (!getters.includes("class") && !getters.includes("type")) return found;
  const hasGetterInType = getters.includes("type");
  for (const source of sources) {
    if (source.isDeclarationFile) continue;
    const compare = (node: ts.Node, type: ts.Type, targetOf: () => ts.Type | undefined): void => {
      const values = type.isUnion() ? type.types : [type], names = getterNames(type, cache), target = names.length === 0 ? undefined : targetOf();
      if (target === undefined) return;
      for (const part of target.isUnion() ? target.types : [target]) {
        // Of `NSData | Uint8Array | string`, an `NSData` enters only the first: the `length` of the others is of another value.
        if (target.isUnion() && !values.some((value) => checker.isTypeAssignableTo(value, part))) continue;
        for (const name of names) {
          const declarations = part.getProperty(name)?.declarations ?? [];
          if (declarations.length === 0 || !declarations.every(isPlainProperty)) continue;
          const position = source.getLineAndCharacterOfPosition(node.getStart(source));
          found.push({
            node,
            property: name,
            message: `\`${name}\` é um getter na classe do valor, mas o tipo esperado (${checker.typeToString(part)}) o declara como propriedade: ` +
              `a leitura por esse tipo lê um slot que não existe. Declare \`get ${name}()\` no tipo ou use um campo na classe ` +
              `at ${source.fileName}:${position.line + 1}:${position.character + 1}`,
          });
        }
      }
    };
    /** The other way: `interface A { get x(): T }` is read by a call, which an object with a field does not answer. */
    const compareField = (node: ts.Node, type: ts.Type, target: ts.Type | undefined): void => {
      if (target === undefined) return;
      for (const part of target.isUnion() ? target.types : [target]) {
        for (const name of getterNames(part, cache)) {
          for (const value of type.isUnion() ? type.types : [type]) {
            const declarations = value.getProperty(name)?.declarations ?? [];
            if (declarations.length === 0 || !declarations.every(isWrittenField) || !checker.isTypeAssignableTo(value, part)) continue;
            const position = source.getLineAndCharacterOfPosition(node.getStart(source));
            found.push({
              node,
              property: name,
              message: `\`${name}\` é um campo no valor, mas o tipo esperado (${checker.typeToString(part)}) o declara como getter: a leitura por esse tipo chama uma função ` +
                `que não existe. Declare \`readonly ${name}\` no tipo ou use \`get ${name}()\` na classe at ${source.fileName}:${position.line + 1}:${position.character + 1}`,
            });
          }
        }
      }
    };
    // `abstract x: T` may be given by a getter and `abstract get x()` by a field: the class above reads it as it declared it.
    const compareWithBase = (node: ts.ClassLikeDeclaration): void => {
      const parent = node.heritageClauses?.find((one) => one.token === ts.SyntaxKind.ExtendsKeyword)?.types[0];
      if (parent === undefined) return;
      const base = checker.getTypeAtLocation(parent);
      const own = [...node.members, ...node.members.flatMap((one) => ts.isConstructorDeclaration(one) ? one.parameters.filter((parameter) => ts.isParameterPropertyDeclaration(parameter, one)) : [])];
      for (const member of own) {
        if (member.name === undefined || !ts.isIdentifier(member.name)) continue;
        const name = member.name.text, isAccessor = ts.isAccessor(member);
        if (!isAccessor && !ts.isPropertyDeclaration(member) && !ts.isParameter(member)) continue;
        const declarations = base.getProperty(name)?.declarations ?? [];
        if (declarations.length === 0 || declarations.some(ts.isAccessor) === isAccessor) continue;
        const position = source.getLineAndCharacterOfPosition(member.getStart(source));
        found.push({
          node: member,
          property: name,
          message: `\`${name}\` é ${isAccessor ? "um getter" : "um campo"} aqui e ${isAccessor ? "um campo" : "um getter"} em ${checker.typeToString(base)}: ` +
            `quem o lê pela classe de cima leria outra coisa. Declare os dois do mesmo jeito at ${source.fileName}:${position.line + 1}:${position.character + 1}`,
        });
      }
    };
    const visit = (node: ts.Node): void => {
      if (ts.isClassLike(node)) compareWithBase(node);
      if (hasGetterInType && (isValueExpression(node) || ts.isObjectLiteralExpression(node))) compareField(node, checker.getTypeAtLocation(node), checker.getContextualType(node));
      if (isValueExpression(node)) compare(node, checker.getTypeAtLocation(node), () => checker.getContextualType(node));
      // Inside of `f<V extends T>`, a `V` is read as a `T`, and the type that is expected of what the call gives is already the one of the value.
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const signature = checker.getResolvedSignature(node), wanted = signature?.getDeclaration()?.typeParameters;
        if (signature !== undefined && wanted?.some((one) => one.constraint !== undefined) === true) {
          for (const [at, given] of (checker.getTypeArgumentsForResolvedSignature(signature) ?? []).entries()) {
            const constraint = wanted[at]?.constraint;
            if (constraint !== undefined) compare(node, given, () => checker.getTypeFromTypeNode(constraint));
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

/** Where the source writes a getter: in a type (an interface or an abstract class), only in classes, or nowhere. */
function gettersOf(source: ts.SourceFile): "type" | "class" | "none" {
  let found: "type" | "class" | "none" = "none";
  const visit = (node: ts.Node): void => {
    if (found === "type") return;
    if (ts.isGetAccessorDeclaration(node) && !isLiteralAccessor(node)) found = node.body === undefined ? "type" : "class";
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** A field, or what an object literal writes. */
function isWrittenField(declaration: ts.Declaration): boolean {
  return isPlainProperty(declaration) || ts.isPropertyAssignment(declaration) || ts.isShorthandPropertyAssignment(declaration) || ts.isParameter(declaration);
}

/** The expressions a value flows through: a `new`, a name, a call or a member read (not a bare declaration name). */
function isValueExpression(node: ts.Node): node is ts.Expression {
  if (ts.isNewExpression(node) || ts.isCallExpression(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return true;
  return ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node.parent) && !ts.isPropertyAssignment(node.parent) &&
    !ts.isVariableDeclaration(node.parent) && !ts.isParameter(node.parent) && !ts.isFunctionDeclaration(node.parent) &&
    !ts.isClassDeclaration(node.parent) && !ts.isPropertyDeclaration(node.parent) && !ts.isGetAccessorDeclaration(node.parent) &&
    !ts.isMethodDeclaration(node.parent) && !ts.isImportSpecifier(node.parent) && !ts.isTypeReferenceNode(node.parent);
}
