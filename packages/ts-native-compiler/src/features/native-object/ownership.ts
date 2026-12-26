/**
 * Who gives back the reference of each object of the system that a program makes.
 *
 * Every member of a class that extends `NativeObject` returns a new object, so each such expression makes exactly one
 * reference. When the checker proves that the value never leaves the scope that made it, the scope gives it back; all
 * the others belong to the collector. The proof follows the value from the expression to each of its uses, and
 * anything it does not know counts as leaving: a wrong answer can only make an object live longer.
 */
import ts from "typescript";
import type { OwnershipPlan } from "../../parser/ownership.ts";

export const NATIVE_OBJECT_CLASS = "NativeObject";

type FunctionNode = ts.FunctionLikeDeclaration;

class OwnershipAnalysis {
  private readonly holds = new Map<ts.Node, string>();
  private readonly scopes = new Map<ts.Node, string[]>();
  private readonly escapes = new Set<ts.Node>();
  private readonly parameters = new Map<ts.ParameterDeclaration, boolean>();
  private readonly nativeClasses = new Map<ts.ClassLikeDeclaration, boolean>();
  private readonly identifiers = new Map<ts.SourceFile, Map<string, ts.Identifier[]>>();
  private readonly checker: ts.TypeChecker;
  private readonly base: ts.SourceFile;

  constructor(checker: ts.TypeChecker, base: ts.SourceFile) {
    this.checker = checker;
    this.base = base;
  }

  plan(sources: readonly ts.SourceFile[], collected: boolean): OwnershipPlan {
    for (const source of sources) if (source !== this.base) this.visit(source);
    return { holds: this.holds, scopes: this.scopes, escapes: this.escapes, collected };
  }

  private visit(node: ts.Node): void {
    if (ts.isClassLike(node) && this.isNativeClass(node)) return this.visitNative(node, false);
    if (ts.isTypeNode(node)) return;
    if (this.makesObject(node)) this.place(node);
    ts.forEachChild(node, (child) => this.visit(child));
  }

  /**
   * The generated classes hand what they make to whoever called them. Only the items of a list have nobody: each is made
   * by a function that a member gives to the runtime, and the list goes wherever the program takes it.
   */
  private visitNative(node: ts.Node, isItem: boolean): void {
    if (ts.isTypeNode(node)) return;
    if (isItem && this.makesObject(node)) this.escapes.add(node);
    ts.forEachChild(node, (child) => this.visitNative(child, isItem || ts.isArrowFunction(node)));
  }

  private place(node: ts.Expression): void {
    // A generator that nobody finishes never reaches its `finally`.
    const scope = releaseScope(node);
    if (scope === null || isGenerator(owningFunction(node)) || !this.isConfined(node)) {
      this.escapes.add(node);
      return;
    }
    const name = `__ntsc_owned_${this.holds.size}`;
    this.holds.set(node, name);
    const names = this.scopes.get(scope);
    if (names) names.push(name);
    else this.scopes.set(scope, [name]);
  }

  /** `value.member`, `value.member(...)`, `Class.member(...)` or `new Class(...)` of a native class, with an object of the system as its value. */
  private makesObject(node: ts.Node): node is ts.Expression {
    if (ts.isNewExpression(node)) return this.isNativeMember(node) && this.isNativeType(this.checker.getTypeAtLocation(node));
    if (ts.isCallExpression(node)) return this.isNativeMember(node) && this.isNativeType(this.checker.getTypeAtLocation(node));
    if (!ts.isPropertyAccessExpression(node)) return false;
    if (ts.isCallExpression(node.parent) && node.parent.expression === node) return false;
    const symbol = this.checker.getSymbolAtLocation(node.name);
    const accessor = symbol?.declarations?.some((declaration) => ts.isGetAccessor(declaration) && this.isNativeClass(declaration.parent)) === true;
    return accessor && this.isNativeType(this.checker.getTypeAtLocation(node));
  }

  /** The call or `new` runs a member of a native class: it keeps by itself what it needs of its arguments. */
  private isNativeMember(call: ts.CallExpression | ts.NewExpression): boolean {
    const declaration = this.checker.getResolvedSignature(call)?.declaration;
    if (declaration !== undefined && ts.isClassLike(declaration.parent)) return this.isNativeClass(declaration.parent);
    // `new Class()` of a constructor that is only inherited.
    if (!ts.isNewExpression(call)) return false;
    return this.classOf(this.checker.getTypeAtLocation(call)).some((owner) => this.isNativeClass(owner));
  }

  private isNativeType(type: ts.Type): boolean {
    const parts = type.isUnion() ? type.types : [type];
    return parts.some((part) => this.classOf(part).some((owner) => this.isNativeClass(owner)));
  }

  private classOf(type: ts.Type): ts.ClassLikeDeclaration[] {
    const constraint = type.flags & ts.TypeFlags.TypeParameter ? this.checker.getBaseConstraintOfType(type) : type;
    return (constraint?.symbol?.declarations ?? []).filter(ts.isClassLike);
  }

  private isNativeClass(node: ts.Node): boolean {
    if (!ts.isClassLike(node)) return false;
    const known = this.nativeClasses.get(node);
    if (known !== undefined) return known;
    if (node.name?.text === NATIVE_OBJECT_CLASS && node.getSourceFile() === this.base) {
      this.nativeClasses.set(node, true);
      return true;
    }
    this.nativeClasses.set(node, false);
    const parent = node.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
    const native = parent !== undefined && this.symbolOf(parent)?.declarations?.some((declaration) => this.isNativeClass(declaration)) === true;
    this.nativeClasses.set(node, native);
    return native;
  }

  private symbolOf(node: ts.Node): ts.Symbol | undefined {
    const symbol = this.checker.getSymbolAtLocation(node);
    return symbol !== undefined && symbol.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(symbol) : symbol;
  }

  /** The value of `node` ends where it is used, without being stored, returned or handed to code that is not known. */
  private isConfined(node: ts.Expression): boolean {
    const parent = node.parent;
    if (ts.isParenthesizedExpression(parent) || ts.isNonNullExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent)) return this.isConfined(parent);
    if (ts.isExpressionStatement(parent) || ts.isIfStatement(parent) || ts.isWhileStatement(parent) || ts.isDoStatement(parent)) return true;
    if (ts.isForStatement(parent)) return true;
    if (ts.isPrefixUnaryExpression(parent) || ts.isTypeOfExpression(parent) || ts.isVoidExpression(parent)) return true;
    if (ts.isConditionalExpression(parent)) return parent.condition === node || this.isConfined(parent);
    if (ts.isBinaryExpression(parent)) return this.isConfinedInBinary(node, parent);
    if (ts.isPropertyAccessExpression(parent)) return this.isMemberUse(parent);
    if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) return parent.expression !== node && this.isConfinedArgument(node, parent);
    if (ts.isVariableDeclaration(parent)) return this.isConfinedVariable(parent);
    return false;
  }

  private isConfinedInBinary(node: ts.Expression, parent: ts.BinaryExpression): boolean {
    switch (parent.operatorToken.kind) {
      case ts.SyntaxKind.EqualsEqualsToken:
      case ts.SyntaxKind.EqualsEqualsEqualsToken:
      case ts.SyntaxKind.ExclamationEqualsToken:
      case ts.SyntaxKind.ExclamationEqualsEqualsToken:
        return true;
      case ts.SyntaxKind.InstanceOfKeyword:
        return parent.left === node;
      // What `a && b` gives of `a` is never an object.
      case ts.SyntaxKind.AmpersandAmpersandToken:
      case ts.SyntaxKind.CommaToken:
        return parent.left === node || this.isConfined(parent);
      case ts.SyntaxKind.BarBarToken:
      case ts.SyntaxKind.QuestionQuestionToken:
        return this.isConfined(parent);
      default:
        return false;
    }
  }

  /** `node.member` read, or called on the spot: a method taken as a value would carry the object. */
  private isMemberUse(access: ts.PropertyAccessExpression): boolean {
    const declarations = this.checker.getSymbolAtLocation(access.name)?.declarations ?? [];
    if (declarations.length === 0 || !declarations.every((declaration) => this.isNativeClass(declaration.parent))) return false;
    if (declarations.every((declaration) => ts.isGetAccessor(declaration) || ts.isSetAccessor(declaration))) return true;
    return ts.isCallExpression(access.parent) && access.parent.expression === access;
  }

  private isConfinedArgument(node: ts.Expression, call: ts.CallExpression | ts.NewExpression): boolean {
    const index = call.arguments?.indexOf(node) ?? -1;
    if (index < 0 || call.arguments?.some(ts.isSpreadElement)) return false;
    if (this.isNativeMember(call)) return true;
    if (!ts.isCallExpression(call)) return false;
    const target = this.calledFunction(call.expression);
    const parameter = target?.parameters[index];
    return parameter !== undefined && this.isConfinedParameter(parameter);
  }

  /** The one function that a call by name can run: a declaration, or a `const` that holds a function. */
  private calledFunction(callee: ts.Expression): FunctionNode | null {
    if (!ts.isIdentifier(callee)) return null;
    const declarations = this.symbolOf(callee)?.declarations ?? [];
    const only = declarations.length === 1 ? declarations[0]! : null;
    if (only === null) return null;
    const node = ts.isVariableDeclaration(only) && isConst(only) ? only.initializer : only;
    if (node === undefined || !(ts.isFunctionDeclaration(node) || ts.isArrowFunction(node))) return null;
    // A function that stops and goes on outlives the call that gave it the object.
    if (node.body === undefined || isGenerator(node) || isAsync(node)) return null;
    return node;
  }

  private isConfinedParameter(parameter: ts.ParameterDeclaration): boolean {
    const known = this.parameters.get(parameter);
    if (known !== undefined) return known;
    this.parameters.set(parameter, false);
    const confined = parameter.dotDotDotToken === undefined && ts.isIdentifier(parameter.name) && !isThis(parameter.name) &&
      this.usesAreConfined(parameter.name, parameter.parent);
    this.parameters.set(parameter, confined);
    return confined;
  }

  private isConfinedVariable(declaration: ts.VariableDeclaration): boolean {
    if (!ts.isIdentifier(declaration.name)) return false;
    const list = declaration.parent;
    if (!ts.isVariableDeclarationList(list) || (list.flags & ts.NodeFlags.BlockScoped) === 0 || (list.flags & ts.NodeFlags.Using) === ts.NodeFlags.Using) return false;
    if (!ts.isVariableStatement(list.parent) || ts.isSourceFile(list.parent.parent)) return false;
    return this.usesAreConfined(declaration.name, owningFunction(declaration));
  }

  private usesAreConfined(name: ts.Identifier, owner: ts.Node): boolean {
    const symbol = this.checker.getSymbolAtLocation(name);
    if (symbol === undefined) return false;
    for (const use of this.identifiersOf(name.getSourceFile(), name.text)) {
      if (use === name || this.checker.getSymbolAtLocation(use) !== symbol) continue;
      if (ts.isShorthandPropertyAssignment(use.parent) || ts.isExportSpecifier(use.parent)) return false;
      if (owningFunction(use) !== owner || isWrite(use) || !this.isConfined(use)) return false;
    }
    // `{ name }` answers with the symbol of the property.
    return !this.identifiersOf(name.getSourceFile(), name.text).some((use) =>
      ts.isShorthandPropertyAssignment(use.parent) && this.checker.getShorthandAssignmentValueSymbol(use.parent) === symbol);
  }

  private identifiersOf(source: ts.SourceFile, text: string): readonly ts.Identifier[] {
    let index = this.identifiers.get(source);
    if (index === undefined) {
      const found = new Map<string, ts.Identifier[]>();
      const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node)) {
          const same = found.get(node.text);
          if (same) same.push(node);
          else found.set(node.text, [node]);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      this.identifiers.set(source, index = found);
    }
    return index.get(text) ?? [];
  }
}

function isThis(name: ts.Identifier): boolean { return name.text === "this"; }
function isConst(declaration: ts.VariableDeclaration): boolean {
  return ts.isVariableDeclarationList(declaration.parent) && (declaration.parent.flags & ts.NodeFlags.BlockScoped) === ts.NodeFlags.Const;
}
function isWrite(use: ts.Identifier): boolean {
  return ts.isBinaryExpression(use.parent) && use.parent.left === use &&
    use.parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && use.parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
}
function isGenerator(node: ts.Node): boolean {
  return (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node)) && node.asteriskToken !== undefined;
}
function isAsync(node: FunctionNode): boolean {
  return ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) === true;
}
function owningFunction(node: ts.Node): ts.Node {
  for (let current = node.parent; ; current = current.parent) if (ts.isFunctionLike(current) || ts.isSourceFile(current)) return current;
}

/**
 * The scope that gives back what `node` makes: the innermost block around it, or the body of its arrow function. At
 * the top level of a module it is the whole statement. A declaration there has none: its objects live as long as the program.
 */
function releaseScope(node: ts.Expression): ts.Node | null {
  for (let child: ts.Node = node, current = node.parent; !ts.isSourceFile(current); child = current, current = current.parent) {
    if (ts.isBlock(current)) return current;
    if (ts.isClassLike(current) || ts.isParameter(current)) return null;
    if (ts.isArrowFunction(current)) return current.body === child ? current.body : null;
    if (ts.isFunctionLike(current)) return null;
    if (ts.isSourceFile(current.parent)) return ts.isVariableStatement(current) || ts.isExportAssignment(current) ? null : current;
  }
  return null;
}

export function planOwnership(params: { checker: ts.TypeChecker; base: ts.SourceFile; sources: readonly ts.SourceFile[]; collected: boolean }): OwnershipPlan {
  return new OwnershipAnalysis(params.checker, params.base).plan(params.sources, params.collected);
}
