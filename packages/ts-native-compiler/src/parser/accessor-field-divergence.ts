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

/** How far inside a type the check goes: `(rows: Promise<Row>[]) => …` is three. */
const DEEPEST = 4;

const isList = (type: ts.Type, checker: ts.TypeChecker): boolean => checker.isArrayType(type) || checker.isTupleType(type);

/** What an object of this type holds that is read out of it: the element of a list, the arguments of `Promise<T>` or `Map<K, V>`. */
function heldTypes(type: ts.Type, checker: ts.TypeChecker): readonly ts.Type[] {
  if (isList(type, checker)) {
    const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    return element === undefined ? [] : [element];
  }
  if ((type.flags & ts.TypeFlags.Object) === 0 || ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) === 0) return [];
  return checker.getTypeArguments(type as ts.TypeReference);
}
function mayHaveGetter(type: ts.Type, cache: Map<ts.Type, readonly string[]>, checker: ts.TypeChecker, depth = 0): boolean {
  return (type.isUnion() ? type.types : [type]).some((part) =>
    getterNames(part, cache).length > 0 || (depth < DEEPEST && heldTypes(part, checker).some((one) => mayHaveGetter(one, cache, checker, depth + 1))));
}
/** An object that the program writes the type of: one of a library is read by code that was compiled with it. */
function isOwnObject(type: ts.Type, checker: ts.TypeChecker): boolean {
  if ((type.flags & ts.TypeFlags.Object) === 0 || isList(type, checker) || type.getCallSignatures().length > 0) return false;
  const declarations = type.symbol?.declarations ?? [];
  return declarations.length === 0 || declarations.some((one) => !one.getSourceFile().hasNoDefaultLib);
}
/** The type the place where the value is written asks for. */
function expectedType(node: ts.Expression, checker: ts.TypeChecker): ts.Type | undefined {
  if (!ts.isShorthandPropertyAssignment(node.parent)) return checker.getContextualType(node);
  const member = checker.getContextualType(node.parent.parent)?.getProperty(node.parent.name.text);
  return member === undefined ? undefined : checker.getTypeOfSymbolAtLocation(member, node);
}

export function findAccessorFieldDivergences(sources: readonly ts.SourceFile[], checker: ts.TypeChecker): AccessorFieldDivergence[] {
  const found: AccessorFieldDivergence[] = [];
  const cache = new Map<ts.Type, readonly string[]>();
  // The getters of a value may be of a library class (`Response.ok`), which these sources do not write: only the check of the other way depends on them.
  /** Two types already compared field by field, or being compared: nothing was found. */
  const alike = new Map<ts.Type, Set<ts.Type>>();
  const hasGetterInType = sources.some((source) => !source.isDeclarationFile && writesGetterInType(source));
  for (const source of sources) {
    if (source.isDeclarationFile) continue;
    const compare = (node: ts.Node, type: ts.Type, targetOf: () => ts.Type | undefined, depth = 0, path = ""): void => {
      if (depth < DEEPEST) compareInside(node, type, targetOf, depth + 1, path);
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
            message: `\`${path}${name}\` é um getter na classe do valor, mas o tipo esperado (${checker.typeToString(part)}) o declara como propriedade: ` +
              `a leitura por esse tipo lê um slot que não existe. Declare \`get ${name}()\` no tipo ou use um campo na classe ` +
              `at ${source.fileName}:${position.line + 1}:${position.character + 1}`,
          });
        }
      }
    };
    /** What a list, a promise or a map holds enters the type of what the other one holds, and a function receives what the expected one is given. */
    const compareInside = (node: ts.Node, type: ts.Type, targetOf: () => ts.Type | undefined, depth: number, path: string): void => {
      if (type.isUnion()) { for (const part of type.types) compareInside(node, part, targetOf, depth, path); return; }
      if ((type.flags & ts.TypeFlags.Object) === 0) return;
      if (isOwnObject(type, checker)) { compareFields(node, type, targetOf(), depth, path); return; }
      const held = heldTypes(type, checker);
      if (held.some((one) => mayHaveGetter(one, cache, checker))) {
        const target = targetOf();
        for (const part of target === undefined ? [] : target.isUnion() ? target.types : [target]) {
          const wanted = heldTypes(part, checker);
          if (part.symbol === type.symbol || (isList(part, checker) && isList(type, checker))) held.forEach((one, at) => compare(node, one, () => wanted[at], depth, path));
        }
      }
      const [made, ...others] = type.getCallSignatures();
      if (made === undefined || others.length > 0) return;
      const target = targetOf(), expected = target === undefined ? [] : checker.getNonNullableType(target).getCallSignatures(), [wanted] = expected;
      if (wanted === undefined || expected.length > 1 || wanted === made) return;
      made.parameters.forEach((parameter, at) => {
        const given = wanted.parameters[at];
        if (given !== undefined) compare(node, checker.getTypeOfSymbolAtLocation(given, node), () => checker.getTypeOfSymbolAtLocation(parameter, node), depth, path);
      });
      compare(node, made.getReturnType(), () => wanted.getReturnType(), depth, path);
    };
    /** `const b: { item: Plain } = holder`: each field of the object enters the type that the other one gives to it. */
    const compareFields = (node: ts.Node, type: ts.Type, target: ts.Type | undefined, depth: number, path: string): void => {
      if (target === undefined || target === type) return;
      for (const part of target.isUnion() ? target.types : [target]) {
        if (part === type || !isOwnObject(part, checker) || alike.get(type)?.has(part) === true) continue;
        if (target.isUnion() && !checker.isTypeAssignableTo(type, part)) continue;
        const known = alike.get(type) ?? new Set<ts.Type>(), before = found.length;
        alike.set(type, known.add(part));
        for (const field of part.getProperties()) {
          const given = type.getProperty(field.name);
          if (given === undefined || given === field) continue;
          const kind = checker.getTypeOfSymbol(given), wanted = checker.getTypeOfSymbol(field);
          if (kind !== wanted) compare(node, kind, () => wanted, depth, `${path}${field.name}.`);
        }
        if (found.length > before) known.delete(part);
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
    // `{ ...value }` copies fields, not the getters of a class. TypeScript takes them out of the type, but not when an intersection says the member again.
    const compareCopy = (node: ts.Node, copy: ts.Type): void => {
      for (const property of copy.getProperties()) {
        if (!(property.declarations ?? []).some((one) => isGetter(one) && ts.isClassLike(one.parent))) continue;
        const position = source.getLineAndCharacterOfPosition(node.getStart(source));
        found.push({
          node,
          property: property.name,
          message: `\`${property.name}\` é um getter na classe do valor, e a cópia por \`...\` só leva os campos: lido da cópia, ele não existe. ` +
            `Leia do próprio valor ou escreva \`${property.name}\` depois do \`...\` at ${source.fileName}:${position.line + 1}:${position.character + 1}`,
        });
      }
    };
    const visit = (node: ts.Node): void => {
      if (ts.isClassLike(node)) compareWithBase(node);
      if (ts.isObjectLiteralExpression(node) && node.properties.some(ts.isSpreadAssignment)) compareCopy(node, checker.getTypeAtLocation(node));
      if (ts.isBindingElement(node) && node.dotDotDotToken !== undefined && ts.isObjectBindingPattern(node.parent)) compareCopy(node, checker.getTypeAtLocation(node.name));
      if (hasGetterInType && (isValueExpression(node) || ts.isObjectLiteralExpression(node))) compareField(node, checker.getTypeAtLocation(node), checker.getContextualType(node));
      if (isValueExpression(node)) compare(node, checker.getTypeAtLocation(node), () => expectedType(node, checker));
      if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) compareInside(node, checker.getTypeAtLocation(node), () => checker.getContextualType(node), 1, "");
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

/** Whether the source writes a getter in a type: an interface or an abstract class. */
function writesGetterInType(source: ts.SourceFile): boolean {
  const visit = (node: ts.Node): boolean =>
    (ts.isGetAccessorDeclaration(node) && node.body === undefined && !isLiteralAccessor(node)) || ts.forEachChild(node, visit) === true;
  return visit(source);
}

/** A field, or what an object literal writes. */
function isWrittenField(declaration: ts.Declaration): boolean {
  return isPlainProperty(declaration) || ts.isPropertyAssignment(declaration) || ts.isShorthandPropertyAssignment(declaration) || ts.isParameter(declaration);
}

/** The expressions a value flows through: a `new`, a name, a call or a member read (not a bare declaration name). */
function isValueExpression(node: ts.Node): node is ts.Expression {
  if (ts.isNewExpression(node) || ts.isCallExpression(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return true;
  if (!ts.isIdentifier(node) || ts.isPropertyAccessExpression(node.parent) || ts.isImportSpecifier(node.parent) || ts.isTypeReferenceNode(node.parent)) return false;
  // `item: tracked` and `const item: T = tracked`: only what is on the right is a value.
  return ts.isShorthandPropertyAssignment(node.parent) || !("name" in node.parent) || node.parent.name !== node;
}
