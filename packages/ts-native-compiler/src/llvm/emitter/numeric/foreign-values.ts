/**
 * Where a pointer or a text of C may be: what the checker says about these values is not true at run time.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * `ptr` is `number` for the checker, and is a number, or an object with the address when it has more than 61 bits; a `utf8` is `string`, and may be `null`.
 * Such a value starts at the result of a foreign function, or at an argument given by C, and goes where the program puts it: a variable, a
 * parameter, a field, a result. Those are followed by name. Put anywhere else (an array, a call that is not to a known function), it may
 * be in whatever is not one of those names, and in the parameters of every function that may be called where the call does not name it.
 * A variable that only the second way reaches almost never has one: the entry of the lane checks it instead (`mayBeIn`).
 */
import type { IRFunctionDeclaration, IRNode, TopLevelStmt } from "../../../ir/nodes.ts";
import { NATIVE_TS_MEM_INTRINSICS } from "../../../features/ts/catalog.ts";

export interface ForeignValues {
  /** Names alone take one to it. */
  readonly inVariable: (name: string) => boolean;
  /** One that went anywhere may be in it. */
  readonly mayBeIn: (name: string) => boolean;
  /** The first of these variables in which one of the functions may write one, when none of the variables has one to begin with. */
  readonly giver: (functions: ReadonlySet<string>, names: readonly string[]) => string | null;
  readonly inResult: (fn: string) => boolean;
}

const MEMORY: ReadonlySet<string> = new Set(Object.values(NATIVE_TS_MEM_INTRINSICS));

function isNode(value: unknown): value is IRNode {
  return typeof value === "object" && value !== null && "kind" in value && typeof value.kind === "string";
}
type Statement = Exclude<TopLevelStmt, IRNode>;
const STATEMENTS: ReadonlySet<string> = new Set<Statement["kind"]>([
  "expr", "decl", "if", "for", "forIn", "forOf", "while", "doWhile", "switch", "break", "continue", "try", "throw", "function", "return",
]);
function isStatement(value: object): value is Statement { return "kind" in value && typeof value.kind === "string" && STATEMENTS.has(value.kind); }

/** What gives values to names: the module, or a function. */
interface Owner {
  readonly name: string;
  readonly names: Set<string>;
  /** Those that get what this file does not follow: the variables of loops and of `catch`, and the parameters of a function called where nobody names it. */
  readonly open: Set<string>;
  /** Those that only hold numbers: what is read with one is an item, not a field. */
  readonly numbers: Set<string>;
}
function namesIn(value: unknown, owner: Owner): void {
  if (Array.isArray(value)) { for (const item of value) namesIn(item, owner); return; }
  if (typeof value !== "object" || value === null) return;
  if (isStatement(value) && value.kind === "decl") {
    owner.names.add(value.name);
    if (value.numberTyped) owner.numbers.add(value.name);
  }
  if ("variable" in value && typeof value.variable === "string") { owner.names.add(value.variable); owner.open.add(value.variable); }
  for (const [key, inner] of Object.entries(value)) if (key !== "loc") namesIn(inner, owner);
}

const PLAIN: ReadonlySet<string> = new Set(["jboolean", "jint", "juint", "jfloat", "jdouble", "jword"]);
function isMath(callee: IRNode): boolean { return callee.kind === "MemberAccess" && callee.object.kind === "Identifier" && callee.object.name === "Math"; }

/** Functions that may be called by something else than a call to their name: used as values, or called by C, by other programs or by the emitter. */
function calledUnseen(functions: ReadonlyMap<string, IRFunctionDeclaration>, main: readonly TopLevelStmt[], isPrivate: (name: string) => boolean): ReadonlySet<string> {
  const out = new Set<string>(), visit = (value: unknown): void => {
    if (typeof value === "string") { if (functions.has(value)) out.add(value); return; }
    if (Array.isArray(value)) { for (const item of value) visit(item); return; }
    if (typeof value !== "object" || value === null) return;
    const named = isNode(value) && value.kind === "Call" && value.callee.kind === "Identifier" && value.spreadArgs !== true && value.explicitThis !== true;
    for (const [key, inner] of Object.entries(value)) if (key !== "loc" && !(named && key === "callee")) visit(inner);
  };
  visit(main);
  for (const fn of functions.values()) {
    if (fn.restIndex !== undefined || fn.rawAbi !== undefined || fn.name.startsWith("__ntsc_") || !isPrivate(fn.name)) out.add(fn.name);
    visit(fn.body);
  }
  return out;
}

class Search {
  private readonly functions: ReadonlyMap<string, IRFunctionDeclaration>;
  /** Places with such a value: `function name`, `variable name` of the module, `field name`, `local function name`. */
  private places = new Set<string>();
  /** Where C puts one. */
  private readonly given: ReadonlySet<string>;
  /** Places whose value is not followed. */
  private cut: ReadonlySet<string> | null = null;
  /** Those of them that names alone take one to. */
  private readonly named: ReadonlySet<string>;
  private readonly writers = new Map<string, ReadonlyMap<string, string>>();
  /** What goes to each place; to no place, anywhere. */
  private readonly moves: { readonly to: string | null; readonly value: IRNode; readonly owner: Owner }[] = [];
  private anywhere = false;
  private inField = false;
  private owner: Owner = { name: "", names: new Set(), open: new Set(), numbers: new Set() };

  constructor(functions: readonly IRFunctionDeclaration[], main: readonly TopLevelStmt[], isPrivate: (name: string) => boolean) {
    this.functions = new Map(functions.map((fn) => [fn.name, fn]));
    const unseen = calledUnseen(this.functions, main, isPrivate);
    namesIn(main, this.owner);
    this.owner.names.clear();
    this.visit(main);
    for (const fn of functions) {
      this.owner = { name: fn.name, names: new Set(fn.params), open: new Set(unseen.has(fn.name) ? fn.params : []), numbers: new Set(fn.params.filter((_, i) => fn.paramTypes?.[i] === "number")) };
      namesIn(fn.body, this.owner);
      // C gives a word, a number or a boolean as what it says it is; the runtime (`value`) passes on what the program gave it.
      if (fn.rawAbi === "c" || fn.rawAbi === "jni") {
        fn.params.forEach((name, i) => { if (!PLAIN.has(fn.rawJniParamAbiKinds?.[i] ?? "")) this.places.add(`local ${fn.name} ${name}`); });
      }
      this.visit(fn.body);
    }
    this.given = new Set(this.places);
    this.follow(false);
    this.named = new Set(this.places);
    this.follow(true);
  }

  private follow(anywhere: boolean): void {
    for (let changed = true; changed;) {
      changed = false;
      for (const { to, value, owner } of this.moves) {
        if (to === null ? this.anywhere || !anywhere : this.places.has(to)) continue;
        this.owner = owner;
        if (!this.carries(value)) continue;
        if (to === null) this.anywhere = true;
        else this.places.add(to);
        if (to?.startsWith("field ")) this.inField = true;
        changed = true;
      }
    }
  }

  readonly inVariable = (name: string): boolean => this.named.has(`variable ${name}`);
  readonly mayBeIn = (name: string): boolean => this.places.has(`variable ${name}`);
  readonly giver = (functions: ReadonlySet<string>, names: readonly string[]): string | null => {
    const from = (writers: ReadonlyMap<string, string>): string | null => { for (const [fn, name] of writers) if (functions.has(fn)) return name; return null; };
    if (from(this.writersOf(names)) === null) return null;
    const key = names.join(" ");
    let writers = this.writers.get(key);
    if (writers === undefined) {
      const { places, anywhere, inField } = this;
      this.places = new Set(this.given);
      this.anywhere = this.inField = false;
      this.cut = new Set(names.map((name) => `variable ${name}`));
      this.follow(true);
      writers = this.writersOf(names);
      this.writers.set(key, writers);
      this.cut = null;
      Object.assign(this, { places, anywhere, inField });
    }
    return from(writers);
  };
  /** The functions that write one in some of these variables, each with one of those. */
  private writersOf(names: readonly string[]): ReadonlyMap<string, string> {
    const out = new Map<string, string>(), variables = new Map(names.map((name) => [`variable ${name}`, name]));
    for (const { to, value, owner } of this.moves) {
      const name = to === null ? undefined : variables.get(to);
      if (name === undefined) continue;
      this.owner = owner;
      if (this.carries(value)) out.set(owner.name, name);
    }
    return out;
  }
  readonly inResult = (name: string): boolean => {
    const fn = this.functions.get(name);
    if (fn?.ffi === undefined) return fn === undefined ? this.anywhere : this.places.has(`function ${name}`);
    const { kind } = fn.ffi.returnType;
    return kind !== "integer" && kind !== "bool" && kind !== "f32" && kind !== "f64" && kind !== "void";
  };

  private place(name: string): string { return this.owner.names.has(name) ? `local ${this.owner.name} ${name}` : `variable ${name}`; }
  private move(to: string | null, value: IRNode): void { this.moves.push({ to, value, owner: this.owner }); }

  /** Whether the value of `node` may be one, as far as it is known. */
  private carries(node: IRNode): boolean {
    switch (node.kind) {
      case "Literal": case "StringLiteral": case "BooleanLiteral": case "NullLiteral": case "UndefinedLiteral": case "TemplateLiteral":
      case "Unary": case "PostfixIncDec": case "PrefixIncDec": case "Closure": case "ObjectLiteral": case "ArrayLiteral": case "NewError": return false;
      case "Binary": return (node.op === "and" || node.op === "or") && (this.carries(node.left) || this.carries(node.right));
      case "NullishCoalescing": return this.carries(node.left) || this.carries(node.right);
      case "Conditional": return this.carries(node.consequent) || this.carries(node.alternate);
      case "Assignment": return node.op !== "addAssign" && this.carries(node.value);
      case "Identifier": return (this.places.has(this.place(node.name)) && this.cut?.has(this.place(node.name)) !== true) || (this.anywhere && this.owner.open.has(node.name));
      case "LoadField": return this.places.has(`field ${node.field}`);
      case "MemberAccess": return typeof node.property === "string" ? this.places.has(`field ${node.property}`) : this.anywhere || (this.inField && !this.isIndex(node.property));
      case "Call": {
        const { callee } = node;
        if (callee.kind !== "Identifier") return !isMath(callee) && this.anywhere;
        return this.functions.has(callee.name) ? this.inResult(callee.name) : !callee.name.startsWith("__ntsc_") && this.anywhere;
      }
      default: return this.anywhere;
    }
  }

  private isIndex(key: IRNode): boolean {
    switch (key.kind) {
      case "Literal": case "PostfixIncDec": case "PrefixIncDec": return true;
      case "Identifier": return this.owner.numbers.has(key.name);
      case "MemberAccess": case "LoadField": return key.numberField === true;
      case "Binary": return key.op !== "and" && key.op !== "or" && this.isIndex(key.left) && this.isIndex(key.right);
      default: return false;
    }
  }

  private visit(value: unknown): void {
    if (Array.isArray(value)) { for (const item of value) this.visit(item); return; }
    if (typeof value !== "object" || value === null) return;
    if (isStatement(value)) {
      if (value.kind === "decl") this.move(this.place(value.name), value.initializer);
      else if (value.kind === "return" && value.value) this.move(`function ${this.owner.name}`, value.value);
      else if (value.kind === "throw") this.move(null, value.expression);
    } else if (isNode(value)) this.node(value);
    for (const [key, inner] of Object.entries(value)) if (key !== "loc") this.visit(inner);
  }

  private node(node: IRNode): void {
    switch (node.kind) {
      case "Assignment":
        if (node.target.kind === "Identifier") this.move(this.place(node.target.name), node.value);
        else this.move(typeof node.target.property === "string" ? `field ${node.target.property}` : null, node.value);
        return;
      case "StoreField": this.move(`field ${node.field}`, node.value); return;
      case "ObjectLiteral": for (const { key, value } of node.properties) this.move(`field ${key}`, value); return;
      case "Call": {
        const name = node.callee.kind === "Identifier" ? node.callee.name : null, fn = name === null ? undefined : this.functions.get(name);
        if (fn?.ffi !== undefined || (name !== null && MEMORY.has(name)) || isMath(node.callee)) return;
        const known = fn !== undefined && fn.restIndex === undefined && node.spreadArgs !== true && node.explicitThis !== true;
        node.args.forEach((arg, i) => { const param = known ? fn.params[i] : undefined; this.move(param === undefined ? null : `local ${fn!.name} ${param}`, arg); });
        return;
      }
      // Their operands are only looked at, or are the value of the node, which is followed where it goes.
      case "Binary": case "Unary": case "Conditional": case "NullishCoalescing": case "MemberAccess": case "LoadField": case "TemplateLiteral":
      case "PostfixIncDec": case "PrefixIncDec": return;
      default: for (const [key, inner] of Object.entries(node)) if (key !== "loc") this.escape(inner);
    }
  }
  private escape(value: unknown): void {
    if (Array.isArray(value)) for (const item of value) this.escape(item);
    else if (isNode(value)) this.move(null, value);
    else if (typeof value === "object" && value !== null) for (const inner of Object.values(value)) this.escape(inner);
  }
}

export function foreignValues(functions: readonly IRFunctionDeclaration[], main: readonly TopLevelStmt[], isPrivate: (name: string) => boolean): ForeignValues {
  return new Search(functions, main, isPrivate);
}
