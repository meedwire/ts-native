/**
 * Post-lowering pass that resolves typed field access into fixed-layout IR nodes.
 */
import { writtenOrder } from "../ir/object-literal.ts";
import { resolve } from "node:path";
import ts from "typescript";
import { isSyntheticMemberReceiver, memberSourceOf, sourceExpressionOf } from "./member-source.ts";
import { sourceNodeOf } from "../ir/source-node.ts";
import { isLiteralAccessor } from "../parser/literal-accessor.ts";
import { propertyKeyText } from "../parser/property-key.ts";
import type {
  IRAssignment,
  IRMemberAccess,
  IRNode,
  IRObjectLiteral,
  IRTypedFieldDispatch,
  SourceLoc,
  TopLevelStmt,
} from "../ir/nodes.ts";
import {
  createTypedObjectLayoutRegistry,
  slotLayoutForArch,
  resolveFieldLayout,
  resolveTypedObjectLayout,
  type TypedObjectFieldLayout,
  type TypedObjectLayoutRegistry,
} from "../runtime/layout-planner.ts";
import { NATIVE_LAYOUT_IS_INTRINSIC } from "../features/ts/catalog.ts";

/**
 * The checker of each source whose objects have a fixed layout. A runtime that keeps its
 * objects out of it (`includeInTypedLayoutPass`) is not here, and its accesses stay general.
 */
type SourceCheckers = ReadonlyMap<string, ts.TypeChecker>;

interface FieldResolve {
  layoutId: string;
  field: string;
  fieldIndex: number;
  fieldOffset: number;
  optional: boolean;
  presenceWordOffset?: number;
  presenceBit?: number;
  shapeKeys?: string[];
  shapePresence?: Array<{ wordOffset: number; bit: number } | null>;
}


function isArrayLikeType(checker: ts.TypeChecker, type: ts.Type): boolean {
  if (type.isUnion()) return type.types.every((part) => isArrayLikeType(checker, part));
  if (checker.isArrayType(type) || checker.isTupleType(type)) return true;
  return false;
}

function isClassLikeType(type: ts.Type): boolean {
  const symbol = type.getSymbol();
  if (symbol?.declarations?.some((decl) => ts.isClassLike(decl))) {
    return true;
  }
  if ((type.flags & ts.TypeFlags.Object) === 0) return false;
  const objectFlags = (type as ts.ObjectType).objectFlags ?? 0;
  if ((objectFlags & ts.ObjectFlags.Class) !== 0) return true;
  if ((objectFlags & ts.ObjectFlags.Reference) !== 0) {
    const target = (type as ts.TypeReference).target;
    if (target && target !== type) {
      return isClassLikeType(target);
    }
  }
  return false;
}

function isFunctionLikeValueType(checker: ts.TypeChecker, type: ts.Type): boolean {
  const apparent = checker.getApparentType(type);
  if (apparent.getCallSignatures().length > 0) return true;
  if (apparent.getConstructSignatures().length > 0) return true;
  if (!apparent.isUnion()) return false;
  return apparent.types.some((part) => isFunctionLikeValueType(checker, part));
}

function isMethodBearingObjectType(checker: ts.TypeChecker, type: ts.Type): boolean {
  const apparent = checker.getApparentType(type);
  if (isClassLikeType(apparent) || isArrayLikeType(checker, apparent)) return false;
  const properties = checker.getPropertiesOfType(apparent);
  for (const property of properties) {
    const declaration = property.valueDeclaration ?? property.declarations?.[0];
    if (
      declaration &&
      (
        isLiteralAccessor(declaration) ||
        ts.isMethodDeclaration(declaration) ||
        ts.isMethodSignature(declaration) ||
        ts.isFunctionDeclaration(declaration) ||
        ts.isFunctionExpression(declaration) ||
        ts.isArrowFunction(declaration)
      )
    ) {
      return true;
    }
    if (!declaration) continue;
    const propertyType = checker.getTypeOfSymbolAtLocation(property, declaration);
    if (isFunctionLikeValueType(checker, propertyType)) return true;
  }
  return false;
}

function staticPropertiesFromElementAccess(
  checker: ts.TypeChecker,
  node: ts.ElementAccessExpression,
): string[] | null {
  if (!node.argumentExpression) return null;
  const arg = node.argumentExpression;
  if (ts.isStringLiteralLike(arg)) return [arg.text];
  if (ts.isNumericLiteral(arg)) return [String(Number(arg.text))];
  const type = checker.getTypeAtLocation(arg);
  if (!type.isUnion()) return null;
  const keys: string[] = [];
  for (const part of type.types) {
    if ((part.flags & ts.TypeFlags.StringLiteral) !== 0) {
      keys.push((part as ts.StringLiteralType).value);
      continue;
    }
    if ((part.flags & ts.TypeFlags.NumberLiteral) !== 0) {
      keys.push(String((part as ts.NumberLiteralType).value));
      continue;
    }
    return null;
  }
  if (keys.length === 0) return null;
  return [...new Set(keys)];
}

function receiverTypeProof(
  checkers: SourceCheckers,
  node: IRMemberAccess,
): "array" | undefined {
  const source = memberSourceOf(node);
  if (!source) return undefined;
  const localChecker = checkers.get(source.getSourceFile().fileName);
  if (!localChecker) return undefined;
  const type = localChecker.getNonNullableType(localChecker.getTypeAtLocation(source.expression));
  return isArrayLikeType(localChecker, type) ? "array" : undefined;
}

function fieldResolveFromLayout(
  layout: NonNullable<ReturnType<typeof resolveTypedObjectLayout>>,
  field: TypedObjectFieldLayout,
): FieldResolve {
  return {
    layoutId: layout.layoutId,
    field: field.name,
    fieldIndex: field.index,
    fieldOffset: field.offset,
    optional: field.optional,
    presenceWordOffset: field.presenceWordOffset,
    presenceBit: field.presenceBit,
  };
}

interface MemberResolve {
  layoutId: string;
  textKey: boolean;
  fields: FieldResolve[];
}

/** The features of this compiler, wherever it is installed: a pattern with the name of its folder would stop matching on a rename, in silence. */
const FEATURES = resolve(import.meta.dir, "../features").replace(/\\/g, "/") + "/";

export function isFeatureRuntimeFile(fileName: string): boolean {
  const path = fileName.replace(/\\/g, "/");
  return path.startsWith(FEATURES) && /^[^/]+\/runtime\//.test(path.slice(FEATURES.length));
}

/**
 * The name of a type the runtimes reserve: `__Ntsc*`, declared only in feature
 * runtime sources. Its objects are created by the runtime alone, all with its
 * layout, so the type is nominal for typed access (no shape guard); the flows
 * into it are checked by assertInternalLayoutFlows.
 */
function internalRuntimeTypeName(type: ts.Type): string | null {
  const symbol = type.aliasSymbol ?? type.getSymbol();
  if (!symbol || !symbol.getName().startsWith("__Ntsc")) return null;
  const declarations = symbol.getDeclarations() ?? [];
  if (declarations.length === 0) return null;
  return declarations.every((declaration) => isFeatureRuntimeFile(declaration.getSourceFile().fileName))
    ? symbol.getName()
    : null;
}

function isTypeCast(expression: ts.Expression): boolean {
  let node = expression;
  while (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) node = node.expression;
  return ts.isAsExpression(node) || ts.isTypeAssertionExpression(node);
}

/**
 * A runtime value entering a reserved `__Ntsc*` type must have its layout: an
 * object of another layout (or a class instance) there would be read at the
 * wrong offsets, so it is a compile error instead of a silent misread.
 * Checked at call arguments, returns and annotated variables of runtime sources.
 */
function assertInternalLayoutFlows(
  checkers: SourceCheckers,
  layoutRegistry: TypedObjectLayoutRegistry,
  sources: readonly ts.SourceFile[],
): void {
  for (const source of sources) {
    if (source.isDeclarationFile || !isFeatureRuntimeFile(source.fileName)) continue;
    const localChecker = checkers.get(source.fileName);
    if (!localChecker) continue;
    const check = (target: ts.Type, value: ts.Expression): void => {
      const name = internalRuntimeTypeName(target);
      if (name === null || isTypeCast(value)) return;
      let inner = value;
      while (ts.isParenthesizedExpression(inner)) inner = inner.expression;
      if (ts.isObjectLiteralExpression(inner)) return;
      const valueType = localChecker.getTypeAtLocation(value);
      if (internalRuntimeTypeName(valueType) === name) return;
      const valueClassLike = isClassLikeType(localChecker.getApparentType(valueType));
      const targetLayout = resolveTypedObjectLayout(localChecker, layoutRegistry, target);
      const valueLayout = valueClassLike ? null : resolveTypedObjectLayout(localChecker, layoutRegistry, valueType);
      if (!targetLayout || (!valueClassLike && (!valueLayout || valueLayout.layoutId === targetLayout.layoutId))) return;
      const { line, character } = source.getLineAndCharacterOfPosition(value.getStart(source));
      throw new Error(
        `[compile] [layout] ${source.fileName}:${line + 1}:${character + 1}: ` +
        `${localChecker.typeToString(valueType)} entra em ${name} com outro layout (o acesso tipado leria o offset errado)`,
      );
    };
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const signature = localChecker.getResolvedSignature(node);
        const args = node.arguments ?? [];
        if (signature) {
          signature.parameters.forEach((parameter, index) => {
            const declaration = parameter.valueDeclaration;
            if (index >= args.length || (declaration && ts.isParameter(declaration) && declaration.dotDotDotToken)) return;
            check(localChecker.getTypeOfSymbolAtLocation(parameter, node), args[index]!);
          });
        }
      } else if (ts.isReturnStatement(node) && node.expression) {
        const fn = ts.findAncestor(node, ts.isFunctionLike);
        const signature = fn ? localChecker.getSignatureFromDeclaration(fn as ts.SignatureDeclaration) : undefined;
        if (signature) check(signature.getReturnType(), node.expression);
      } else if (ts.isVariableDeclaration(node) && node.type && node.initializer) {
        check(localChecker.getTypeFromTypeNode(node.type), node.initializer);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
}

/** Whether what `node` gives is spread in a literal or in the attributes of an element, directly or by `c ? a : b`, `a && b`, `a || b`, `a ?? b`. */
function isSpreadSource(node: ts.Expression): boolean {
  const parent = node.parent;
  if (ts.isSpreadAssignment(parent) || ts.isJsxSpreadAttribute(parent)) return true;
  if (ts.isParenthesizedExpression(parent) || ts.isNonNullExpression(parent)) return isSpreadSource(parent);
  if (ts.isConditionalExpression(parent)) return parent.condition !== node && isSpreadSource(parent);
  if (!ts.isBinaryExpression(parent)) return false;
  const operator = parent.operatorToken.kind;
  const gives = operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.QuestionQuestionToken
    || (parent.right === node && (operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.CommaToken));
  return gives && isSpreadSource(parent);
}

/**
 * The type a literal is created with: the one its place expects. A literal that is spread keeps its own: for it, TypeScript answers with the type of the
 * whole object, and a field the literal does not write would exist as undefined and erase the one spread before it.
 */
function objectLiteralType(checker: ts.TypeChecker, literal: ts.ObjectLiteralExpression): ts.Type {
  return (isSpreadSource(literal) ? undefined : checker.getContextualType(literal)) ?? checker.getTypeAtLocation(literal);
}

/**
 * Whether the literal writes something after `...dictionary`, as `{ ...record, last: 1 }`. Laid out by its type, `last` would exist before the keys of the
 * dictionary, which only the run knows, and come out before them; without a layout each key goes in where it was written (KNOWN_ISSUES §655).
 */
function writesAfterDictionary(checker: ts.TypeChecker, literal: ts.ObjectLiteralExpression): boolean {
  return literal.properties.some((property, at) => {
    if (at === literal.properties.length - 1 || !ts.isSpreadAssignment(property)) return false;
    const type = checker.getTypeAtLocation(property.expression);
    return (type.isUnion() ? type.types : [type]).some((part) => checker.getIndexTypeOfType(part, ts.IndexKind.String) !== undefined);
  });
}

/** The layout an object literal is created with (resolveTypedObjectLiteral's choice), or null. */
function objectLiteralLayoutId(
  checker: ts.TypeChecker,
  layoutRegistry: TypedObjectLayoutRegistry,
  literal: ts.ObjectLiteralExpression,
): string | null {
  for (const property of literal.properties) {
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) return null;
    if (propertyKeyText(property.name, checker) === null) return null;
  }
  const type = objectLiteralType(checker, literal);
  if (isArrayLikeType(checker, type) || isMethodBearingObjectType(checker, type)) return null;
  return resolveTypedObjectLayout(checker, layoutRegistry, type)?.layoutId ?? null;
}

/**
 * Whether `expression` always evaluates to an object created with this layout,
 * so a typed access needs no shape guard: an object literal typed with the
 * layout, a `const` initialized with one, a call of a function declaration
 * whose every `return` is one, or a conditional of two. Anything else (a
 * parameter, a cast, a property, a `let`) may hold a wider object of the same
 * structural type and keeps the guard (KNOWN_ISSUES §178).
 */
function hasExactLayoutOrigin(
  checker: ts.TypeChecker,
  layoutRegistry: TypedObjectLayoutRegistry,
  expression: ts.Expression,
  layoutId: string,
  visiting: Set<ts.Node> = new Set(),
): boolean {
  let node = expression;
  while (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) node = node.expression;
  if (visiting.has(node) || visiting.size > 16) return false;
  visiting.add(node);
  if (ts.isObjectLiteralExpression(node)) {
    return objectLiteralLayoutId(checker, layoutRegistry, node) === layoutId;
  }
  if (ts.isConditionalExpression(node)) {
    return hasExactLayoutOrigin(checker, layoutRegistry, node.whenTrue, layoutId, visiting) &&
      hasExactLayoutOrigin(checker, layoutRegistry, node.whenFalse, layoutId, visiting);
  }
  if (ts.isIdentifier(node)) {
    const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      !declaration.initializer ||
      (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) === 0
    ) {
      return false;
    }
    return hasExactLayoutOrigin(checker, layoutRegistry, declaration.initializer, layoutId, visiting);
  }
  if (ts.isCallExpression(node)) {
    const declaration = checker.getResolvedSignature(node)?.getDeclaration();
    if (!declaration || !ts.isFunctionDeclaration(declaration) || !declaration.body) return false;
    if (declaration.typeParameters || declaration.asteriskToken || declaration.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) {
      return false;
    }
    const returns: ts.Expression[] = [];
    let bare = false;
    const visit = (child: ts.Node): void => {
      if (ts.isFunctionLike(child) || ts.isClassLike(child)) return;
      if (ts.isReturnStatement(child)) {
        if (child.expression) returns.push(child.expression);
        else bare = true;
      }
      ts.forEachChild(child, visit);
    };
    ts.forEachChild(declaration.body, visit);
    if (bare || returns.length === 0) return false;
    return returns.every((value) => hasExactLayoutOrigin(checker, layoutRegistry, value, layoutId, visiting));
  }
  return false;
}

function resolveMemberFields(
  checkers: SourceCheckers,
  layoutRegistry: TypedObjectLayoutRegistry,
  node: IRMemberAccess,
): MemberResolve | null {
  if (isSyntheticMemberReceiver(node)) return null;
  const astNode = memberSourceOf(node);
  if (!astNode) return null;
  const localChecker = checkers.get(astNode.getSourceFile().fileName);
  if (!localChecker) return null;

  let objectExpr: ts.Expression;
  let propertyNames: string[] | null = null;
  if (ts.isPropertyAccessExpression(astNode)) {
    objectExpr = astNode.expression;
    propertyNames = [astNode.name.text];
  } else if (ts.isElementAccessExpression(astNode)) {
    objectExpr = astNode.expression;
    propertyNames = staticPropertiesFromElementAccess(localChecker, astNode);
  } else {
    return null;
  }
  if (!propertyNames || propertyNames.length === 0) return null;

  const objectType = localChecker.getTypeAtLocation(objectExpr);
  // `Panel | undefined`, the receiver of `panel?.grow()`, is a class all the same.
  const present = localChecker.getNonNullableType(objectType);
  if (isClassLikeType(localChecker.getApparentType(present))) {
    return null;
  }
  if (isArrayLikeType(localChecker, present)) {
    return null;
  }
  if (isMethodBearingObjectType(localChecker, present)) {
    return null;
  }
  const layout = resolveTypedObjectLayout(localChecker, layoutRegistry, objectType);
  if (!layout) return null;

  // TypeScript is structural: an object with another layout can hold this type
  // (a wider object, a class instance). The access carries the layout's shape so
  // the emitter checks it, unless the object provably has it (KNOWN_ISSUES §178).
  const internal = internalRuntimeTypeName(objectType) !== null && !isTypeCast(objectExpr);
  const guarded = !internal && !hasExactLayoutOrigin(localChecker, layoutRegistry, objectExpr, layout.layoutId);
  const shapeKeys = guarded ? layout.fields.map((entry) => entry.name) : undefined;
  const shapePresence = guarded
    ? layout.fields.map((entry) =>
      entry.optional && typeof entry.presenceWordOffset === "number" && typeof entry.presenceBit === "number"
        ? { wordOffset: entry.presenceWordOffset, bit: entry.presenceBit }
        : null,
    )
    : undefined;
  const fields: FieldResolve[] = [];
  for (const propertyName of propertyNames) {
    const field = resolveFieldLayout(layout, propertyName);
    if (!field) return null;
    fields.push(guarded ? { ...fieldResolveFromLayout(layout, field), shapeKeys, shapePresence } : fieldResolveFromLayout(layout, field));
  }

  return {
    layoutId: layout.layoutId,
    textKey: ts.isElementAccessExpression(astNode) && isTextUnion(localChecker.getTypeAtLocation(astNode.argumentExpression)),
    fields,
  };
}

function isTextUnion(type: ts.Type): boolean {
  return type.isUnion() && type.types.every((part) => (part.flags & ts.TypeFlags.StringLiteral) !== 0);
}

/**
 * Tipo do parametro de props do componente em `<Componente ... />`.
 *
 * O literal de props que o lowerer sintetiza NAO existe no fonte (o no e um
 * `JsxAttributes`), e a lista de atributos so tem o que foi ESCRITO na chamada.
 * Se o componente declara prop opcional e a chamada a omite, tipar pelo no
 * daria um layout sem a palavra de presenca — enquanto o corpo do componente le
 * os campos pelos offsets da interface declarada, que TEM a palavra. O
 * resultado e leitura deslocada de um slot (campo errado, ou fora do objeto).
 *
 * Por isso a fonte da verdade aqui e a assinatura resolvida do componente.
 */
function jsxComponentPropsType(
  checker: ts.TypeChecker,
  attrs: ts.JsxAttributes,
): ts.Type | undefined {
  const parent = attrs.parent;
  if (!ts.isJsxSelfClosingElement(parent) && !ts.isJsxOpeningElement(parent)) return undefined;
  const signature = checker.getResolvedSignature(parent);
  const parameter = signature?.parameters[0];
  if (!parameter) return checker.getContextualType(attrs) ?? undefined;
  return checker.getTypeOfSymbolAtLocation(parameter, parent);
}

/** Where each written property went in `ordered`; the fields nobody wrote come last. */
function writtenPositions(node: IRObjectLiteral, ordered: IRObjectLiteral["properties"]): number[] {
  const place = new Map(ordered.map((property, index) => [property.key, index]));
  const positions = new Set<number>();
  for (const index of writtenOrder(node)) {
    const at = place.get(node.properties[index]?.key ?? "");
    if (at !== undefined) positions.add(at);
  }
  return [...positions, ...ordered.keys().filter((index) => !positions.has(index))];
}

function resolveTypedObjectLiteral(
  checkers: SourceCheckers,
  layoutRegistry: TypedObjectLayoutRegistry,
  node: IRObjectLiteral,
): IRObjectLiteral {
  // The props of `<Component ... />` come from its attributes; any other literal, from one in the source.
  const source = sourceNodeOf(node.loc);
  const jsxAttrs = node.jsxComponentProps === true && source !== undefined && ts.isJsxAttributes(source) ? source : undefined;
  const astNode = jsxAttrs ?? (source !== undefined && (node.objectRest === true || ts.isObjectLiteralExpression(source)) ? source : undefined);
  if (!astNode) return node;
  const localChecker = checkers.get(astNode.getSourceFile().fileName);
  if (!localChecker) return node;

  const objectType = node.objectRest === true ? localChecker.getTypeAtLocation(astNode)
    : ts.isObjectLiteralExpression(astNode) ? objectLiteralType(localChecker, astNode)
    : ts.isJsxAttributes(astNode) ? jsxComponentPropsType(localChecker, astNode) : undefined;
  if (!objectType) return node;
  if (isArrayLikeType(localChecker, objectType)) {
    return node;
  }
  if (isMethodBearingObjectType(localChecker, objectType)) {
    return node;
  }
  // Its `get` and `set` are no field: a type that has the field finds them by name, as it does any object of another shape.
  if (ts.isObjectLiteralExpression(astNode) && astNode.properties.some(isLiteralAccessor)) return node;
  if (ts.isObjectLiteralExpression(astNode) && writesAfterDictionary(localChecker, astNode) && internalRuntimeTypeName(objectType) === null) return node;
  const layout = resolveTypedObjectLayout(localChecker, layoutRegistry, objectType);
  if (!layout) return node;

  const valueByKey = new Map<string, IRNode>();
  for (const property of node.properties) {
    if (!valueByKey.has(property.key)) {
      valueByKey.set(property.key, property.value);
    }
  }

  const orderedProperties: IRObjectLiteral["properties"] = [];
  const fields = layout.fields.map((field) => {
    const present = valueByKey.has(field.name);
    const value =
      valueByKey.get(field.name) ??
      ({
        kind: "UndefinedLiteral",
        loc: node.loc,
      } as const);
    orderedProperties.push({
      key: field.name,
      value,
    });
    return {
      ...fieldResolveFromLayout(layout, field),
      key: field.name,
      present,
    };
  });

  return {
    ...node,
    properties: orderedProperties,
    writtenOrder: writtenPositions(node, orderedProperties),
    typedLayout: {
      layoutId: layout.layoutId,
      fieldCount: layout.fields.length,
      presenceWordCount: layout.presenceWordCount,
      fields,
    },
  };
}

/** T's shape for `__ntsc_layout_is_native<T>(v)`; T must have a typed layout. */
function resolveLayoutIsShape(
  checkers: SourceCheckers,
  layoutRegistry: TypedObjectLayoutRegistry,
  node: Extract<IRNode, { kind: "Call" }>,
): NonNullable<Extract<IRNode, { kind: "Call" }>["layoutShape"]> {
  const source = sourceExpressionOf(node), call = source !== null && ts.isCallExpression(source) ? source : undefined;
  const typeNode = call?.typeArguments?.[0];
  const where = `${node.loc?.file ?? "?"}:${node.loc?.line ?? "?"}:${(node.loc?.column ?? 0) + 1}`;
  const localChecker = call && checkers.get(call.getSourceFile().fileName);
  if (!call || !typeNode || !localChecker) {
    throw new Error(`[compile] [layout] ${NATIVE_LAYOUT_IS_INTRINSIC} precisa de um argumento de tipo (${where})`);
  }
  const layout = resolveTypedObjectLayout(localChecker, layoutRegistry, localChecker.getTypeFromTypeNode(typeNode));
  if (!layout) {
    throw new Error(`[compile] [layout] ${NATIVE_LAYOUT_IS_INTRINSIC}: o tipo não tem layout tipado (${where})`);
  }
  return {
    keys: layout.fields.map((entry) => entry.name),
    presence: layout.fields.map((entry) =>
      entry.optional && typeof entry.presenceWordOffset === "number" && typeof entry.presenceBit === "number"
        ? { wordOffset: entry.presenceWordOffset, bit: entry.presenceBit }
        : null,
    ),
  };
}

function dispatchFrom(resolved: MemberResolve): IRTypedFieldDispatch {
  return {
    layoutId: resolved.fields[0]?.layoutId ?? "",
    cases: resolved.fields,
    ...(resolved.textKey ? { textKey: true } : {}),
  };
}

function transformNode(
  checkers: SourceCheckers,
  layoutRegistry: TypedObjectLayoutRegistry,
  node: IRNode,
  resolveFields = true,
): IRNode {
  switch (node.kind) {
    case "Binary": {
      const left = transformNode(checkers, layoutRegistry, node.left, resolveFields);
      const right = transformNode(checkers, layoutRegistry, node.right, resolveFields);
      const rewritten: IRNode = {
        ...node,
        left,
        right,
      };
      return rewritten;
    }
    case "Unary":
      return {
        ...node,
        operand: transformNode(checkers, layoutRegistry, node.operand, resolveFields),
      };
    case "Conditional":
      return {
        ...node,
        condition: transformNode(checkers, layoutRegistry, node.condition, resolveFields),
        consequent: transformNode(checkers, layoutRegistry, node.consequent, resolveFields),
        alternate: transformNode(checkers, layoutRegistry, node.alternate, resolveFields),
      };
    case "NullishCoalescing":
      return {
        ...node,
        left: transformNode(checkers, layoutRegistry, node.left, resolveFields),
        right: transformNode(checkers, layoutRegistry, node.right, resolveFields),
      };
    case "Call":
      return {
        ...node,
        ...(node.callee.kind === "Identifier" && node.callee.name === NATIVE_LAYOUT_IS_INTRINSIC
          ? { layoutShape: resolveLayoutIsShape(checkers, layoutRegistry, node) }
          : {}),
        callee: transformNode(checkers, layoutRegistry, node.callee, resolveFields),
        args: node.args.map((arg) => transformNode(checkers, layoutRegistry, arg, resolveFields)),
        thisArg: node.thisArg
          ? transformNode(checkers, layoutRegistry, node.thisArg, resolveFields)
          : undefined,
      };
    case "TemplateLiteral":
      return {
        ...node,
        expressions: node.expressions.map((expr) =>
          transformNode(checkers, layoutRegistry, expr, resolveFields)
        ),
      };
    case "TaggedTemplate":
      return {
        ...node,
        tag: transformNode(checkers, layoutRegistry, node.tag, resolveFields),
        expressions: node.expressions.map((expr) =>
          transformNode(checkers, layoutRegistry, expr, resolveFields)
        ),
      };
    case "ObjectLiteral":
      return resolveTypedObjectLiteral(checkers, layoutRegistry, {
        ...node,
        properties: node.properties.map((property) => ({
          key: property.key,
          value: transformNode(checkers, layoutRegistry, property.value, resolveFields),
        })),
      });
    case "ArrayLiteral":
      return {
        ...node,
        elements: node.elements.map((element) =>
          transformNode(checkers, layoutRegistry, element, resolveFields)
        ),
      };
    case "Closure":
      return {
        ...node,
        environment: transformNode(checkers, layoutRegistry, node.environment, resolveFields),
      };
    case "MemberAccess": {
      const object = transformNode(checkers, layoutRegistry, node.object, resolveFields);
      const property = typeof node.property === "string"
        ? node.property
        : transformNode(checkers, layoutRegistry, node.property, resolveFields);
      if (!resolveFields) {
        return { ...node, object, property, receiverType: receiverTypeProof(checkers, node) ?? node.receiverType };
      }
      const resolved = resolveMemberFields(checkers, layoutRegistry, node);
      if (!resolved) {
        return { ...node, object, property, receiverType: receiverTypeProof(checkers, node) ?? node.receiverType };
      }
      if (resolved.fields.length > 1) {
        return {
          ...node,
          object,
          property,
          typedDispatch: dispatchFrom(resolved),
        };
      }
      const direct = resolved.fields[0]!;
      return {
        kind: "LoadField",
        object,
        ...direct,
        ...(node.numberField === true ? { numberField: true as const } : {}),
        loc: node.loc,
      };
    }
    case "Assignment": {
      const value = transformNode(checkers, layoutRegistry, node.value, resolveFields);
      if (node.target.kind === "MemberAccess") {
        const object = transformNode(checkers, layoutRegistry, node.target.object, resolveFields);
        if (resolveFields) {
          const resolved = resolveMemberFields(checkers, layoutRegistry, node.target);
          if (resolved && node.op === "assign") {
            const source = sourceNodeOf(node.loc), isDeleteLowered = source !== undefined && ts.isDeleteExpression(source);
            if (resolved.fields.length === 1 && isDeleteLowered) {
              const direct = resolved.fields[0]!;
              if (!direct.optional) {
                throw new Error(
                  `[lower] delete só é permitido em campo opcional: ${direct.field} at ${node.loc?.file ?? "unknown"}:${node.loc?.line ?? "?"}:${(node.loc?.column ?? 0) + 1}`,
                );
              }
              return {
                kind: "ClearPresence",
                object,
                ...direct,
                clearSlotToUndefined: true,
                loc: node.loc,
              };
            }
            if (resolved.fields.length === 1) {
              const direct = resolved.fields[0]!;
              return {
                kind: "StoreField",
                object,
                value,
                ...direct,
                loc: node.loc,
              };
            }
            return {
              ...node,
              target: {
                ...node.target,
                object,
                property: typeof node.target.property === "string"
                  ? node.target.property
                  : transformNode(checkers, layoutRegistry, node.target.property, resolveFields),
                typedDispatch: dispatchFrom(resolved),
              },
              value,
            };
          }
        }
        return {
          ...node,
          target: {
            ...node.target,
            receiverType: receiverTypeProof(checkers, node.target) ?? node.target.receiverType,
            object,
            property: typeof node.target.property === "string"
              ? node.target.property
              : transformNode(checkers, layoutRegistry, node.target.property, resolveFields),
          },
          value,
        } satisfies IRAssignment;
      }
      return { ...node, value };
    }
    case "PrefixIncDec":
    case "PostfixIncDec":
      if (node.target.kind === "MemberAccess") {
        const object = transformNode(checkers, layoutRegistry, node.target.object, resolveFields);
        const property = typeof node.target.property === "string"
          ? node.target.property
          : transformNode(checkers, layoutRegistry, node.target.property, resolveFields);
        const resolved = resolveFields
          ? resolveMemberFields(checkers, layoutRegistry, node.target)
          : null;
        return {
          ...node,
          target: {
            ...node.target,
            receiverType: receiverTypeProof(checkers, node.target) ?? node.target.receiverType,
            object,
            property,
            typedDispatch:
              resolved && resolved.fields.length > 0
                ? dispatchFrom(resolved)
                : node.target.typedDispatch,
          },
        };
      }
      return node;
    default:
      return node;
  }
}

function transformStatement(
  checkers: SourceCheckers,
  layoutRegistry: TypedObjectLayoutRegistry,
  stmt: TopLevelStmt,
): TopLevelStmt {
  switch (stmt.kind) {
    case "decl":
      {
        const initializer = transformNode(checkers, layoutRegistry, stmt.initializer);
        return {
          ...stmt,
          initializer,
        };
      }
    case "expr":
      if (
        stmt.ir.kind === "Assignment" &&
        stmt.ir.op === "assign" &&
        stmt.ir.target.kind === "Identifier"
      ) {
        const value = transformNode(checkers, layoutRegistry, stmt.ir.value);
        return {
          ...stmt,
          ir: {
            ...stmt.ir,
            value,
          },
        };
      }
      return {
        ...stmt,
        ir: transformNode(checkers, layoutRegistry, stmt.ir),
      };
    case "if":
      {
        const condition = transformNode(checkers, layoutRegistry, stmt.condition);
        const thenBody = stmt.then.map((child) =>
          transformStatement(checkers, layoutRegistry, child)
        );
        const elseBody = stmt.else?.map((child) =>
          transformStatement(checkers, layoutRegistry, child)
        );
        return {
          ...stmt,
          condition,
          then: thenBody,
          else: elseBody,
        };
      }
    case "for":
      {
        const init = stmt.init.map((child) => transformStatement(checkers, layoutRegistry, child));
        const condition = transformNode(checkers, layoutRegistry, stmt.condition);
        const update = stmt.update ? transformNode(checkers, layoutRegistry, stmt.update) : null;
        const body = stmt.body.map((child) => transformStatement(checkers, layoutRegistry, child));
        return {
          ...stmt,
          init,
          condition,
          update,
          body,
        };
      }
    case "forIn":
      {
        const object = transformNode(checkers, layoutRegistry, stmt.object, false);
        const body = stmt.body.map((child) =>
          transformStatement(checkers, layoutRegistry, child)
        );
        return {
          ...stmt,
          object,
          body,
        };
      }
    case "forOf":
      {
        const iterable = transformNode(checkers, layoutRegistry, stmt.iterable, false);
        const body = stmt.body.map((child) =>
          transformStatement(checkers, layoutRegistry, child)
        );
        return {
          ...stmt,
          iterable,
          body,
        };
      }
    case "while":
    case "doWhile":
      {
        const condition = transformNode(checkers, layoutRegistry, stmt.condition);
        const body = stmt.body.map((child) => transformStatement(checkers, layoutRegistry, child));
        return {
          ...stmt,
          condition,
          body,
        };
      }
    case "switch":
      {
        const discriminant = transformNode(checkers, layoutRegistry, stmt.discriminant);
        const clauses = stmt.clauses.map((clause) =>
          clause.type === "case"
            ? {
                ...clause,
                value: transformNode(checkers, layoutRegistry, clause.value),
                body: clause.body.map((child) => transformStatement(checkers, layoutRegistry, child)),
              }
            : {
                ...clause,
                body: clause.body.map((child) => transformStatement(checkers, layoutRegistry, child)),
              }
        );
        return {
          ...stmt,
          discriminant,
          clauses,
        };
      }
    case "try":
      {
        const tryBody = stmt.tryBody.map((child) =>
          transformStatement(checkers, layoutRegistry, child)
        );
        const catchClause = stmt.catchClause
          ? {
              ...stmt.catchClause,
              body: stmt.catchClause.body.map((child) =>
                transformStatement(checkers, layoutRegistry, child)
              ),
            }
          : undefined;
        const finallyBlock = stmt.finallyBlock?.map((child) =>
          transformStatement(checkers, layoutRegistry, child)
        );
        return {
          ...stmt,
          tryBody,
          catchClause,
          finallyBlock,
        };
      }
    case "throw":
      return {
        ...stmt,
        expression: transformNode(checkers, layoutRegistry, stmt.expression),
      };
    case "function":
      {
        const body = stmt.body.map((child) =>
          transformStatement(checkers, layoutRegistry, child)
        );
        return {
          ...stmt,
          body,
        };
      }
    case "return":
      return {
        ...stmt,
        value: stmt.value ? transformNode(checkers, layoutRegistry, stmt.value) : undefined,
      };
    case "break":
    case "continue":
      return stmt;
  }
}

export function resolveTypedLayoutPass(params: {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  checkerByFile?: Map<string, ts.TypeChecker>;
  orderedSources: readonly ts.SourceFile[];
  /** Geometria de slot do alvo (armv7 usa palavras de presenca de 32 bits). */
  arch?: string;
}): TopLevelStmt[] {
  const layoutRegistry = createTypedObjectLayoutRegistry(slotLayoutForArch(params.arch));
  const checkers: SourceCheckers = new Map(
    params.orderedSources.map((source) => [source.fileName, params.checkerByFile?.get(source.fileName) ?? params.checker]),
  );
  assertInternalLayoutFlows(checkers, layoutRegistry, params.orderedSources);
  return params.statements.map((stmt) =>
    transformStatement(checkers, layoutRegistry, stmt)
  );
}
