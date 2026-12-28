/**
 * A text that a loop puts together, `text += part`, grows in place.
 *
 * Texts are values: `+` makes another one, so a loop that adds n parts would copy n times all it had. Here is found the local
 * whose text nobody else can hold: declared a string in this function, not captured (a captured one is a slot of a record, not a
 * declaration) and added to in a loop. Its `text += part` is marked `append`: the emitter lets the runtime write the part at the
 * end of a text that only this variable holds (`ntsc_string_append`). Before a statement that may give the text to somebody else
 * (an argument, a return, a list, another variable) goes a `seal`: from then on it is a text like any other, and the next `append`
 * starts one of its own. What only looks at it (`text.length`, a comparison) needs no seal.
 */
import { NATIVE_TS_STRING_INTRINSICS } from "../features/ts/catalog.ts";
import type { IRAssignment, IRNode, TopLevelStmt } from "../ir/nodes.ts";

const NOT_NODES = new Set(["loc", "typedLayout", "typedDispatch", "writtenOrder", "receiverType"]);
const COMPARES = new Set(["eq", "strictEq", "ne", "strictNe", "lt", "le", "gt", "ge"]);

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** `name` is anywhere in this, as a name used or as one declared. */
function mentions(value: unknown, name: string): boolean {
  if (typeof value !== "object" || value === null) return value === name;
  for (const [key, item] of Object.entries(value)) if (!NOT_NODES.has(key) && key !== "kind" && mentions(item, name)) return true;
  return false;
}

const isName = (node: IRNode, name: string): boolean => node.kind === "Identifier" && node.name === name;

/** After this expression somebody besides the variable may hold its text, or it writes the variable. */
function escapes(value: unknown, name: string): boolean {
  if (Array.isArray(value)) return value.some((item) => escapes(item, name));
  if (!record(value)) return false;
  const node = value as unknown as IRNode;
  if (isName(node, name)) return true;
  if (node.kind === "MemberAccess" && !node.computed && node.property === "length" && isName(node.object, name)) return false;
  if (node.kind === "Call" && isName(node.callee, NATIVE_TS_STRING_INTRINSICS.lengthApi) && node.args.length === 1 && isName(node.args[0]!, name)) return false;
  if (node.kind === "Binary" && COMPARES.has(node.op)) {
    return [node.left, node.right].some((side) => !isName(side, name) && escapes(side, name));
  }
  for (const key in value) if (!NOT_NODES.has(key) && escapes(value[key], name)) return true;
  return false;
}

/** The text of the variable followed by something: that something. The conversions are the ones the `+` does, in the same order. */
function added(node: IRAssignment, name: string): IRNode | undefined {
  if (node.op === "addAssign") return node.value;
  if (node.op !== "assign") return undefined;
  const { value } = node;
  if (value.kind === "TemplateLiteral") {
    const [first, ...expressions] = value.expressions;
    if (first === undefined || value.quasis[0] !== "" || !isName(first, name)) return undefined;
    const quasis = value.quasis.slice(1);
    return expressions.length === 0 ? { kind: "StringLiteral", value: quasis[0] ?? "", loc: value.loc } : { ...value, quasis, expressions };
  }
  // `text + a + b` is (text + a) + b: each one becomes text by itself.
  const parts: IRNode[] = [];
  let left: IRNode = value;
  while (left.kind === "Binary" && left.op === "add") { parts.unshift(left.right); left = left.left; }
  if (parts.length === 0 || !isName(left, name)) return undefined;
  return parts.length === 1 ? parts[0] : { kind: "TemplateLiteral", quasis: ["", ...parts.map(() => "")], expressions: parts, loc: value.loc };
}

/** The variable cannot be followed: it stays as it was. */
class GiveUp extends Error {}

class Variable {
  /** An `append` that a loop repeats. Without one there is nothing to win. */
  repeated = false;
  constructor(readonly name: string) {}

  seal(): TopLevelStmt {
    const target = { kind: "Identifier" as const, name: this.name };
    return { kind: "expr", ir: { kind: "Assignment", op: "assign", target, value: target, text: "seal" } };
  }

  /** The statement, after a seal when what it does once, before anything else, may give the text away. */
  sealed(stmt: TopLevelStmt, ...once: unknown[]): TopLevelStmt[] {
    return escapes(once, this.name) ? [this.seal(), stmt] : [stmt];
  }

  list(statements: readonly TopLevelStmt[], loop: boolean): TopLevelStmt[] {
    return statements.flatMap((stmt) => this.statement(stmt, loop));
  }

  /** What runs at each turn has no place before it for a seal. */
  eachTurn(...nodes: unknown[]): void {
    if (escapes(nodes, this.name)) throw new GiveUp();
  }

  /** Another variable of the same name. */
  declares(name: string | undefined): void {
    if (name === this.name) throw new GiveUp();
  }

  statement(stmt: TopLevelStmt, loop: boolean): TopLevelStmt[] {
    switch (stmt.kind) {
      case "expr": {
        const { ir } = stmt;
        if (ir.kind !== "Assignment" || !isName(ir.target, this.name)) return this.sealed(stmt, ir);
        const value = added(ir, this.name);
        if (value === undefined) return this.sealed(stmt, ir.value);
        if (loop) this.repeated = true;
        return this.sealed({ ...stmt, ir: { ...ir, op: "addAssign", value, text: "append" } }, value);
      }
      case "decl":
        this.declares(stmt.name);
        return this.sealed(stmt, stmt.initializer);
      case "return":
        return this.sealed(stmt, stmt.value);
      case "throw":
        return this.sealed(stmt, stmt.expression);
      case "if": {
        // Asking whether it is empty looks at it, no more.
        const asked = isName(stmt.condition, this.name) ? undefined : stmt.condition;
        return this.sealed({ ...stmt, then: this.list(stmt.then, loop), else: stmt.else && this.list(stmt.else, loop) }, asked);
      }
      case "for": {
        for (const one of stmt.init) if (one.kind === "decl") this.declares(one.name);
        this.eachTurn(stmt.condition, stmt.update);
        return this.sealed({ ...stmt, body: this.list(stmt.body, true) }, stmt.init);
      }
      case "forIn":
        this.declares(stmt.variable);
        return this.sealed({ ...stmt, body: this.list(stmt.body, true) }, stmt.object);
      case "forOf":
        this.declares(stmt.variable);
        return this.sealed({ ...stmt, body: this.list(stmt.body, true) }, stmt.iterable);
      case "while":
      case "doWhile":
        this.eachTurn(stmt.condition);
        return [{ ...stmt, body: this.list(stmt.body, true) }];
      case "switch":
        return this.sealed(
          { ...stmt, clauses: stmt.clauses.map((clause) => ({ ...clause, body: this.list(clause.body, loop) })) },
          stmt.discriminant,
          stmt.clauses.map((clause) => (clause.type === "case" ? clause.value : undefined)),
        );
      case "try": {
        const caught = stmt.catchClause;
        this.declares(caught?.variable);
        return [{
          ...stmt,
          tryBody: this.list(stmt.tryBody, loop),
          catchClause: caught && { ...caught, body: this.list(caught.body, loop) },
          finallyBlock: stmt.finallyBlock && this.list(stmt.finallyBlock, loop),
        }];
      }
      case "function":
        if (mentions(stmt, this.name)) throw new GiveUp();
        return [stmt];
      case "break":
      case "continue":
        return [stmt];
    }
  }
}

/** The same statements, with the texts each list declares followed from their declaration to its end. */
function inList(statements: TopLevelStmt[]): TopLevelStmt[] {
  let out = statements.map(inStatement);
  for (let at = 0; at < out.length; at++) {
    const stmt = out[at]!;
    if (stmt.kind !== "decl" || stmt.stringTyped !== true || stmt.initializer.kind === "UndefinedLiteral") continue;
    const variable = new Variable(stmt.name);
    try {
      const rest = variable.list(out.slice(at + 1), false);
      if (variable.repeated) out = [...out.slice(0, at + 1), ...rest];
    } catch (error) {
      if (!(error instanceof GiveUp)) throw error;
    }
  }
  return out;
}

/** The lists inside a statement. */
function inStatement(stmt: TopLevelStmt): TopLevelStmt {
  switch (stmt.kind) {
    case "if":
      return { ...stmt, then: inList(stmt.then), else: stmt.else && inList(stmt.else) };
    case "for":
    case "forIn":
    case "forOf":
    case "while":
    case "doWhile":
      return { ...stmt, body: inList(stmt.body) };
    case "switch":
      return { ...stmt, clauses: stmt.clauses.map((clause) => ({ ...clause, body: inList(clause.body) })) };
    case "try": {
      const caught = stmt.catchClause;
      return {
        ...stmt,
        tryBody: inList(stmt.tryBody),
        catchClause: caught && { ...caught, body: inList(caught.body) },
        finallyBlock: stmt.finallyBlock && inList(stmt.finallyBlock),
      };
    }
    case "function":
      return textAppendPass([stmt])[0]!;
    default:
      return stmt;
  }
}

/** Only in functions: a variable of the top level is read by any of them. A raw function has no texts, and a generator stops halfway. */
export function textAppendPass(statements: TopLevelStmt[]): TopLevelStmt[] {
  return statements.map((stmt) =>
    stmt.kind === "function" && stmt.rawLane !== true && stmt.isAsync !== true && stmt.generator === undefined
      ? { ...stmt, body: inList(stmt.body) }
      : stmt);
}
