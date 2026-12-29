/**
 * What of the program goes to other threads, found before the lowering.
 *
 * A task is the function given to background(), parallel() or worker(). A
 * thread has its own copy of the program (documentation/reference/THREADS.md),
 * so the task takes with it a copy of what it names: the variables around it
 * are captured by value, and the module's functions, classes and constants that
 * never change are made again in the thread. Everything else a task could reach
 * would be another value than the program's, silently, and is an error here
 * that says which variable and why.
 */
import ts from "typescript";
import { isNamedDeclaration } from "../../parser/enum.ts";
import { awaitsAt } from "../../parser/using.ts";

/** Null when a thread may read it after all. The types of a whole program say that: it is asked only for what a task reaches. */
export type WhyRefused = () => string | null;

export interface ThreadPlan {
  /** Each task written in the call, and the variables around it that it reads: one use of each. */
  captures: ReadonlyMap<ts.Node, readonly ts.Identifier[]>;
  /** Every function that is sent, those tasks included. */
  sent: ReadonlySet<ts.Node>;
  /** Those of `worker`: what one makes stays in its thread. */
  workers: ReadonlySet<ts.Node>;
  /** The names that the lowering gave to them. */
  names: Map<string, ts.Node>;
  /** Module variables that belong to the program's thread: no copy of the program may read them. */
  refused: ReadonlyMap<ts.Identifier, WhyRefused>;
  errors: string[];
}

const THREADS_MODULE = "native:threads";
const TASK_CALLS = new Set(["background", "parallel", "worker"]);

/** The modules whose functions only compute, write to the terminal or wait for the system by themselves. */
const MODULES_FOR_THREADS = new Set([
  "native:assert", "native:buffer", "native:console", "native:crypto", "native:date", "native:ffi", "native:json", "native:map", "native:mem",
  "native:objects", "native:os", "native:path", "native:performance", "native:querystring", "native:set", "native:string", "native:time",
  "native:ts", "native:u32", "native:url", "native:util",
]);
/** Names functions of the system; naming one computes nothing. */
const FOREIGN_MODULE = "native:ffi";
const FOREIGN_LIBRARY = "ForeignLibrary";
/** Only its functions that end in Sync. */
const FILES_MODULE = "native:fs";
/** The globals of ts-native-types and of the language that wait for the program's own loop, or belong to it. */
const GLOBALS_OF_THE_LOOP = new Set([
  "AbortController", "AbortSignal", "EventSource", "EventTarget", "Promise", "WebSocket", "clearImmediate", "clearInterval", "clearTimeout",
  "fetch", "process", "queueMicrotask", "setImmediate", "setInterval", "setTimeout",
]);
/** What gives another value each time it is asked. */
const CHANGING_GLOBALS = new Set(["Date", "performance", "crypto", "process"]);
const CHANGES_AN_ARRAY = new Set(["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"]);
const COLLECTIONS = new Set(["Map", "Set", "WeakMap", "WeakSet", "WeakRef", "Date", "RegExp", "Promise", "ArrayBuffer", "SharedArrayBuffer", "DataView"]);
const FROZEN_COLLECTIONS = new Set(["ReadonlyMap", "ReadonlySet", "RegExp"]);

function placeOf(node: ts.Node): string {
  const source = node.getSourceFile();
  const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return `${source.fileName}:${line + 1}:${character + 1}`;
}

function isInside(node: ts.Node, container: ts.Node): boolean {
  for (let at: ts.Node | undefined = node; at !== undefined; at = at.parent) if (at === container) return true;
  return false;
}

/** The statement of the module that a declaration is in, when no function, class or block is between them. */
function isOfModule(declaration: ts.Node): boolean {
  for (let at = declaration.parent; at !== undefined; at = at.parent) {
    if (ts.isSourceFile(at) || ts.isModuleBlock(at)) return true;
    if (ts.isFunctionLike(at) || ts.isClassLike(at) || ts.isBlock(at) || ts.isCaseBlock(at) || ts.isForStatement(at) || ts.isForOfStatement(at) || ts.isForInStatement(at) || ts.isCatchClause(at)) return false;
  }
  return false;
}

/** `native:x` when the declaration is inside `declare module "native:x"`. */
function moduleOf(declaration: ts.Declaration): string | null {
  for (let at: ts.Node | undefined = declaration; at !== undefined; at = at.parent) {
    if (ts.isModuleDeclaration(at) && ts.isStringLiteral(at.name)) return at.name.text;
  }
  return null;
}

function withoutWrapping(expression: ts.Expression): ts.Expression {
  let at = expression;
  while (ts.isParenthesizedExpression(at) || ts.isAsExpression(at) || ts.isSatisfiesExpression(at) || ts.isNonNullExpression(at)) at = at.expression;
  return at;
}

function isFunctionValue(expression: ts.Expression): expression is ts.ArrowFunction | ts.FunctionExpression {
  return ts.isArrowFunction(expression) || ts.isFunctionExpression(expression);
}

/** The variable at the start of `a`, `a.b`, `a[i].c`. */
function rootOf(expression: ts.Expression): ts.Identifier | null {
  let at = withoutWrapping(expression);
  while (ts.isPropertyAccessExpression(at) || ts.isElementAccessExpression(at)) at = withoutWrapping(at.expression);
  return ts.isIdentifier(at) ? at : null;
}

/** What an expression writes to, when it writes: `a = 1`, `a.b += 1`, `a[i]++`, `[a, b] = c`. */
function writtenBy(node: ts.Node): ts.Expression[] {
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    return node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken ? [node.operand] : [];
  }
  if (ts.isDeleteExpression(node)) return [node.expression];
  if (!ts.isBinaryExpression(node)) return [];
  if (node.operatorToken.kind < ts.SyntaxKind.FirstAssignment || node.operatorToken.kind > ts.SyntaxKind.LastAssignment) return [];
  const targets: ts.Expression[] = [];
  const collect = (target: ts.Expression): void => {
    const at = withoutWrapping(target);
    if (ts.isArrayLiteralExpression(at)) for (const element of at.elements) collect(ts.isSpreadElement(element) ? element.expression : element);
    else if (ts.isObjectLiteralExpression(at)) {
      for (const property of at.properties) {
        if (ts.isPropertyAssignment(property)) collect(property.initializer);
        else if (ts.isShorthandPropertyAssignment(property)) collect(property.name);
        else if (ts.isSpreadAssignment(property)) collect(property.expression);
      }
    } else if (ts.isBinaryExpression(at) && at.operatorToken.kind === ts.SyntaxKind.EqualsToken) collect(at.left);
    else targets.push(at);
  };
  collect(node.left);
  return targets;
}

class Planner {
  readonly captures = new Map<ts.Node, readonly ts.Identifier[]>();
  readonly sent = new Set<ts.Node>();
  readonly workers = new Set<ts.Node>();
  readonly errors: string[] = [];
  /** The functions, classes and constants already followed. */
  private readonly followed = new Set<ts.Node>();
  private readonly free = new Set<ts.Node>();
  /** The call whose task is being followed. */
  private call: ts.Node | null = null;

  constructor(private readonly checker: ts.TypeChecker) {}

  visit(source: ts.SourceFile): void {
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
      if (ts.isIdentifier(node)) {
        const name = this.taskCallOf(node);
        if (name !== null) this.visitUse(node, name);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  private fail(node: ts.Node, message: string): void {
    const at = placeOf(node);
    const via = this.call !== null && !isInside(node, this.call) ? ` (reached by the task at ${placeOf(this.call)})` : "";
    const error = `[threads] ${message} at ${at}${via}`;
    if (!this.errors.includes(error)) this.errors.push(error);
  }

  private symbolOf(node: ts.Identifier): ts.Symbol | undefined {
    const symbol = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
      ? this.checker.getShorthandAssignmentValueSymbol(node.parent)
      : this.checker.getSymbolAtLocation(node);
    return symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? this.checker.getAliasedSymbol(symbol) : symbol;
  }

  private taskCallOf(node: ts.Identifier): string | null {
    const declaration = this.symbolOf(node)?.declarations?.[0];
    if (declaration === undefined || !ts.isFunctionDeclaration(declaration) || moduleOf(declaration) !== THREADS_MODULE) return null;
    const name = declaration.name?.text;
    return name !== undefined && TASK_CALLS.has(name) ? name : null;
  }

  private visitUse(node: ts.Identifier, name: string): void {
    const callee = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : node;
    const call = callee.parent;
    this.call = call;
    if (!ts.isCallExpression(call) || call.expression !== callee) {
      this.fail(node, `\`${name}\` can only be called: the compiler has to see which function goes to the thread`);
      return;
    }
    const argument = call.arguments[name === "parallel" ? 1 : 0];
    if (argument === undefined) return;
    this.visitTask(name, withoutWrapping(argument));
    if (name === "parallel") this.checkItems(call.arguments[0]!);
    this.checkSignature(name, argument);
  }

  private send(name: string, task: ts.Node): void {
    this.sent.add(task);
    if (name === "worker") this.workers.add(task);
  }

  private visitTask(name: string, argument: ts.Expression): void {
    if (isFunctionValue(argument)) {
      this.send(name, argument);
      const captured = new Map<ts.Symbol, ts.Identifier>();
      this.follow(argument, captured);
      this.captures.set(argument, [...captured.values()]);
      return;
    }
    // A function of the module by its name: it has nothing around it to take.
    const declaration = ts.isIdentifier(argument) ? this.symbolOf(argument)?.valueDeclaration : undefined;
    if (declaration !== undefined && isOfModule(declaration)) {
      if (ts.isFunctionDeclaration(declaration) && declaration.body !== undefined) {
        this.send(name, declaration);
        this.follow(declaration, null);
        return;
      }
      if (ts.isVariableDeclaration(declaration) && this.isConst(declaration) && declaration.initializer !== undefined) {
        const value = withoutWrapping(declaration.initializer);
        if (isFunctionValue(value)) {
          this.send(name, value);
          this.follow(value, null);
          return;
        }
      }
    }
    this.fail(argument, `the task of \`${name}\` must be written in the call, or be a function of a module: \`${argument.getText()}\` is only known when the program runs`);
  }

  private checkItems(items: ts.Expression): void {
    const element = this.checker.getIndexTypeOfType(this.checker.getTypeAtLocation(items), ts.IndexKind.Number);
    if (element === undefined) return;
    const reason = this.unsendable(element);
    if (reason !== null) this.fail(items, `the items of \`parallel\` cannot go to another thread: ${reason}`);
  }

  private checkSignature(name: string, task: ts.Expression): void {
    const signature = this.checker.getTypeAtLocation(task).getCallSignatures()[0];
    if (signature === undefined) return;
    const result = this.checker.getReturnTypeOfSignature(signature);
    if (name !== "worker") {
      this.checkResult(task, result, "the task");
      return;
    }
    const receiver = result.getCallSignatures()[0];
    if (receiver === undefined) return;
    this.checkResult(task, this.checker.getReturnTypeOfSignature(receiver), "the worker");
    const message = receiver.parameters[0];
    if (message === undefined) return;
    const reason = this.unsendable(this.checker.getTypeOfSymbolAtLocation(message, task));
    if (reason !== null) this.fail(task, `the messages of the worker cannot go to another thread: ${reason}`);
  }

  private checkResult(task: ts.Expression, type: ts.Type, who: string): void {
    if (type.getSymbol()?.name === "Promise") {
      this.fail(task, `${who} returns a promise: a task runs to its end without waiting. Wait before or after it, and give the thread only the computation`);
      return;
    }
    const reason = this.unsendable(type);
    if (reason !== null) this.fail(task, `what ${who} returns cannot come back from its thread: ${reason}`);
  }

  // ---- code that runs in a thread ---------------------------------------------

  /** Follows what a function, a class or a constant names. `captured` collects the variables around a task; null: there is no task here, only code it calls. */
  private follow(code: ts.Node, captured: Map<ts.Symbol, ts.Identifier> | null): void {
    if (captured === null) {
      if (this.followed.has(code)) return;
      this.followed.add(code);
    }
    const visit = (node: ts.Node): void => {
      if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
      if (awaitsAt(node)) {
        this.fail(node, "a task runs to its end without waiting: `await` belongs to the program's thread");
      }
      if (ts.isFunctionLike(node) && ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)) {
        this.fail(node, "an `async` function cannot run in a task: promises belong to the program's thread");
        return;
      }
      if (captured !== null) {
        if (node.kind === ts.SyntaxKind.ThisKeyword && this.thisIsOutside(node, code)) {
          this.fail(node, "`this` cannot go to another thread: read what the task needs into a variable before the call");
        }
        this.checkWrites(node, code);
      }
      if (ts.isIdentifier(node)) this.followName(node, code, captured);
      ts.forEachChild(node, visit);
    };
    visit(code);
  }

  private thisIsOutside(node: ts.Node, task: ts.Node): boolean {
    for (let at = node.parent; at !== undefined; at = at.parent) {
      if ((ts.isFunctionLike(at) && !ts.isArrowFunction(at)) || ts.isClassLike(at)) return false;
      if (at === task) return true;
    }
    return false;
  }

  /** A write to a variable around the task would change only the thread's copy. */
  private checkWrites(node: ts.Node, task: ts.Node): void {
    const written = writtenBy(node);
    if (
      ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && ts.isPropertyAccessExpression(node.expression.expression) &&
      CHANGES_AN_ARRAY.has(node.expression.expression.name.text)
    ) written.push(node.expression.expression.expression);
    for (const target of written) {
      const root = rootOf(target);
      const declaration = root === null ? undefined : this.symbolOf(root)?.valueDeclaration;
      if (root === null || declaration === undefined || declaration.getSourceFile().isDeclarationFile || isInside(declaration, task)) continue;
      this.fail(root, `the task changes \`${root.text}\`, but it has only a copy of it: the program would never see the change. Return the new value, or change a variable of the task`);
    }
  }

  private followName(node: ts.Identifier, code: ts.Node, captured: Map<ts.Symbol, ts.Identifier> | null): void {
    const { parent } = node;
    // The name of a declaration, a property or a label is no use of a variable; `space.name` may be, through `import * as space`.
    if ((ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) || ts.isJsxAttribute(parent)) && parent.name === node) return;
    if (ts.isBindingElement(parent) && parent.propertyName === node) return;
    if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return;
    const symbol = this.symbolOf(node);
    const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
    if (symbol === undefined || declaration === undefined) return;
    if (ts.isParameter(declaration) || ts.isBindingElement(declaration) || ts.isVariableDeclaration(declaration)) {
      if (!declaration.getSourceFile().isDeclarationFile) this.followVariable(node, symbol, declaration, code, captured);
      else this.followSystem(node, declaration);
      return;
    }
    if (declaration.getSourceFile().isDeclarationFile) {
      this.followSystem(node, declaration);
      return;
    }
    if (isInside(declaration, code)) return;
    if (isNamedDeclaration(declaration)) {
      const what = ts.isFunctionDeclaration(declaration) ? "function" : ts.isEnumDeclaration(declaration) ? "enum" : "class";
      const shared = ts.isClassDeclaration(declaration) ? this.changingStatic(declaration) : undefined;
      if (shared !== undefined) {
        this.fail(node, `\`${node.text}.${shared}\` is a static property that can change, and each thread would have its own. Make it \`readonly\`, or pass its value`);
      } else if (isOfModule(declaration)) this.follow(declaration, null);
      else if (captured !== null) {
        this.fail(node, `\`${node.text}\` is a ${what} made inside another function, with that function's variables: it cannot go to another thread. Move it to the module, or into the task`);
      }
    }
  }

  private changingStatic(declaration: ts.ClassDeclaration): string | undefined {
    const modifiers = (member: ts.ClassElement): ts.ModifierFlags => ts.getCombinedModifierFlags(member);
    return declaration.members.find((member) => ts.isPropertyDeclaration(member) &&
      (modifiers(member) & (ts.ModifierFlags.Static | ts.ModifierFlags.Readonly)) === ts.ModifierFlags.Static)?.name?.getText();
  }

  private isConst(declaration: ts.VariableDeclaration): boolean {
    return ts.isVariableDeclarationList(declaration.parent) && (declaration.parent.flags & ts.NodeFlags.Const) !== 0;
  }

  private followVariable(
    node: ts.Identifier, symbol: ts.Symbol, declaration: ts.ParameterDeclaration | ts.BindingElement | ts.VariableDeclaration, code: ts.Node,
    captured: Map<ts.Symbol, ts.Identifier> | null,
  ): void {
    if (isInside(declaration, code)) return;
    const ofModule = isOfModule(declaration);
    if (ofModule && ts.isVariableDeclaration(declaration) && this.isRemade(declaration)) return;
    if (captured === null) {
      // A function inside the module only reaches the module's variables, and its own.
      if (ofModule) this.fail(node, `\`${node.text}\` is a variable of the program's thread, and this code also runs in a task: ${this.whyNotRemade(declaration)}`);
      return;
    }
    if (captured.has(symbol)) return;
    const reason = this.unsendable(this.checker.getTypeOfSymbolAtLocation(symbol, node));
    if (reason !== null) this.fail(node, `\`${node.text}\` cannot go to another thread: ${reason}`);
    captured.set(symbol, node);
  }

  private whyNotRemade(declaration: ts.Node): string {
    if (!ts.isVariableDeclaration(declaration) || !this.isConst(declaration)) return "it can change, and the task would not see the change. Pass its value to the function";
    if (!this.isFrozen(declaration)) return "what it holds can change, and the task would not see the change. Make its type `readonly` (or `as const`), or pass it to the function";
    return "its value is computed when the program starts, and the thread would compute another one. Pass it to the function";
  }

  /** Whether a thread can make this constant of the module again, equal to the program's: it never changes, and its value depends on nothing else. */
  private isRemade(declaration: ts.VariableDeclaration): boolean {
    if (this.free.has(declaration)) return true;
    const value = declaration.initializer;
    if (value === undefined || !ts.isIdentifier(declaration.name) || !this.isConst(declaration) || !this.isFrozen(declaration)) return false;
    const isFunction = isFunctionValue(withoutWrapping(value));
    if (!isFunction && !this.isPure(value)) return false;
    this.free.add(declaration);
    this.follow(value, null);
    return true;
  }

  private isPure(value: ts.Expression): boolean {
    let pure = true;
    const seen = new Set<ts.Node>();
    const visit = (node: ts.Node): void => {
      if (!pure || (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node))) return;
      if (ts.isPropertyAccessExpression(node) && node.name.text === "random") pure = false;
      if (ts.isIdentifier(node)) {
        const symbol = this.symbolOf(node);
        const declaration = symbol?.valueDeclaration;
        if (declaration !== undefined && declaration.getSourceFile().isDeclarationFile) {
          const module = moduleOf(declaration);
          if ((module !== null && module !== FOREIGN_MODULE) || CHANGING_GLOBALS.has(node.text)) pure = false;
        } else if (declaration !== undefined && isOfModule(declaration) && !seen.has(declaration)) {
          seen.add(declaration);
          if (isNamedDeclaration(declaration)) visit(declaration);
          else if (ts.isVariableDeclaration(declaration) && (this.isForeignFunction(declaration) || !this.isRemade(declaration))) pure = false;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(value);
    return pure;
  }

  /** `const read = system.fn<...>("read")`: a thread makes it again, but what it returns is another value each time. */
  private isForeignFunction(declaration: ts.VariableDeclaration): boolean {
    return declaration.initializer !== undefined && !isFunctionValue(withoutWrapping(declaration.initializer)) &&
      this.checker.getTypeAtLocation(declaration).getCallSignatures().length > 0;
  }

  private followSystem(node: ts.Identifier, declaration: ts.Declaration): void {
    const module = moduleOf(declaration);
    if (module === null) {
      // A member (`x.fetch`) is no global; what it does is its object's matter.
      const global = !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node);
      if (global && GLOBALS_OF_THE_LOOP.has(node.text)) this.fail(node, `\`${node.text}\` belongs to the program's thread: a task only computes. Use it before or after the task`);
      return;
    }
    if (ts.isModuleDeclaration(declaration) || (module === FILES_MODULE && this.isDefaultOf(declaration))) {
      this.followModule(node, module, ts.isModuleDeclaration(declaration));
      return;
    }
    const own = declaration.parent.parent;
    if (!ts.isModuleDeclaration(own) && !ts.isVariableDeclarationList(declaration.parent)) return;
    if (module === FILES_MODULE && (node.text.endsWith("Sync") || !ts.isFunctionDeclaration(declaration))) return;
    if (!MODULES_FOR_THREADS.has(module)) this.fail(node, `\`${node.text}\` of ${module} belongs to the program's thread: a task cannot use it`);
  }

  /** `const fs: {…}` of `export default fs`. */
  private isDefaultOf(declaration: ts.Declaration): boolean {
    if (!ts.isVariableDeclaration(declaration)) return false;
    const block = declaration.parent.parent.parent;
    const module = ts.isModuleBlock(block) ? this.checker.getSymbolAtLocation(block.parent.name) : undefined;
    const value = module?.exports?.get(ts.InternalSymbolName.Default);
    return value !== undefined && (value.flags & ts.SymbolFlags.Alias) !== 0 && this.checker.getAliasedSymbol(value).valueDeclaration === declaration;
  }

  /** `fs` of `import * as fs` or `import fs`: a task may only take from it, by name, what it could import. */
  private followModule(node: ts.Identifier, module: string, isNamespace: boolean): void {
    if (MODULES_FOR_THREADS.has(module)) return;
    const whole = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : node, use = whole.parent;
    if (ts.isPropertyAccessExpression(use) && use.expression === whole) {
      // Of a namespace, the name is the function itself, and `followSystem` sees it.
      if (!isNamespace) this.checkFileMember(use, use.name.text);
    } else if (ts.isElementAccessExpression(use) && use.expression === whole && ts.isStringLiteralLike(use.argumentExpression)) {
      this.checkFileMember(use, use.argumentExpression.text, module);
    } else {
      this.fail(node, `\`${node.text}\` is the whole of ${module}, which belongs to the program's thread: name what the task uses of it (\`fs.readFileSync\`)`);
    }
  }

  private checkFileMember(use: ts.Expression, name: string, module = FILES_MODULE): void {
    const type = this.checker.getTypeAtLocation(use), isCode = type.getCallSignatures().length + type.getConstructSignatures().length > 0;
    if (module !== FILES_MODULE || (isCode && !name.endsWith("Sync"))) this.fail(use, `\`${name}\` of ${module} belongs to the program's thread: a task cannot use it`);
  }

  // ---- types --------------------------------------------------------------------

  /** Why a value of this type cannot be copied to another thread; null when it can. */
  private unsendable(type: ts.Type, path = "", seen = new Set<ts.Type>()): string | null {
    const { checker } = this;
    const where = path === "" ? "" : `\`${path}\` `;
    if (seen.has(type)) return null;
    seen.add(type);
    if (type.isUnion()) {
      for (const part of type.types) {
        const reason = this.unsendable(part, path, seen);
        if (reason !== null) return reason;
      }
      return null;
    }
    if ((type.flags & (ts.TypeFlags.BigIntLike | ts.TypeFlags.ESSymbolLike)) !== 0) return `${where || "it "}is a ${checker.typeToString(checker.getBaseTypeOfLiteralType(type))}`;
    if ((type.flags & ts.TypeFlags.TypeParameter) !== 0) return this.unsendable(checker.getBaseConstraintOfType(type) ?? checker.getUnknownType(), path, seen);
    if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.NonPrimitive)) !== 0) {
      return `${where || "it "}has the type \`${checker.typeToString(type)}\`, which does not say whether it can. Give it the type of what it holds`;
    }
    if ((type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) === 0) return null;
    if (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) return `${where || "it "}is a function, and it lives in the thread that made it. Call it before the task and give the value, or write it in the module`;
    if (checker.isArrayType(type) || checker.isTupleType(type)) {
      for (const element of checker.getTypeArguments(type as ts.TypeReference)) {
        const reason = this.unsendable(element, `${path}[]`, seen);
        if (reason !== null) return reason;
      }
      return null;
    }
    const symbol = type.getSymbol();
    const declared = symbol?.declarations?.[0]?.getSourceFile().isDeclarationFile === true;
    if (symbol !== undefined && declared) {
      if (checker.getPropertyOfType(type, "message") !== undefined && checker.getPropertyOfType(type, "stack") !== undefined) return null;
      if (COLLECTIONS.has(symbol.name) || symbol.name.endsWith("Array") || (symbol.flags & ts.SymbolFlags.Class) !== 0) {
        return `${where || "it "}is a ${symbol.name}, and only plain objects, arrays, strings, numbers, booleans and errors can go`;
      }
    } else if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Class) !== 0) {
      return `${where || "it "}is an object of the class \`${symbol.name}\`, and only plain objects can go`;
    }
    for (const property of checker.getPropertiesOfType(type)) {
      const place = property.valueDeclaration ?? property.declarations?.[0];
      if (place === undefined) continue;
      const reason = this.unsendable(checker.getTypeOfSymbolAtLocation(property, place), path === "" ? property.name : `${path}.${property.name}`, seen);
      if (reason !== null) return reason;
    }
    for (const kind of [ts.IndexKind.String, ts.IndexKind.Number]) {
      const value = checker.getIndexTypeOfType(type, kind);
      const reason = value === undefined ? null : this.unsendable(value, `${path}[]`, seen);
      if (reason !== null) return reason;
    }
    return null;
  }

  /** Whether nothing in the program can change what this constant holds, by its type. */
  private isFrozen(declaration: ts.VariableDeclaration): boolean {
    const { initializer } = declaration;
    if (declaration.type === undefined && initializer !== undefined && ts.isAsExpression(initializer) && ts.isConstTypeReference(initializer.type)) return true;
    return this.isFrozenType(this.checker.getTypeAtLocation(declaration), new Set());
  }

  private isFrozenType(type: ts.Type, seen: Set<ts.Type>): boolean {
    const { checker } = this;
    if (seen.has(type)) return true;
    seen.add(type);
    if (type.isUnionOrIntersection()) return type.types.every((part) => this.isFrozenType(part, seen));
    if ((type.flags & ts.TypeFlags.Object) === 0) return (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0;
    if (type.getCallSignatures().length > 0) return true;
    const symbol = type.getSymbol();
    if (checker.isTupleType(type)) {
      const reference = type as ts.TupleTypeReference;
      return reference.target.readonly && checker.getTypeArguments(reference).every((element) => this.isFrozenType(element, seen));
    }
    if (checker.isArrayType(type)) return symbol?.name === "ReadonlyArray" && checker.getTypeArguments(type as ts.TypeReference).every((element) => this.isFrozenType(element, seen));
    if (symbol !== undefined && symbol.declarations?.[0]?.getSourceFile().isDeclarationFile === true) {
      if (symbol.name === FOREIGN_LIBRARY && moduleOf(symbol.declarations[0]) === FOREIGN_MODULE) return true;
      return FROZEN_COLLECTIONS.has(symbol.name) && (type.aliasTypeArguments ?? []).every((part) => this.isFrozenType(part, seen));
    }
    const frozen = type.aliasSymbol?.name === "Readonly";
    if (checker.getIndexInfosOfType(type).some((info) => !(info.isReadonly || frozen) || !this.isFrozenType(info.type, seen))) return false;
    return checker.getPropertiesOfType(type).every((property) => {
      const place = property.valueDeclaration;
      if (place === undefined) return false;
      if (!frozen && (ts.getCombinedModifierFlags(place) & ts.ModifierFlags.Readonly) === 0) return false;
      return this.isFrozenType(checker.getTypeOfSymbolAtLocation(property, place), seen);
    });
  }

  /** The module variables that no thread may read, for the check of the copy itself (ts-native-asm/thread-instance). */
  refused(sources: readonly ts.SourceFile[]): Map<ts.Identifier, WhyRefused> {
    const refused = new Map<ts.Identifier, WhyRefused>();
    for (const source of sources) {
      for (const statement of source.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const declaration of statement.declarationList.declarations) {
          const { name } = declaration;
          if (!ts.isIdentifier(name) || this.free.has(declaration)) continue;
          refused.set(name, () => this.isRemade(declaration) ? null : `[threads] a task reaches \`${name.text}\`, a variable of the program's thread: ${this.whyNotRemade(declaration)} at ${placeOf(declaration)}`);
        }
      }
    }
    return refused;
  }
}

/** Undefined when the program sends nothing to other threads. */
export function planThreads(program: ts.Program, sources: readonly ts.SourceFile[]): ThreadPlan | undefined {
  const uses = (source: ts.SourceFile): boolean => source.statements.some((statement) =>
    ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === THREADS_MODULE &&
    statement.importClause !== undefined && !statement.importClause.isTypeOnly);
  const users = sources.filter(uses);
  if (users.length === 0) return undefined;
  const planner = new Planner(program.getTypeChecker());
  for (const source of users) planner.visit(source);
  const { captures, sent, workers, errors } = planner;
  if (sent.size === 0 && errors.length === 0) return undefined;
  // After an error there is no copy to check.
  const found = [...errors];
  return { captures, sent, workers, errors: found, names: new Map(), refused: found.length > 0 ? new Map() : planner.refused(sources) };
}
