/**
 * What the system declares is written for every name in the text of the program, so that the checker sees each member the program may mean. Most of
 * those names are of something else: `removeItem` of a store writes the one of `NSMenu`, which brings the items, their views and their images. After
 * the check the types say who reads what, and what nobody reaches of those files is not compiled (KNOWN_ISSUES §670). The checker still knows all
 * of it, so nothing here turns into an error or into a missing method.
 */
import ts from "typescript";

/** What the language itself reads of an object, without a name in the program. */
const READ_BY_THE_LANGUAGE = ["constructor", "then", "toJSON", "toString", "valueOf"];

const textOf = (name: ts.Node | undefined): string | undefined => name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined;
/** `({ title } = window)` reads a name; any other object only has it. */
function isTakenApart(node: ts.Node): boolean {
  const { parent } = node;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) return parent.left === node || isTakenApart(parent);
  if (ts.isForOfStatement(parent)) return parent.initializer === node;
  return (ts.isPropertyAssignment(parent) || ts.isObjectLiteralExpression(parent) || ts.isArrayLiteralExpression(parent) || ts.isSpreadElement(parent) || ts.isParenthesizedExpression(parent)) && isTakenApart(parent);
}
const inside = (name: ts.Expression): ts.Expression => ts.isParenthesizedExpression(name) ? inside(name.expression) : name;

/**
 * The statements and the members of `files` that no source of the program reaches: a member counts as read when its name is read of a value that
 * may be of the system. `files` have only declarations, which do nothing by being there, and calls, which stay.
 */
export function unreachedOf(program: ts.Program, sources: readonly ts.SourceFile[], files: ReadonlySet<string>): ReadonlySet<ts.Node> {
  const unreached = new Set<ts.Node>(), own = sources.filter((source) => files.has(source.fileName));
  if (own.length === 0) return unreached;
  const checker = program.getTypeChecker(), isOwn = (node: ts.Node): boolean => files.has(node.getSourceFile().fileName);

  /** The declarations of the files by name, and the members of each class with those of its bases. */
  const declared = new Map<string, ts.Statement[]>(), renamed = new Map<string, string[]>(), members = new Set<string>(), classes: ts.ClassDeclaration[] = [];
  const declare = (name: string, statement: ts.Statement): void => { declared.set(name, [...declared.get(name) ?? [], statement]); };
  for (const source of own) for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) for (const { name } of statement.declarationList.declarations) { if (ts.isIdentifier(name)) declare(name.text, statement); }
    else if (ts.isClassDeclaration(statement) && statement.name !== undefined) {
      declare(statement.name.text, statement);
      classes.push(statement);
      for (const member of statement.members) { const name = textOf(member.name); if (name !== undefined) members.add(name); }
    } else if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) declare(statement.name.text, statement);
    else if (ts.isExportDeclaration(statement) && statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause)) {
      for (const { propertyName, name } of statement.exportClause.elements) if (propertyName !== undefined) renamed.set(name.text, [...renamed.get(name.text) ?? [], propertyName.text]);
    }
  }
  const sides = classes.flatMap((one) => {
    const symbol = one.name === undefined ? undefined : checker.getSymbolAtLocation(one.name);
    return symbol === undefined ? [] : [checker.getDeclaredTypeOfSymbol(symbol), checker.getTypeOfSymbol(symbol)].map((type) => new Set(checker.getPropertiesOfType(type).map((property) => property.name)));
  });

  /** What the program adds to an object of the system: the members of a class over one of its classes, and the other sides of an intersection. */
  const added = new Set<string>();
  const isOfOwn = (type: ts.Type): boolean => checker.getPropertiesOfType(type).some((property) => property.declarations?.some(isOwn) === true);
  /** Whether what is read as `type` may be an object of the system: it is one, nothing is known of it, or one of them has all that it asks for. */
  const known = new Map<ts.Type, boolean>();
  const mayBe = (type: ts.Type): boolean => {
    const before = known.get(type);
    if (before !== undefined) return before;
    known.set(type, true);
    const whole = checker.getApparentType(checker.getNonNullableType(checker.getBaseConstraintOfType(type) ?? type)), indexed = checker.getIndexTypeOfType(whole, ts.IndexKind.String);
    const answer = (whole.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 || (whole.isUnion() ? whole.types.some(mayBe) : (() => {
      // No class is given where any text is a name, but for one of `any`.
      if ((whole.flags & ts.TypeFlags.Never) !== 0 || indexed !== undefined && (indexed.flags & ts.TypeFlags.Any) === 0) return false;
      const asked = checker.getPropertiesOfType(whole).filter((property) => (property.flags & ts.SymbolFlags.Optional) === 0).map((property) => property.name);
      return isOfOwn(whole) || sides.some((side) => asked.every((name) => side.has(name) || added.has(name)));
    })());
    known.set(type, answer);
    return answer;
  };

  const namesOf = (type: ts.Type): string[] => {
    const whole = checker.getApparentType(checker.getNonNullableType(checker.getBaseConstraintOfType(type) ?? type));
    return whole.isUnion() ? whole.types.flatMap(namesOf) : checker.getPropertiesOfType(whole).map((property) => property.name);
  };

  const read = new Set(READ_BY_THE_LANGUAGE), wanted = new Set<string>();
  /** Asked after the whole program was seen: what it adds counts in the answer. */
  const reads: { name: string; holder: ts.Node }[] = [];
  let isWhole = false;
  const note = (name: string | undefined, holder: ts.Node): void => { if (name !== undefined && members.has(name)) reads.push({ name, holder }); };
  /** One value with what all of `types` have. */
  const join = (types: readonly ts.Type[]): void => {
    // With two that anything can be, what one gives the other has no name here.
    if (types.filter((type) => (type.flags & ts.TypeFlags.TypeParameter) !== 0 && namesOf(type).length === 0).length > 1) isWhole = true;
    if (types.some((type) => (type.flags & ts.TypeFlags.TypeParameter) !== 0 || isOfOwn(checker.getApparentType(type)))) for (const type of types) if (!isOfOwn(type)) for (const name of namesOf(type)) added.add(name);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node)) note(node.name.text, node.expression);
    else if (ts.isElementAccessExpression(node)) {
      const at = inside(node.argumentExpression), name = textOf(at);
      if (name !== undefined && !ts.isIdentifier(at)) note(name, node.expression);
      // By a name that is only known while it runs, any that the type has is read, and all of them of a value of which nothing is known.
      else if (!checker.isTypeAssignableTo(checker.getTypeAtLocation(at), checker.getNumberType())) {
        const type = checker.getTypeAtLocation(node.expression);
        if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) isWhole = true;
        else for (const property of namesOf(type)) note(property, node.expression);
      }
    } else if (ts.isObjectBindingPattern(node)) for (const one of node.elements) note(textOf(one.propertyName ?? one.name), node);
    else if (ts.isObjectLiteralExpression(node)) {
      if (isTakenApart(node)) for (const one of node.properties) note(textOf(one.name), node);
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword) note(textOf(inside(node.left)), node.right);
    else if (ts.isClassLike(node) && node.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword) === true) {
      // A class of the program over one of the system answers what the system asks by the same names.
      const type = checker.getTypeAtLocation(node);
      if (isOfOwn(type)) for (const { name } of checker.getPropertiesOfType(type)) added.add(name);
      for (const member of node.members) { const name = textOf(member.name); if (name !== undefined && members.has(name)) read.add(name); }
    } else if (ts.isIntersectionTypeNode(node)) join(node.types.map((one) => checker.getTypeFromTypeNode(one)));
    else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "assign") {
      if (node.arguments.some(ts.isSpreadElement)) isWhole = true;
      join(node.arguments.map((one) => checker.getTypeAtLocation(one)));
    } else if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) wanted.add((node.propertyName ?? node.name).text);
    else if (ts.isNamespaceImport(node) || ts.isNamespaceExport(node) || ts.isExportDeclaration(node) && node.exportClause === undefined || ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const from = ts.isCallExpression(node) ? node.arguments[0] : ts.isExportDeclaration(node) ? node.moduleSpecifier : ts.isNamespaceExport(node) ? node.parent.moduleSpecifier : node.parent.parent.moduleSpecifier;
      const symbol = from === undefined ? undefined : checker.getSymbolAtLocation(from);
      if (symbol === undefined || symbol.declarations?.some(isOwn) === true) isWhole = true;
    }
    ts.forEachChild(node, visit);
  };
  for (const source of sources) if (!files.has(source.fileName)) visit(source);
  if (isWhole) return unreached;
  for (const { name, holder } of reads) if (!read.has(name) && mayBe(checker.getTypeAtLocation(holder))) read.add(name);

  // From what the program names, what each thing that stays names in its turn.
  const kept = new Set<ts.Node>(), follow = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) return;
    if (ts.isPropertyAccessExpression(node)) read.add(node.name.text);
    else if (ts.isBindingElement(node)) { const name = textOf(node.propertyName ?? node.name); if (name !== undefined) read.add(name); }
    else if (ts.isIdentifier(node)) wanted.add(node.text);
    ts.forEachChild(node, follow);
  };
  const keep = (node: ts.Node): boolean => {
    if (kept.has(node)) return false;
    kept.add(node);
    return true;
  };
  const stays = (member: ts.ClassElement): boolean => { const name = textOf(member.name); return name === undefined || ts.isPropertyDeclaration(member) || read.has(name); };
  for (const source of own) for (const statement of source.statements) if (ts.isExpressionStatement(statement)) follow(statement);
  for (let grew = true; grew;) {
    grew = false;
    for (const name of [...wanted]) for (const inFile of renamed.get(name) ?? []) wanted.add(inFile);
    for (const name of [...wanted]) for (const statement of declared.get(name) ?? []) {
      if (keep(statement)) {
        grew = true;
        if (!ts.isClassDeclaration(statement)) follow(statement);
        else for (const clause of statement.heritageClauses ?? []) for (const base of clause.types) follow(base.expression);
      }
      if (ts.isClassDeclaration(statement)) for (const member of statement.members) if (stays(member) && keep(member)) { grew = true; follow(member); }
    }
  }
  for (const statement of [...declared.values()].flat()) {
    if (!kept.has(statement)) unreached.add(statement);
    else if (ts.isClassDeclaration(statement)) for (const member of statement.members) if (!kept.has(member)) unreached.add(member);
  }
  return unreached;
}
