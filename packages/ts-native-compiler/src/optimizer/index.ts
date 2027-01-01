/**
 * Optimizer entrypoint.
 *
 * Implements an SSA-verified optimization pipeline with deterministic pass order.
 */
import { writtenOrder } from "../ir/object-literal.ts";
import type { IRNode, TopLevelStmt } from "../ir/nodes.ts";
import { stagesForLevel, type OptimizerStage } from "./pass-manager.ts";
import { buildCountedForMir, buildCountedWhileMir, type MIRProgram } from "./mir.ts";
import { verifyMirProgram } from "./verify.ts";
import {
  type CountedForHint,
  type CountedWhileHint,
  type NumericForKernelHint,
  type OptimizeProgramParams,
  type OptimizerHint,
  type OptimizerOutput,
  type ExactLiteralOf,
  toOptimizerLoc,
  type LoopCompareOp,
  type OptLevel,
} from "./types.ts";

interface OptimizationState {
  readonly sourceFile: string;
  readonly level: OptLevel;
  readonly exactLiteralOf?: ExactLiteralOf;
  readonly hints: Map<string, OptimizerHint>;
  hintIndex: number;
  // Names assigned/mutated inside any nested function or closure body. A call
  // can invoke such a function, so these variables must never be constant
  // propagated in an enclosing scope — their value can change across any call
  // boundary even when no visible assignment appears between uses.
  readonly closureMutatedNames: ReadonlySet<string>;
}

type NumericEnv = Map<string, number>;


function formatLoc(sourceFile: string, loc?: { line: number; column: number }): string {
  if (!loc) return `${sourceFile}:?:?`;
  return `${sourceFile}:${loc.line}:${loc.column + 1}`;
}

function fail(stage: OptimizerStage, sourceFile: string, message: string, loc?: {
  line: number;
  column: number;
}): never {
  throw new Error(`[opt:${stage}] ${message} at ${formatLoc(sourceFile, loc)}`);
}

function isNumberLiteral(node: IRNode): node is Extract<IRNode, { kind: "Literal" }> {
  return node.kind === "Literal" && Number.isFinite(node.value);
}

/** Loop-shape analysis only reasons about exact integers; -0 is not one. */
function isExactInteger(value: number): boolean {
  return Number.isInteger(value) && !Object.is(value, -0);
}

function evalConstExpr(
  node: IRNode,
  env: NumericEnv,
  exactLiteralOf?: ExactLiteralOf,
): number | boolean | null {
  const exact = exactLiteralOf?.(node);
  if (typeof exact === "number" || typeof exact === "boolean") {
    return exact;
  }
  if (exact === null) {
    return null;
  }
  switch (node.kind) {
    case "Literal":
      return node.value;
    case "BooleanLiteral":
      return node.value;
    case "NullLiteral":
    case "UndefinedLiteral":
      return null;
    case "Identifier":
      return env.get(node.name) ?? null;
    case "Unary": {
      const v = evalConstExpr(node.operand, env, exactLiteralOf);
      if (v === null) return null;
      const n = typeof v === "boolean" ? (v ? 1 : 0) : v;
      switch (node.op) {
        case "neg":
          return -n;
        case "pos":
          return +n;
        case "not":
          return !Boolean(v);
        case "bnot":
          return ~Math.trunc(n);
      }
      return null;
    }
    case "Binary": {
      const l = evalConstExpr(node.left, env, exactLiteralOf);
      const r = evalConstExpr(node.right, env, exactLiteralOf);
      if (l === null || r === null) return null;
      const ln = typeof l === "boolean" ? (l ? 1 : 0) : l;
      const rn = typeof r === "boolean" ? (r ? 1 : 0) : r;
      switch (node.op) {
        case "add":
          return ln + rn;
        case "sub":
          return ln - rn;
        case "mul":
          return ln * rn;
        // The folded value replaces the expression: keep exact ECMAScript
        // number semantics (7 / 2 === 3.5, 1 / 0 === Infinity, x % 0 is NaN).
        case "div":
          return ln / rn;
        case "mod":
          return ln % rn;
        case "pow":
          return ln ** rn;
        case "lt":
          return ln < rn;
        case "le":
          return ln <= rn;
        case "gt":
          return ln > rn;
        case "ge":
          return ln >= rn;
        case "eq":
        case "strictEq":
          return typeof l === typeof r ? l === r : false;
        case "ne":
        case "strictNe":
          return typeof l === typeof r ? l !== r : true;
        case "and":
          return Boolean(l) ? r : l;
        case "or":
          return Boolean(l) ? l : r;
        default:
          return null;
      }
    }
    case "Conditional": {
      const c = evalConstExpr(node.condition, env, exactLiteralOf);
      if (c === null) return null;
      return evalConstExpr(c ? node.consequent : node.alternate, env, exactLiteralOf);
    }
    case "NullishCoalescing":
      // `null` here means "not a known constant", never JavaScript's null: an
      // unknown left makes the result unknown (folding it to the right side
      // turned `x.n ?? 0` into `0` for every non-constant `x.n`). A known
      // constant left is a number, boolean or string — never nullish — and is
      // the result.
      return evalConstExpr(node.left, env, exactLiteralOf);
    default:
      return null;
  }
}

function typeOfExactLiteral(value: number | boolean | string | null): string {
  if (value === null) return "object";
  return typeof value;
}

function hasNoTypeofFoldSideEffects(node: IRNode): boolean {
  switch (node.kind) {
    case "Literal":
    case "BooleanLiteral":
    case "StringLiteral":
    case "NullLiteral":
    case "UndefinedLiteral":
    case "Identifier":
    case "Closure":
    case "NewError":
      return true;
    case "Unary":
      return hasNoTypeofFoldSideEffects(node.operand);
    case "Binary":
    case "NullishCoalescing":
      return hasNoTypeofFoldSideEffects(node.left) &&
        hasNoTypeofFoldSideEffects(node.right);
    case "Conditional":
      return hasNoTypeofFoldSideEffects(node.condition) &&
        hasNoTypeofFoldSideEffects(node.consequent) &&
        hasNoTypeofFoldSideEffects(node.alternate);
    case "TemplateLiteral":
      return node.expressions.every(hasNoTypeofFoldSideEffects);
    case "TaggedTemplate":
      return false;
    case "ObjectLiteral":
      return node.properties.every((property) =>
        hasNoTypeofFoldSideEffects(property.value)
      );
    case "ArrayLiteral":
      return node.elements.every(hasNoTypeofFoldSideEffects);
    case "MemberAccess":
      return hasNoTypeofFoldSideEffects(node.object) &&
        (typeof node.property === "string" ||
          hasNoTypeofFoldSideEffects(node.property));
    case "LoadField":
    case "CheckPresence":
      return hasNoTypeofFoldSideEffects(node.object);
    default:
      return false;
  }
}

function evalTypeofFoldResult(
  node: IRNode,
  env: NumericEnv,
  exactLiteralOf?: ExactLiteralOf,
): string | null {
  const exact = exactLiteralOf?.(node);
  if (
    hasNoTypeofFoldSideEffects(node) &&
    (typeof exact === "number" ||
      typeof exact === "boolean" ||
      typeof exact === "string" ||
      exact === null)
  ) {
    return typeOfExactLiteral(exact);
  }

  switch (node.kind) {
    case "Literal":
      return "number";
    case "BooleanLiteral":
      return "boolean";
    case "StringLiteral":
      return "string";
    case "TemplateLiteral":
      return hasNoTypeofFoldSideEffects(node) ? "string" : null;
    case "NullLiteral":
      return "object";
    case "UndefinedLiteral":
      return "undefined";
    case "ObjectLiteral":
    case "ArrayLiteral":
    case "NewError":
      return hasNoTypeofFoldSideEffects(node) ? "object" : null;
    case "Closure":
      return "function";
    case "Identifier":
      return env.has(node.name) ? "number" : null;
    case "Unary":
    case "Binary": {
      if (!hasNoTypeofFoldSideEffects(node)) return null;
      const folded = evalConstExpr(node, env, exactLiteralOf);
      if (typeof folded === "number" || typeof folded === "boolean") {
        return typeOfExactLiteral(folded);
      }
      return null;
    }
    default:
      return null;
  }
}

function foldExpr(
  node: IRNode,
  env: NumericEnv,
  exactLiteralOf?: ExactLiteralOf,
): IRNode {
  switch (node.kind) {
    case "Identifier":
      if (env.has(node.name)) {
        return { kind: "Literal", value: env.get(node.name)! };
      }
      {
        const exact = exactLiteralOf?.(node);
        if (typeof exact === "number") return { kind: "Literal", value: exact, loc: node.loc };
        if (typeof exact === "boolean") {
          return { kind: "BooleanLiteral", value: exact, loc: node.loc };
        }
      }
      return node;
    case "Binary": {
      const left = foldExpr(node.left, env, exactLiteralOf);
      const right = foldExpr(node.right, env, exactLiteralOf);
      const folded = evalConstExpr({ ...node, left, right }, env, exactLiteralOf);
      if (typeof folded === "number") return { kind: "Literal", value: folded };
      if (typeof folded === "boolean") {
        return { kind: "BooleanLiteral", value: folded };
      }
      return { ...node, left, right };
    }
    case "Unary": {
      const operand = foldExpr(node.operand, env, exactLiteralOf);
      if (node.op === "typeof") {
        const foldedType = evalTypeofFoldResult(operand, env, exactLiteralOf);
        if (foldedType !== null) {
          return { kind: "StringLiteral", value: foldedType, loc: node.loc };
        }
        return { ...node, operand };
      }
      const folded = evalConstExpr({ ...node, operand }, env, exactLiteralOf);
      if (typeof folded === "number") return { kind: "Literal", value: folded };
      if (typeof folded === "boolean") {
        return { kind: "BooleanLiteral", value: folded };
      }
      return { ...node, operand };
    }
    case "Conditional": {
      const condition = foldExpr(node.condition, env, exactLiteralOf);
      const consequent = foldExpr(node.consequent, env, exactLiteralOf);
      const alternate = foldExpr(node.alternate, env, exactLiteralOf);
      const folded = evalConstExpr({ ...node, condition, consequent, alternate }, env, exactLiteralOf);
      if (typeof folded === "number") return { kind: "Literal", value: folded };
      if (typeof folded === "boolean") {
        return { kind: "BooleanLiteral", value: folded };
      }
      return { ...node, condition, consequent, alternate };
    }
    case "NullishCoalescing": {
      const left = foldExpr(node.left, env, exactLiteralOf);
      const right = foldExpr(node.right, env, exactLiteralOf);
      return { ...node, left, right };
    }
    case "MemberAccess":
      return {
        ...node,
        object: foldExpr(node.object, env, exactLiteralOf),
        property: typeof node.property === "string" ? node.property : foldExpr(node.property, env, exactLiteralOf),
      };
    case "LoadField":
      return {
        ...node,
        object: foldExpr(node.object, env, exactLiteralOf),
      };
    case "StoreField":
      return {
        ...node,
        object: foldExpr(node.object, env, exactLiteralOf),
        value: foldExpr(node.value, env, exactLiteralOf),
      };
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return {
        ...node,
        object: foldExpr(node.object, env, exactLiteralOf),
      };
    case "Call":
      return { ...node, callee: foldExpr(node.callee, env, exactLiteralOf), args: node.args.map((a) => foldExpr(a, env, exactLiteralOf)) };
    case "Assignment":
      return {
        ...node,
        target: node.target.kind === "Identifier"
          ? node.target
          : {
              ...node.target,
              object: foldExpr(node.target.object, env, exactLiteralOf),
              property:
                typeof node.target.property === "string"
                  ? node.target.property
                  : foldExpr(node.target.property, env, exactLiteralOf),
            },
        value: foldExpr(node.value, env, exactLiteralOf),
      };
    case "PrefixIncDec":
    case "PostfixIncDec":
      return node;
    case "ObjectLiteral":
      return {
        ...node,
        properties: node.properties.map((p) => ({ key: p.key, value: foldExpr(p.value, env, exactLiteralOf) })),
      };
    case "ArrayLiteral":
      return { ...node, elements: node.elements.map((e) => foldExpr(e, env, exactLiteralOf)) };
    case "TemplateLiteral":
      return { ...node, expressions: node.expressions.map((e) => foldExpr(e, env, exactLiteralOf)) };
    case "TaggedTemplate":
      return {
        ...node,
        tag: foldExpr(node.tag, env, exactLiteralOf),
        expressions: node.expressions.map((e) => foldExpr(e, env, exactLiteralOf)),
      };
    default:
      return node;
  }
}

function invalidateAssigned(env: NumericEnv, stmt: TopLevelStmt): void {
  switch (stmt.kind) {
    case "forIn":
    case "forOf":
    case "while":
    case "doWhile":
    case "switch":
    case "try":
      // Conservador para blocos com mutação potencial.
      env.clear();
      return;
    default: {
      // Every name the statement writes: `x++`/`--x`, an assignment inside an
      // expression, a for's condition and update. Only `x = v` statements were
      // seen, so `for (...) n++` left `n` folded to its value before the loop
      // (KNOWN_ISSUES §108).
      const names = new Set<string>();
      collectAssignedNamesFromStmt(stmt, names);
      for (const name of names) env.delete(name);
    }
  }
}

function extractLoopUpdateStep(update: IRNode | null, loopVar: string): number | null {
  if (!update) return null;
  if (update.kind === "PrefixIncDec" || update.kind === "PostfixIncDec") {
    if (update.target.kind !== "Identifier" || update.target.name !== loopVar) return null;
    return update.op === "inc" ? 1 : -1;
  }
  if (update.kind === "Assignment" && update.target.kind === "Identifier") {
    if (update.target.name !== loopVar) return null;
    if (!isNumberLiteral(update.value) || !isExactInteger(update.value.value)) return null;
    if (update.op === "addAssign") return update.value.value;
    if (update.op === "subAssign") return -update.value.value;
  }
  return null;
}

function extractCountedCompare(
  condition: IRNode,
  loopVar: string,
  env: NumericEnv,
): { compare: LoopCompareOp; end: number } | null {
  if (condition.kind !== "Binary") return null;
  if (
    condition.op !== "lt" &&
    condition.op !== "le" &&
    condition.op !== "gt" &&
    condition.op !== "ge"
  ) {
    return null;
  }
  if (condition.left.kind !== "Identifier" || condition.left.name !== loopVar) return null;
  if (isNumberLiteral(condition.right)) {
    if (!isExactInteger(condition.right.value)) return null;
    return { compare: condition.op, end: condition.right.value };
  }
  if (condition.right.kind === "Identifier" && env.has(condition.right.name)) {
    const end = env.get(condition.right.name)!;
    return isExactInteger(end) ? { compare: condition.op, end } : null;
  }
  return null;
}

function isStepCompatible(compare: LoopCompareOp, step: number): boolean {
  if (step === 0) return false;
  if ((compare === "lt" || compare === "le") && step > 0) return true;
  if ((compare === "gt" || compare === "ge") && step < 0) return true;
  return false;
}

/** The facts that still hold inside a loop: none about what the loop assigns. */
function withoutLoopAssigned(
  env: NumericEnv,
  stmt: Extract<TopLevelStmt, { kind: "doWhile" | "forIn" | "forOf" }>,
): NumericEnv {
  const loopEnv = cloneEnv(env);
  const assigned = new Set<string>();
  collectAssignedNamesFromStmt(stmt, assigned);
  if (stmt.kind !== "doWhile") assigned.add(stmt.variable);
  for (const name of assigned) loopEnv.delete(name);
  return loopEnv;
}

function isTrivialWhileBody(stmts: TopLevelStmt[], loopVar: string): {
  step: number;
} | null {
  if (stmts.length !== 1) return null;
  const s = stmts[0]!;
  if (s.kind !== "expr") return null;
  const step = extractLoopUpdateStep(s.ir, loopVar);
  if (step == null) return null;
  return { step };
}

function collectAssignedNamesFromExpr(node: IRNode, out: Set<string>): void {
  switch (node.kind) {
    case "Assignment":
      if (node.target.kind === "Identifier") {
        out.add(node.target.name);
      } else {
        collectAssignedNamesFromExpr(node.target.object, out);
        if (typeof node.target.property !== "string") {
          collectAssignedNamesFromExpr(node.target.property, out);
        }
      }
      collectAssignedNamesFromExpr(node.value, out);
      return;
    case "PrefixIncDec":
    case "PostfixIncDec":
      if (node.target.kind === "Identifier") {
        out.add(node.target.name);
      } else {
        collectAssignedNamesFromExpr(node.target.object, out);
        if (typeof node.target.property !== "string") {
          collectAssignedNamesFromExpr(node.target.property, out);
        }
      }
      return;
    case "Binary":
      collectAssignedNamesFromExpr(node.left, out);
      collectAssignedNamesFromExpr(node.right, out);
      return;
    case "Unary":
      collectAssignedNamesFromExpr(node.operand, out);
      return;
    case "Conditional":
      collectAssignedNamesFromExpr(node.condition, out);
      collectAssignedNamesFromExpr(node.consequent, out);
      collectAssignedNamesFromExpr(node.alternate, out);
      return;
    case "NullishCoalescing":
      collectAssignedNamesFromExpr(node.left, out);
      collectAssignedNamesFromExpr(node.right, out);
      return;
    case "MemberAccess":
      collectAssignedNamesFromExpr(node.object, out);
      if (typeof node.property !== "string") {
        collectAssignedNamesFromExpr(node.property, out);
      }
      return;
    case "LoadField":
      collectAssignedNamesFromExpr(node.object, out);
      return;
    case "StoreField":
      collectAssignedNamesFromExpr(node.object, out);
      collectAssignedNamesFromExpr(node.value, out);
      return;
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      collectAssignedNamesFromExpr(node.object, out);
      return;
    case "Call":
      collectAssignedNamesFromExpr(node.callee, out);
      for (const arg of node.args) collectAssignedNamesFromExpr(arg, out);
      return;
    case "ObjectLiteral":
      for (const prop of node.properties) collectAssignedNamesFromExpr(prop.value, out);
      return;
    case "ArrayLiteral":
      for (const element of node.elements) collectAssignedNamesFromExpr(element, out);
      return;
    case "TemplateLiteral":
      for (const expr of node.expressions) collectAssignedNamesFromExpr(expr, out);
      return;
    case "TaggedTemplate":
      collectAssignedNamesFromExpr(node.tag, out);
      for (const expr of node.expressions) collectAssignedNamesFromExpr(expr, out);
      return;
    case "Closure":
      collectAssignedNamesFromExpr(node.environment, out);
      return;
    default:
      return;
  }
}

function collectAssignedNamesFromStmt(stmt: TopLevelStmt, out: Set<string>): void {
  switch (stmt.kind) {
    case "decl":
      out.add(stmt.name);
      collectAssignedNamesFromExpr(stmt.initializer, out);
      return;
    case "expr":
      collectAssignedNamesFromExpr(stmt.ir, out);
      return;
    case "if":
      collectAssignedNamesFromExpr(stmt.condition, out);
      for (const s of stmt.then) collectAssignedNamesFromStmt(s, out);
      if (stmt.else) {
        for (const s of stmt.else) collectAssignedNamesFromStmt(s, out);
      }
      return;
    case "for":
      for (const s of stmt.init) collectAssignedNamesFromStmt(s, out);
      collectAssignedNamesFromExpr(stmt.condition, out);
      if (stmt.update) collectAssignedNamesFromExpr(stmt.update, out);
      for (const s of stmt.body) collectAssignedNamesFromStmt(s, out);
      return;
    case "forIn":
      if (!stmt.reuseVariable) out.add(stmt.variable);
      collectAssignedNamesFromExpr(stmt.object, out);
      for (const s of stmt.body) collectAssignedNamesFromStmt(s, out);
      return;
    case "forOf":
      out.add(stmt.variable);
      collectAssignedNamesFromExpr(stmt.iterable, out);
      for (const s of stmt.body) collectAssignedNamesFromStmt(s, out);
      return;
    case "while":
      collectAssignedNamesFromExpr(stmt.condition, out);
      for (const s of stmt.body) collectAssignedNamesFromStmt(s, out);
      return;
    case "doWhile":
      for (const s of stmt.body) collectAssignedNamesFromStmt(s, out);
      collectAssignedNamesFromExpr(stmt.condition, out);
      return;
    case "switch":
      collectAssignedNamesFromExpr(stmt.discriminant, out);
      for (const clause of stmt.clauses) {
        if (clause.type === "case") collectAssignedNamesFromExpr(clause.value, out);
        for (const s of clause.body) collectAssignedNamesFromStmt(s, out);
      }
      return;
    case "try":
      for (const s of stmt.tryBody) collectAssignedNamesFromStmt(s, out);
      if (stmt.catchClause) {
        if (stmt.catchClause.variable) out.add(stmt.catchClause.variable);
        for (const s of stmt.catchClause.body) collectAssignedNamesFromStmt(s, out);
      }
      if (stmt.finallyBlock) {
        for (const s of stmt.finallyBlock) collectAssignedNamesFromStmt(s, out);
      }
      return;
    case "throw":
      collectAssignedNamesFromExpr(stmt.expression, out);
      return;
    case "return":
      if (stmt.value) collectAssignedNamesFromExpr(stmt.value, out);
      return;
    case "function":
    case "break":
    case "continue":
      return;
  }
}

// Collect every variable name assigned anywhere inside a nested function/closure
// body. Const-propagation in an enclosing scope must exclude these: an opaque
// call may invoke the function and mutate the variable, so its propagated value
// would be stale (e.g. a module-level counter incremented by an event callback).
function collectClosureMutatedNames(statements: TopLevelStmt[], out: Set<string>): void {
  for (const stmt of statements) {
    switch (stmt.kind) {
      case "function":
        for (const s of stmt.body) collectAssignedNamesFromStmt(s, out);
        collectClosureMutatedNames(stmt.body, out);
        break;
      case "if":
        collectClosureMutatedNames(stmt.then, out);
        if (stmt.else) collectClosureMutatedNames(stmt.else, out);
        break;
      case "for":
        collectClosureMutatedNames(stmt.init, out);
        collectClosureMutatedNames(stmt.body, out);
        break;
      case "forIn":
      case "forOf":
      case "while":
      case "doWhile":
        collectClosureMutatedNames(stmt.body, out);
        break;
      case "switch":
        for (const clause of stmt.clauses) collectClosureMutatedNames(clause.body, out);
        break;
      case "try":
        collectClosureMutatedNames(stmt.tryBody, out);
        if (stmt.catchClause) collectClosureMutatedNames(stmt.catchClause.body, out);
        if (stmt.finallyBlock) collectClosureMutatedNames(stmt.finallyBlock, out);
        break;
      default:
        break;
    }
  }
}

function collectKernelAssignedTargets(stmt: TopLevelStmt, out: Set<string>): void {
  if (stmt.kind === "expr") {
    const ir = stmt.ir;
    if (
      ir.kind === "Assignment" &&
      ir.target.kind === "Identifier"
    ) {
      out.add(ir.target.name);
      return;
    }
    if (
      (ir.kind === "PrefixIncDec" || ir.kind === "PostfixIncDec") &&
      ir.target.kind === "Identifier"
    ) {
      out.add(ir.target.name);
      return;
    }
    return;
  }
  if (stmt.kind === "if") {
    for (const s of stmt.then) collectKernelAssignedTargets(s, out);
    if (stmt.else) for (const s of stmt.else) collectKernelAssignedTargets(s, out);
  }
}

function isNumericKernelExpr(node: IRNode, allowed: Set<string>): boolean {
  switch (node.kind) {
    case "Literal":
    case "BooleanLiteral":
      return true;
    case "Identifier":
      return allowed.has(node.name);
    case "Unary":
      return (
        (node.op === "neg" || node.op === "pos" || node.op === "not" || node.op === "bnot") &&
        isNumericKernelExpr(node.operand, allowed)
      );
    case "Binary":
      return (
        (
          node.op === "add" ||
          node.op === "sub" ||
          node.op === "mul" ||
          node.op === "div" ||
          node.op === "mod" ||
          node.op === "lt" ||
          node.op === "le" ||
          node.op === "gt" ||
          node.op === "ge" ||
          node.op === "eq" ||
          node.op === "strictEq" ||
          node.op === "ne" ||
          node.op === "strictNe" ||
          node.op === "band" ||
          node.op === "bor" ||
          node.op === "bxor" ||
          node.op === "shl" ||
          node.op === "shr" ||
          node.op === "ushr"
        ) &&
        isNumericKernelExpr(node.left, allowed) &&
        isNumericKernelExpr(node.right, allowed)
      );
    case "Assignment":
      return (
        node.target.kind === "Identifier" &&
        allowed.has(node.target.name) &&
        isNumericKernelExpr(node.value, allowed)
      );
    case "StoreField":
    case "LoadField":
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return false;
    case "PrefixIncDec":
    case "PostfixIncDec":
      return node.target.kind === "Identifier" && allowed.has(node.target.name);
    default:
      return false;
  }
}

function isNumericKernelStmt(stmt: TopLevelStmt, allowed: Set<string>): boolean {
  if (stmt.kind === "expr") {
    return isNumericKernelExpr(stmt.ir, allowed);
  }
  if (stmt.kind === "if") {
    if (!isNumericKernelExpr(stmt.condition, allowed)) return false;
    if (!stmt.then.every((s) => isNumericKernelStmt(s, allowed))) return false;
    if (stmt.else && !stmt.else.every((s) => isNumericKernelStmt(s, allowed))) return false;
    return true;
  }
  return false;
}

function hasBitwiseKernelExpr(node: IRNode): boolean {
  switch (node.kind) {
    case "Unary":
      return node.op === "bnot" || hasBitwiseKernelExpr(node.operand);
    case "Binary":
      if (
        node.op === "band" ||
        node.op === "bor" ||
        node.op === "bxor" ||
        node.op === "shl" ||
        node.op === "shr" ||
        node.op === "ushr"
      ) {
        return true;
      }
      return hasBitwiseKernelExpr(node.left) || hasBitwiseKernelExpr(node.right);
    case "Assignment":
      return hasBitwiseKernelExpr(node.target) || hasBitwiseKernelExpr(node.value);
    case "StoreField":
      return hasBitwiseKernelExpr(node.object) || hasBitwiseKernelExpr(node.value);
    case "LoadField":
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return hasBitwiseKernelExpr(node.object);
    case "PrefixIncDec":
    case "PostfixIncDec":
    case "Literal":
    case "BooleanLiteral":
    case "Identifier":
      return false;
    default:
      return false;
  }
}

function hasBitwiseKernelStmt(stmt: TopLevelStmt): boolean {
  if (stmt.kind === "expr") {
    return hasBitwiseKernelExpr(stmt.ir);
  }
  if (stmt.kind === "if") {
    if (hasBitwiseKernelExpr(stmt.condition)) return true;
    if (stmt.then.some((s) => hasBitwiseKernelStmt(s))) return true;
    if (stmt.else?.some((s) => hasBitwiseKernelStmt(s))) return true;
    return false;
  }
  return false;
}

function detectNumericForKernel(
  body: TopLevelStmt[],
  loopVar: string,
): { promotedVars: string[] } | null {
  if (body.length === 0) return null;
  const assigned = new Set<string>();
  for (const stmt of body) collectKernelAssignedTargets(stmt, assigned);
  const allowed = new Set<string>([loopVar, ...assigned]);
  if (allowed.size === 0) return null;
  if (!body.every((stmt) => isNumericKernelStmt(stmt, allowed))) return null;
  if (!body.some((stmt) => hasBitwiseKernelStmt(stmt))) return null;
  return { promotedVars: [...allowed].sort() };
}

function simplifySwitch(
  stmt: Extract<TopLevelStmt, { kind: "switch" }>,
  env: NumericEnv,
  exactLiteralOf?: ExactLiteralOf,
): TopLevelStmt[] {
  const discConst = evalConstExpr(stmt.discriminant, env, exactLiteralOf);
  if (typeof discConst !== "number" && typeof discConst !== "boolean") {
    return [stmt];
  }
  const values = stmt.clauses.map((clause) => {
    if (clause.type !== "case") return null;
    const v = evalConstExpr(clause.value, env, exactLiteralOf);
    return typeof v === "number" || typeof v === "boolean" ? v : null;
  });
  let start = -1;
  for (let i = 0; i < stmt.clauses.length; i++) {
    const clause = stmt.clauses[i]!;
    if (clause.type !== "case") continue;
    if (values[i] === discConst) {
      start = i;
      break;
    }
  }
  if (start < 0) {
    start = stmt.clauses.findIndex((c) => c.type === "default");
  }
  if (start < 0) return [];
  // Inlined, the clause bodies lose the switch that `break` targets, so the
  // fallthrough chain is cut at the first top-level `break` of this switch and
  // the `break` is dropped. A `break` nested deeper (inside an `if`/`try`) cannot
  // be dropped: keep the switch as it is.
  const out: TopLevelStmt[] = [];
  let stopped = false;
  for (let i = start; i < stmt.clauses.length && !stopped; i++) {
    for (const bodyStmt of stmt.clauses[i]!.body) {
      if (isBreakOfSwitch(bodyStmt, stmt.label)) {
        stopped = true;
        break;
      }
      out.push(bodyStmt);
    }
  }
  return breaksOutOfSwitch(out, stmt.label, true) ? [stmt] : out;
}

function isBreakOfSwitch(stmt: TopLevelStmt, switchLabel: string | undefined): boolean {
  return stmt.kind === "break" && (stmt.label === undefined || stmt.label === switchLabel);
}

/** True when a `break` in `body` would exit the enclosing switch: unlabeled outside any inner loop/switch, or labeled with `switchLabel`. */
function breaksOutOfSwitch(
  body: TopLevelStmt[],
  switchLabel: string | undefined,
  unlabeledTargetsSwitch: boolean,
): boolean {
  for (const stmt of body) {
    switch (stmt.kind) {
      case "break":
        if (stmt.label === undefined ? unlabeledTargetsSwitch : stmt.label === switchLabel) return true;
        break;
      case "if":
        if (breaksOutOfSwitch(stmt.then, switchLabel, unlabeledTargetsSwitch)) return true;
        if (stmt.else && breaksOutOfSwitch(stmt.else, switchLabel, unlabeledTargetsSwitch)) return true;
        break;
      case "try":
        if (breaksOutOfSwitch(stmt.tryBody, switchLabel, unlabeledTargetsSwitch)) return true;
        if (stmt.catchClause && breaksOutOfSwitch(stmt.catchClause.body, switchLabel, unlabeledTargetsSwitch)) return true;
        if (stmt.finallyBlock && breaksOutOfSwitch(stmt.finallyBlock, switchLabel, unlabeledTargetsSwitch)) return true;
        break;
      case "for":
      case "forIn":
      case "forOf":
      case "while":
      case "doWhile":
        if (breaksOutOfSwitch(stmt.body, switchLabel, false)) return true;
        break;
      case "switch":
        for (const clause of stmt.clauses) {
          if (breaksOutOfSwitch(clause.body, switchLabel, false)) return true;
        }
        break;
      default:
        break;
    }
  }
  return false;
}

function cloneEnv(env: NumericEnv): NumericEnv {
  return new Map(env);
}

function stmtSourceFile(stmt: TopLevelStmt): string | null {
  switch (stmt.kind) {
    case "decl":
      return stmt.initializer.loc?.file ?? null;
    case "expr":
      return stmt.ir.loc?.file ?? null;
    case "return":
      return stmt.value?.loc?.file ?? stmt.loc?.file ?? null;
    case "throw":
      return stmt.expression.loc?.file ?? stmt.loc?.file ?? null;
    default:
      return stmt.loc?.file ?? null;
  }
}

function isSyntheticRuntimeFile(file: string | null): boolean {
  if (!file) return false;
  return file.endsWith("native_test.ts") || file.endsWith("native_performance.ts");
}

function sanitizeScalarKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9_]/g, "_");
}

function scalarName(objectName: string, key: string, index: number): string {
  return `__sr_${objectName}_${sanitizeScalarKey(key)}_${index}`;
}

function collectScalarExprUsage(
  node: IRNode,
  candidate: string,
  allowedProps: Set<string>,
): "safe" | "unsafe" | "none" {
  switch (node.kind) {
    case "Identifier":
      return node.name === candidate ? "unsafe" : "none";
    case "MemberAccess":
      if (
        node.object.kind === "Identifier" &&
        node.object.name === candidate &&
        typeof node.property === "string" &&
        allowedProps.has(node.property)
      ) {
        return "safe";
      }
      {
        const objectUse = collectScalarExprUsage(node.object, candidate, allowedProps);
        if (objectUse === "unsafe") return "unsafe";
        if (typeof node.property !== "string") {
          const propUse = collectScalarExprUsage(node.property, candidate, allowedProps);
          if (propUse === "unsafe") return "unsafe";
          if (propUse === "safe" || objectUse === "safe") return "safe";
        }
        return objectUse;
      }
    case "LoadField":
      if (
        node.object.kind === "Identifier" &&
        node.object.name === candidate &&
        allowedProps.has(node.field)
      ) {
        return "safe";
      }
      return collectScalarExprUsage(node.object, candidate, allowedProps);
    case "StoreField": {
      const objectUse = collectScalarExprUsage(node.object, candidate, allowedProps);
      if (objectUse === "unsafe") return "unsafe";
      const valueUse = collectScalarExprUsage(node.value, candidate, allowedProps);
      if (valueUse === "unsafe") return "unsafe";
      if (
        node.object.kind === "Identifier" &&
        node.object.name === candidate &&
        allowedProps.has(node.field)
      ) {
        return "safe";
      }
      return objectUse === "safe" || valueUse === "safe" ? "safe" : "none";
    }
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      if (
        node.object.kind === "Identifier" &&
        node.object.name === candidate &&
        allowedProps.has(node.field)
      ) {
        return "safe";
      }
      return collectScalarExprUsage(node.object, candidate, allowedProps);
    case "Binary": {
      const left = collectScalarExprUsage(node.left, candidate, allowedProps);
      if (left === "unsafe") return "unsafe";
      const right = collectScalarExprUsage(node.right, candidate, allowedProps);
      if (right === "unsafe") return "unsafe";
      return left === "safe" || right === "safe" ? "safe" : "none";
    }
    case "Unary":
      return collectScalarExprUsage(node.operand, candidate, allowedProps);
    case "Assignment": {
      const target = collectScalarExprUsage(node.target, candidate, allowedProps);
      if (target === "unsafe") return "unsafe";
      const value = collectScalarExprUsage(node.value, candidate, allowedProps);
      if (value === "unsafe") return "unsafe";
      return target === "safe" || value === "safe" ? "safe" : "none";
    }
    case "Call": {
      // A receiver (`obj.m()`) or an explicit `this` reaches the callee as its
      // `this`: the object escapes, even when the callee reads only its fields.
      const bound = node.explicitThis ? node.args[0] : node.thisArg;
      if (bound !== undefined && collectScalarExprUsage(bound, candidate, allowedProps) !== "none") return "unsafe";
      const callee = collectScalarExprUsage(node.callee, candidate, allowedProps);
      if (callee === "unsafe") return "unsafe";
      let safe = callee === "safe";
      for (const arg of node.args) {
        const usage = collectScalarExprUsage(arg, candidate, allowedProps);
        if (usage === "unsafe") return "unsafe";
        safe = safe || usage === "safe";
      }
      return safe ? "safe" : "none";
    }
    case "Conditional": {
      const cond = collectScalarExprUsage(node.condition, candidate, allowedProps);
      if (cond === "unsafe") return "unsafe";
      const cons = collectScalarExprUsage(node.consequent, candidate, allowedProps);
      if (cons === "unsafe") return "unsafe";
      const alt = collectScalarExprUsage(node.alternate, candidate, allowedProps);
      if (alt === "unsafe") return "unsafe";
      return cond === "safe" || cons === "safe" || alt === "safe" ? "safe" : "none";
    }
    case "NullishCoalescing": {
      const left = collectScalarExprUsage(node.left, candidate, allowedProps);
      if (left === "unsafe") return "unsafe";
      const right = collectScalarExprUsage(node.right, candidate, allowedProps);
      if (right === "unsafe") return "unsafe";
      return left === "safe" || right === "safe" ? "safe" : "none";
    }
    case "TemplateLiteral": {
      let safe = false;
      for (const expr of node.expressions) {
        const usage = collectScalarExprUsage(expr, candidate, allowedProps);
        if (usage === "unsafe") return "unsafe";
        safe = safe || usage === "safe";
      }
      return safe ? "safe" : "none";
    }
    case "TaggedTemplate": {
      const tag = collectScalarExprUsage(node.tag, candidate, allowedProps);
      if (tag === "unsafe") return "unsafe";
      let safe = tag === "safe";
      for (const expr of node.expressions) {
        const usage = collectScalarExprUsage(expr, candidate, allowedProps);
        if (usage === "unsafe") return "unsafe";
        safe = safe || usage === "safe";
      }
      return safe ? "safe" : "none";
    }
    case "ObjectLiteral": {
      let safe = false;
      for (const property of node.properties) {
        const usage = collectScalarExprUsage(property.value, candidate, allowedProps);
        if (usage === "unsafe") return "unsafe";
        safe = safe || usage === "safe";
      }
      return safe ? "safe" : "none";
    }
    case "ArrayLiteral": {
      let safe = false;
      for (const element of node.elements) {
        const usage = collectScalarExprUsage(element, candidate, allowedProps);
        if (usage === "unsafe") return "unsafe";
        safe = safe || usage === "safe";
      }
      return safe ? "safe" : "none";
    }
    case "Closure":
      return collectScalarExprUsage(node.environment, candidate, allowedProps);
    default:
      // `rewriteScalarExpr` does not enter any other kind of node: the object stays when one of them reads it.
      return mentionsName(node, candidate) ? "unsafe" : "none";
  }
}

function mentionsName(value: unknown, name: string): boolean {
  if (value === null || typeof value !== "object") return false;
  if ("kind" in value && value.kind === "Identifier" && "name" in value && value.name === name) return true;
  return Object.values(value).some((child) => mentionsName(child, name));
}

function statementMentionsCandidate(
  stmt: TopLevelStmt,
  candidate: string,
  allowedProps: Set<string>,
): "safe" | "unsafe" | "none" {
  switch (stmt.kind) {
    case "decl":
      if (stmt.name === candidate) return "unsafe";
      return collectScalarExprUsage(stmt.initializer, candidate, allowedProps);
    case "expr":
      return collectScalarExprUsage(stmt.ir, candidate, allowedProps);
    case "if": {
      const cond = collectScalarExprUsage(stmt.condition, candidate, allowedProps);
      if (cond === "unsafe") return "unsafe";
      let safe = cond === "safe";
      for (const child of stmt.then) {
        const usage = statementMentionsCandidate(child, candidate, allowedProps);
        if (usage === "unsafe") return "unsafe";
        safe = safe || usage === "safe";
      }
      if (stmt.else) {
        for (const child of stmt.else) {
          const usage = statementMentionsCandidate(child, candidate, allowedProps);
          if (usage === "unsafe") return "unsafe";
          safe = safe || usage === "safe";
        }
      }
      return safe ? "safe" : "none";
    }
    case "for": {
      let safe = false;
      for (const init of stmt.init) {
        const usage = statementMentionsCandidate(init, candidate, allowedProps);
        if (usage === "unsafe") return "unsafe";
        safe = safe || usage === "safe";
      }
      const cond = collectScalarExprUsage(stmt.condition, candidate, allowedProps);
      if (cond === "unsafe") return "unsafe";
      safe = safe || cond === "safe";
      if (stmt.update) {
        const update = collectScalarExprUsage(stmt.update, candidate, allowedProps);
        if (update === "unsafe") return "unsafe";
        safe = safe || update === "safe";
      }
      for (const child of stmt.body) {
        const usage = statementMentionsCandidate(child, candidate, allowedProps);
        if (usage === "unsafe") return "unsafe";
        safe = safe || usage === "safe";
      }
      return safe ? "safe" : "none";
    }
    case "forIn":
      if (stmt.variable === candidate && !stmt.reuseVariable) return "unsafe";
      {
        const objectUse = collectScalarExprUsage(stmt.object, candidate, allowedProps);
        if (objectUse === "unsafe") return "unsafe";
        let safe = objectUse === "safe";
        for (const child of stmt.body) {
          const usage = statementMentionsCandidate(child, candidate, allowedProps);
          if (usage === "unsafe") return "unsafe";
          safe = safe || usage === "safe";
        }
        return safe ? "safe" : "none";
      }
    case "forOf":
      if (stmt.variable === candidate) return "unsafe";
      {
        const iterableUse = collectScalarExprUsage(stmt.iterable, candidate, allowedProps);
        if (iterableUse === "unsafe") return "unsafe";
        let safe = iterableUse === "safe";
        for (const child of stmt.body) {
          const usage = statementMentionsCandidate(child, candidate, allowedProps);
          if (usage === "unsafe") return "unsafe";
          safe = safe || usage === "safe";
        }
        return safe ? "safe" : "none";
      }
    case "while":
    case "doWhile": {
      const cond = collectScalarExprUsage(stmt.condition, candidate, allowedProps);
      if (cond === "unsafe") return "unsafe";
      let safe = cond === "safe";
      for (const child of stmt.body) {
        const usage = statementMentionsCandidate(child, candidate, allowedProps);
        if (usage === "unsafe") return "unsafe";
        safe = safe || usage === "safe";
      }
      return safe ? "safe" : "none";
    }
    case "switch": {
      const discriminant = collectScalarExprUsage(stmt.discriminant, candidate, allowedProps);
      if (discriminant === "unsafe") return "unsafe";
      let safe = discriminant === "safe";
      for (const clause of stmt.clauses) {
        if (clause.type === "case") {
          const caseUse = collectScalarExprUsage(clause.value, candidate, allowedProps);
          if (caseUse === "unsafe") return "unsafe";
          safe = safe || caseUse === "safe";
        }
        for (const child of clause.body) {
          const usage = statementMentionsCandidate(child, candidate, allowedProps);
          if (usage === "unsafe") return "unsafe";
          safe = safe || usage === "safe";
        }
      }
      return safe ? "safe" : "none";
    }
    case "try": {
      let safe = false;
      for (const child of stmt.tryBody) {
        const usage = statementMentionsCandidate(child, candidate, allowedProps);
        if (usage === "unsafe") return "unsafe";
        safe = safe || usage === "safe";
      }
      if (stmt.catchClause) {
        if (stmt.catchClause.variable === candidate) return "unsafe";
        for (const child of stmt.catchClause.body) {
          const usage = statementMentionsCandidate(child, candidate, allowedProps);
          if (usage === "unsafe") return "unsafe";
          safe = safe || usage === "safe";
        }
      }
      if (stmt.finallyBlock) {
        for (const child of stmt.finallyBlock) {
          const usage = statementMentionsCandidate(child, candidate, allowedProps);
          if (usage === "unsafe") return "unsafe";
          safe = safe || usage === "safe";
        }
      }
      return safe ? "safe" : "none";
    }
    case "throw":
      return collectScalarExprUsage(stmt.expression, candidate, allowedProps);
    case "function":
      if (stmt.name === candidate || stmt.params.includes(candidate)) return "unsafe";
      for (const child of stmt.body) {
        const usage = statementMentionsCandidate(child, candidate, allowedProps);
        if (usage !== "none") return "unsafe";
      }
      return "none";
    case "return":
      return stmt.value
        ? collectScalarExprUsage(stmt.value, candidate, allowedProps)
        : "none";
    case "break":
    case "continue":
      return "none";
  }
}

function rewriteScalarExpr(
  node: IRNode,
  candidate: string,
  replacements: Map<string, string>,
): IRNode {
  switch (node.kind) {
    case "MemberAccess":
      if (
        node.object.kind === "Identifier" &&
        node.object.name === candidate &&
        typeof node.property === "string" &&
        replacements.has(node.property)
      ) {
        return {
          kind: "Identifier",
          name: replacements.get(node.property)!,
          loc: node.loc,
        };
      }
      return {
        ...node,
        object: rewriteScalarExpr(node.object, candidate, replacements),
        property:
          typeof node.property === "string"
            ? node.property
            : rewriteScalarExpr(node.property, candidate, replacements),
      };
    case "LoadField":
      if (
        node.object.kind === "Identifier" &&
        node.object.name === candidate &&
        replacements.has(node.field)
      ) {
        return {
          kind: "Identifier",
          name: replacements.get(node.field)!,
          loc: node.loc,
        };
      }
      return {
        ...node,
        object: rewriteScalarExpr(node.object, candidate, replacements),
      };
    case "StoreField":
      return {
        ...node,
        object: rewriteScalarExpr(node.object, candidate, replacements),
        value: rewriteScalarExpr(node.value, candidate, replacements),
      };
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return {
        ...node,
        object: rewriteScalarExpr(node.object, candidate, replacements),
      };
    case "Binary":
      return {
        ...node,
        left: rewriteScalarExpr(node.left, candidate, replacements),
        right: rewriteScalarExpr(node.right, candidate, replacements),
      };
    case "Unary":
      return { ...node, operand: rewriteScalarExpr(node.operand, candidate, replacements) };
    case "Assignment":
      return {
        ...node,
        target:
          node.target.kind === "Identifier"
            ? node.target
            : (rewriteScalarExpr(node.target, candidate, replacements) as Extract<
                IRNode,
                { kind: "Identifier" | "MemberAccess" }
              >),
        value: rewriteScalarExpr(node.value, candidate, replacements),
      };
    case "Call":
      return {
        ...node,
        callee: rewriteScalarExpr(node.callee, candidate, replacements),
        args: node.args.map((arg) => rewriteScalarExpr(arg, candidate, replacements)),
      };
    case "Conditional":
      return {
        ...node,
        condition: rewriteScalarExpr(node.condition, candidate, replacements),
        consequent: rewriteScalarExpr(node.consequent, candidate, replacements),
        alternate: rewriteScalarExpr(node.alternate, candidate, replacements),
      };
    case "NullishCoalescing":
      return {
        ...node,
        left: rewriteScalarExpr(node.left, candidate, replacements),
        right: rewriteScalarExpr(node.right, candidate, replacements),
      };
    case "TemplateLiteral":
      return {
        ...node,
        expressions: node.expressions.map((expr) =>
          rewriteScalarExpr(expr, candidate, replacements)
        ),
      };
    case "TaggedTemplate":
      return {
        ...node,
        tag: rewriteScalarExpr(node.tag, candidate, replacements),
        expressions: node.expressions.map((expr) =>
          rewriteScalarExpr(expr, candidate, replacements)
        ),
      };
    case "ObjectLiteral":
      return {
        ...node,
        properties: node.properties.map((property) => ({
          key: property.key,
          value: rewriteScalarExpr(property.value, candidate, replacements),
        })),
      };
    case "ArrayLiteral":
      return {
        ...node,
        elements: node.elements.map((element) =>
          rewriteScalarExpr(element, candidate, replacements)
        ),
      };
    case "Closure":
      return {
        ...node,
        environment: rewriteScalarExpr(node.environment, candidate, replacements),
      };
    default:
      return node;
  }
}

function rewriteScalarBlock(
  statements: TopLevelStmt[],
  candidate: string,
  replacements: Map<string, string>,
): TopLevelStmt[] {
  return statements.map((stmt) => {
    switch (stmt.kind) {
      case "decl":
        return {
          ...stmt,
          initializer: rewriteScalarExpr(stmt.initializer, candidate, replacements),
        };
      case "expr":
        return { ...stmt, ir: rewriteScalarExpr(stmt.ir, candidate, replacements) };
      case "if":
        return {
          ...stmt,
          condition: rewriteScalarExpr(stmt.condition, candidate, replacements),
          then: rewriteScalarBlock(stmt.then, candidate, replacements),
          else: stmt.else
            ? rewriteScalarBlock(stmt.else, candidate, replacements)
            : undefined,
        };
      case "for":
        return {
          ...stmt,
          init: rewriteScalarBlock(stmt.init, candidate, replacements),
          condition: rewriteScalarExpr(stmt.condition, candidate, replacements),
          update: stmt.update
            ? rewriteScalarExpr(stmt.update, candidate, replacements)
            : null,
          body: rewriteScalarBlock(stmt.body, candidate, replacements),
        };
      case "forIn":
        return {
          ...stmt,
          object: rewriteScalarExpr(stmt.object, candidate, replacements),
          body: rewriteScalarBlock(stmt.body, candidate, replacements),
        };
      case "forOf":
        return {
          ...stmt,
          iterable: rewriteScalarExpr(stmt.iterable, candidate, replacements),
          body: rewriteScalarBlock(stmt.body, candidate, replacements),
        };
      case "while":
      case "doWhile":
        return {
          ...stmt,
          condition: rewriteScalarExpr(stmt.condition, candidate, replacements),
          body: rewriteScalarBlock(stmt.body, candidate, replacements),
        };
      case "switch":
        return {
          ...stmt,
          discriminant: rewriteScalarExpr(stmt.discriminant, candidate, replacements),
          clauses: stmt.clauses.map((clause) =>
            clause.type === "case"
              ? {
                  ...clause,
                  value: rewriteScalarExpr(clause.value, candidate, replacements),
                  body: rewriteScalarBlock(clause.body, candidate, replacements),
                }
              : {
                  ...clause,
                  body: rewriteScalarBlock(clause.body, candidate, replacements),
                }
          ),
        };
      case "try":
        return {
          ...stmt,
          tryBody: rewriteScalarBlock(stmt.tryBody, candidate, replacements),
          catchClause: stmt.catchClause
            ? {
                ...stmt.catchClause,
                body: rewriteScalarBlock(stmt.catchClause.body, candidate, replacements),
              }
            : undefined,
          finallyBlock: stmt.finallyBlock
            ? rewriteScalarBlock(stmt.finallyBlock, candidate, replacements)
            : undefined,
        };
      case "throw":
        return {
          ...stmt,
          expression: rewriteScalarExpr(stmt.expression, candidate, replacements),
        };
      case "function":
        return stmt;
      case "return":
        return stmt.value
          ? { ...stmt, value: rewriteScalarExpr(stmt.value, candidate, replacements) }
          : stmt;
      case "break":
      case "continue":
        return stmt;
    }
  });
}

/** Whether from `from` on the object is only used by field, and at least once. The first other use ends the search. */
function readsOnlyFields(statements: readonly TopLevelStmt[], from: number, name: string, fields: Set<string>): boolean {
  let read = false;
  for (let i = from; i < statements.length; i++) {
    const usage = statementMentionsCandidate(statements[i]!, name, fields);
    if (usage === "unsafe") return false;
    read ||= usage === "safe";
  }
  return read;
}

function scalarReplaceObjects(statements: TopLevelStmt[]): TopLevelStmt[] {
  const out: TopLevelStmt[] = [];

  for (let i = 0; i < statements.length; i++) {
    const stmt = statements[i]!;
    // A class is not a plain object (identity, statics, `new`, its `name`): never split it.
    const isClass = stmt.kind === "decl" && stmt.initializer.kind === "ObjectLiteral" &&
      stmt.initializer.properties.some((p) => p.key === "__classKind" && p.value.kind === "StringLiteral" && p.value.value === "class");
    if (stmt.kind === "decl" && stmt.initializer.kind === "ObjectLiteral" && !isClass) {
      const allowedProps = new Set(stmt.initializer.properties.map((p) => p.key));
      if (readsOnlyFields(statements, i + 1, stmt.name, allowedProps)) {
        const replacements = new Map<string, string>();
        const { properties } = stmt.initializer;
        const decls = writtenOrder(stmt.initializer).flatMap((index): TopLevelStmt[] => {
          const property = properties[index];
          if (property === undefined) return [];
          const name = scalarName(stmt.name, property.key, index);
          replacements.set(property.key, name);
          return [{ kind: "decl", name, initializer: property.value }];
        });
        const rewrittenRest = rewriteScalarBlock(
          statements.slice(i + 1),
          stmt.name,
          replacements,
        );
        out.push(...decls);
        out.push(...scalarReplaceObjects(rewrittenRest));
        return out;
      }
    }

    switch (stmt.kind) {
      case "if":
        out.push({
          ...stmt,
          then: scalarReplaceObjects(stmt.then),
          else: stmt.else ? scalarReplaceObjects(stmt.else) : undefined,
        });
        break;
      case "for":
        // A declaration in `init` is also read by the condition, the update and
        // the body: replacing it from the uses inside `init` alone left those
        // reading an object that no longer exists.
        out.push({
          ...stmt,
          body: scalarReplaceObjects(stmt.body),
        });
        break;
      case "forIn":
      case "forOf":
      case "while":
      case "doWhile":
        out.push({ ...stmt, body: scalarReplaceObjects(stmt.body) });
        break;
      case "switch":
        out.push({
          ...stmt,
          clauses: stmt.clauses.map((clause) => ({
            ...clause,
            body: scalarReplaceObjects(clause.body),
          })),
        });
        break;
      case "try":
        out.push({
          ...stmt,
          tryBody: scalarReplaceObjects(stmt.tryBody),
          catchClause: stmt.catchClause
            ? {
                ...stmt.catchClause,
                body: scalarReplaceObjects(stmt.catchClause.body),
              }
            : undefined,
          finallyBlock: stmt.finallyBlock
            ? scalarReplaceObjects(stmt.finallyBlock)
            : undefined,
        });
        break;
      case "function":
        out.push({ ...stmt, body: scalarReplaceObjects(stmt.body) });
        break;
      default:
        out.push(stmt);
        break;
    }
  }

  return out;
}

function registerHint(state: OptimizationState, hint: OptimizerHint): string {
  state.hints.set(hint.id, hint);
  return hint.id;
}

/**
 * A variable assigned anywhere inside an expression (`a || (a = 5)`, `f(x = 2)`)
 * has no known value while that expression runs or after it: forget it before
 * folding, or a later read folds to the value before the assignment.
 */
function forgetAssignedIn(env: NumericEnv, node: IRNode | null | undefined): void {
  if (!node) return;
  const assigned = new Set<string>();
  collectAssignedNamesFromExpr(node, assigned);
  for (const name of assigned) env.delete(name);
}

function optimizeBlock(
  statements: TopLevelStmt[],
  env: NumericEnv,
  state: OptimizationState,
  stage: OptimizerStage,
): TopLevelStmt[] {
  const out: TopLevelStmt[] = [];

  for (const stmt of statements) {
    if (isSyntheticRuntimeFile(stmtSourceFile(stmt))) {
      out.push(stmt);
      env.clear();
      continue;
    }

    if (stmt.kind === "if") forgetAssignedIn(env, stmt.condition);
    if (stmt.kind === "return") forgetAssignedIn(env, stmt.value);
    if (stmt.kind === "throw") forgetAssignedIn(env, stmt.expression);
    if (stmt.kind === "switch") forgetAssignedIn(env, stmt.discriminant);

    if (stmt.kind === "decl") {
      forgetAssignedIn(env, stmt.initializer);
      const initializer = foldExpr(stmt.initializer, env, state.exactLiteralOf);
      const next: TopLevelStmt = { ...stmt, initializer };
      if (isNumberLiteral(initializer) && !state.closureMutatedNames.has(stmt.name)) {
        env.set(stmt.name, initializer.value);
      } else {
        env.delete(stmt.name);
      }
      out.push(next);
      continue;
    }

    if (stmt.kind === "expr") {
      // `x = rhs` reads the old `x` in `rhs`; only assignments nested deeper are forgotten first.
      forgetAssignedIn(env, stmt.ir.kind === "Assignment" && stmt.ir.target.kind === "Identifier" ? stmt.ir.value : stmt.ir);
      const ir = foldExpr(stmt.ir, env, state.exactLiteralOf);
      out.push({ ...stmt, ir });
      if (ir.kind === "Assignment" && ir.target.kind === "Identifier") {
        if (isNumberLiteral(ir.value) && ir.op === "assign" && !state.closureMutatedNames.has(ir.target.name)) {
          env.set(ir.target.name, ir.value.value);
        } else {
          env.delete(ir.target.name);
        }
      }
      continue;
    }

    if (stmt.kind === "if") {
      const condition = foldExpr(stmt.condition, env, state.exactLiteralOf);
      const thenBlock = optimizeBlock(stmt.then, cloneEnv(env), state, stage);
      const elseBlock = stmt.else
        ? optimizeBlock(stmt.else, cloneEnv(env), state, stage)
        : undefined;
      const c = evalConstExpr(condition, env, state.exactLiteralOf);
      if (typeof c === "number" || typeof c === "boolean") {
        // A branch is a scope (a bare `{ ... }` lowers to `if (true)`): spliced
        // into the enclosing block, its declarations would shadow the outer
        // bindings after it. With any, the chosen branch stays a scope.
        const chosen = c ? thenBlock : elseBlock ?? [];
        if (chosen.some((child) => child.kind === "decl" || child.kind === "function")) {
          out.push({ kind: "if", condition: { kind: "BooleanLiteral", value: true }, then: chosen, loc: stmt.loc });
        } else {
          out.push(...chosen);
        }
      } else {
        out.push({ ...stmt, condition, then: thenBlock, else: elseBlock });
      }
      invalidateAssigned(env, stmt);
      continue;
    }

    if (stmt.kind === "switch") {
      const discriminant = foldExpr(stmt.discriminant, env, state.exactLiteralOf);
      const clauses = stmt.clauses.map((clause) =>
        clause.type === "case"
          ? {
              ...clause,
              value: foldExpr(clause.value, env, state.exactLiteralOf),
              body: optimizeBlock(clause.body, cloneEnv(env), state, stage),
            }
          : { ...clause, body: optimizeBlock(clause.body, cloneEnv(env), state, stage) }
      );
      const nextSwitch: TopLevelStmt = { ...stmt, discriminant, clauses };
      const simplified = simplifySwitch(
        nextSwitch as Extract<TopLevelStmt, { kind: "switch" }>,
        env,
        state.exactLiteralOf,
      );
      if (simplified.length === 1 && simplified[0] === nextSwitch) out.push(nextSwitch);
      else out.push(...simplified);
      invalidateAssigned(env, stmt);
      continue;
    }

    if (stmt.kind === "for") {
      const localEnv = cloneEnv(env);
      const init = optimizeBlock(stmt.init, localEnv, state, stage);
      const initDeclared = new Set<string>();
      for (const s of init) {
        if (s.kind === "decl") initDeclared.add(s.name);
      }
      for (const name of initDeclared) {
        // Loop init variables are mutable induction candidates; never treat as constants.
        localEnv.delete(name);
      }
      const loopAssigned = new Set<string>();
      for (const s of stmt.body) collectAssignedNamesFromStmt(s, loopAssigned);
      if (stmt.update) collectAssignedNamesFromExpr(stmt.update, loopAssigned);
      for (const name of loopAssigned) localEnv.delete(name);
      const condition = foldExpr(stmt.condition, localEnv, state.exactLiteralOf);
      const update = stmt.update ? foldExpr(stmt.update, localEnv, state.exactLiteralOf) : null;
      const body = optimizeBlock(stmt.body, cloneEnv(localEnv), state, stage);
      const nextFor: Extract<TopLevelStmt, { kind: "for" }> = {
        ...stmt,
        init,
        condition,
        update,
        body,
      };

      if (stage === "counted-loop-detect") {
        if (init.length === 1 && init[0]!.kind === "decl" && isNumberLiteral(init[0]!.initializer) &&
          isExactInteger(init[0]!.initializer.value)) {
          const loopVar = init[0]!.name;
          const start = init[0]!.initializer.value;
          const cmp = extractCountedCompare(condition, loopVar, localEnv);
          const step = extractLoopUpdateStep(update, loopVar);
          if (cmp && step != null && isStepCompatible(cmp.compare, step)) {
            if (body.length === 0) {
              const id = `loop_hint_${state.hintIndex++}`;
              nextFor.optHintId = registerHint(state, {
                kind: "countedFor",
                id,
                loopVar,
                start,
                end: cmp.end,
                step,
                compare: cmp.compare,
                loc: toOptimizerLoc(state.sourceFile, stmt.loc),
              } satisfies CountedForHint);
            } else {
              const kernel = detectNumericForKernel(body, loopVar);
              if (kernel) {
                const id = `loop_hint_${state.hintIndex++}`;
                nextFor.optHintId = registerHint(state, {
                  kind: "numericForKernel",
                  id,
                  loopVar,
                  start,
                  end: cmp.end,
                  step,
                  compare: cmp.compare,
                  promotedVars: kernel.promotedVars,
                  loc: toOptimizerLoc(state.sourceFile, stmt.loc),
                } satisfies NumericForKernelHint);
              }
            }
          }
        }
      }

      out.push(nextFor);
      invalidateAssigned(env, stmt);
      continue;
    }

    if (stmt.kind === "while") {
      const whileEnv = cloneEnv(env);
      const whileAssigned = new Set<string>();
      collectAssignedNamesFromExpr(stmt.condition, whileAssigned);
      for (const s of stmt.body) collectAssignedNamesFromStmt(s, whileAssigned);
      for (const name of whileAssigned) whileEnv.delete(name);
      if (
        stmt.condition.kind === "Binary" &&
        stmt.condition.left.kind === "Identifier"
      ) {
        whileEnv.delete(stmt.condition.left.name);
      }
      const condition = foldExpr(stmt.condition, whileEnv, state.exactLiteralOf);
      const body = optimizeBlock(stmt.body, cloneEnv(whileEnv), state, stage);
      const nextWhile: Extract<TopLevelStmt, { kind: "while" }> = {
        ...stmt,
        condition,
        body,
      };

      if (stage === "counted-loop-detect" && condition.kind === "Binary") {
        if (condition.left.kind === "Identifier") {
          const loopVar = condition.left.name;
          const cmp = extractCountedCompare(condition, loopVar, whileEnv);
          const whileBody = isTrivialWhileBody(body, loopVar);
          if (cmp && whileBody && isStepCompatible(cmp.compare, whileBody.step)) {
            const id = `loop_hint_${state.hintIndex++}`;
            nextWhile.optHintId = registerHint(state, {
              kind: "countedWhile",
              id,
              loopVar,
              end: cmp.end,
              step: whileBody.step,
              compare: cmp.compare,
              loc: toOptimizerLoc(state.sourceFile, stmt.loc),
            } satisfies CountedWhileHint);
          }
        }
      }

      out.push(nextWhile);
      invalidateAssigned(env, stmt);
      continue;
    }

    // A loop body and a do-while condition run after earlier iterations: a fact
    // about a variable the loop assigns is stale there (`let n = 0; do { n++ }
    // while (n < 3)` folded the condition to `true` and never ended).
    if (stmt.kind === "doWhile") {
      const loopEnv = withoutLoopAssigned(env, stmt);
      const condition = foldExpr(stmt.condition, loopEnv, state.exactLiteralOf);
      const body = optimizeBlock(stmt.body, cloneEnv(loopEnv), state, stage);
      out.push({ ...stmt, condition, body });
      invalidateAssigned(env, stmt);
      continue;
    }

    if (stmt.kind === "forIn") {
      const object = foldExpr(stmt.object, env, state.exactLiteralOf);
      const body = optimizeBlock(stmt.body, withoutLoopAssigned(env, stmt), state, stage);
      out.push({ ...stmt, object, body });
      invalidateAssigned(env, stmt);
      continue;
    }

    if (stmt.kind === "forOf") {
      const iterable = foldExpr(stmt.iterable, env, state.exactLiteralOf);
      const body = optimizeBlock(stmt.body, withoutLoopAssigned(env, stmt), state, stage);
      out.push({ ...stmt, iterable, body });
      invalidateAssigned(env, stmt);
      continue;
    }

    if (stmt.kind === "try") {
      const tryBody = optimizeBlock(stmt.tryBody, cloneEnv(env), state, stage);
      const catchClause = stmt.catchClause
        ? {
            ...stmt.catchClause,
            body: optimizeBlock(stmt.catchClause.body, cloneEnv(env), state, stage),
          }
        : undefined;
      const finallyBlock = stmt.finallyBlock
        ? optimizeBlock(stmt.finallyBlock, cloneEnv(env), state, stage)
        : undefined;
      out.push({ ...stmt, tryBody, catchClause, finallyBlock });
      invalidateAssigned(env, stmt);
      continue;
    }

    if (stmt.kind === "throw") {
      out.push({ ...stmt, expression: foldExpr(stmt.expression, env, state.exactLiteralOf) });
      env.clear();
      continue;
    }

    if (stmt.kind === "function") {
      const fnBody = optimizeBlock(stmt.body, new Map(), state, stage);
      out.push({ ...stmt, body: fnBody });
      continue;
    }

    if (stmt.kind === "return") {
      out.push(
        stmt.value ? { ...stmt, value: foldExpr(stmt.value, env, state.exactLiteralOf) } : stmt,
      );
      continue;
    }

    if (stmt.kind === "break" || stmt.kind === "continue") {
      out.push(stmt);
      continue;
    }

    if (stage === "canonicalize") {
      fail(stage, state.sourceFile, `statement não suportado na canonicalização: ${stmt.kind}`);
    }
    out.push(stmt);
  }

  return out;
}

function verifyHintMir(state: OptimizationState): void {
  if (state.hints.size === 0) return;
  const program: MIRProgram = { functions: [] };
  for (const hint of state.hints.values()) {
    if (hint.kind === "countedFor" || hint.kind === "numericForKernel") {
      program.functions.push(buildCountedForMir(hint));
    } else {
      program.functions.push(buildCountedWhileMir(hint));
    }
  }
  const errors = verifyMirProgram(program);
  if (errors.length > 0) {
    fail("ssa-verify", state.sourceFile, errors[0]!);
  }
}

type PresenceState = Map<string, boolean>;

function presenceKey(node: {
  object: IRNode;
  layoutId: string;
  field: string;
}): string | null {
  if (node.object.kind !== "Identifier") return null;
  return `${node.object.name}::${node.layoutId}::${node.field}`;
}

function clearPresenceStateOnCall(node: IRNode, state: PresenceState): void {
  switch (node.kind) {
    case "Call":
      state.clear();
      return;
    case "Binary":
      clearPresenceStateOnCall(node.left, state);
      clearPresenceStateOnCall(node.right, state);
      return;
    case "Unary":
      clearPresenceStateOnCall(node.operand, state);
      return;
    case "Conditional":
      clearPresenceStateOnCall(node.condition, state);
      clearPresenceStateOnCall(node.consequent, state);
      clearPresenceStateOnCall(node.alternate, state);
      return;
    case "NullishCoalescing":
      clearPresenceStateOnCall(node.left, state);
      clearPresenceStateOnCall(node.right, state);
      return;
    case "Assignment":
      clearPresenceStateOnCall(node.target, state);
      clearPresenceStateOnCall(node.value, state);
      return;
    case "PrefixIncDec":
    case "PostfixIncDec":
      clearPresenceStateOnCall(node.target, state);
      return;
    case "MemberAccess":
      clearPresenceStateOnCall(node.object, state);
      if (typeof node.property !== "string") {
        clearPresenceStateOnCall(node.property, state);
      }
      return;
    case "LoadField":
      clearPresenceStateOnCall(node.object, state);
      return;
    case "StoreField":
      clearPresenceStateOnCall(node.object, state);
      clearPresenceStateOnCall(node.value, state);
      return;
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      clearPresenceStateOnCall(node.object, state);
      return;
    case "ObjectLiteral":
      for (const property of node.properties) {
        clearPresenceStateOnCall(property.value, state);
      }
      return;
    case "ArrayLiteral":
      for (const element of node.elements) {
        clearPresenceStateOnCall(element, state);
      }
      return;
    case "TemplateLiteral":
      for (const expr of node.expressions) {
        clearPresenceStateOnCall(expr, state);
      }
      return;
    case "TaggedTemplate":
      clearPresenceStateOnCall(node.tag, state);
      for (const expr of node.expressions) {
        clearPresenceStateOnCall(expr, state);
      }
      return;
    case "Closure":
      clearPresenceStateOnCall(node.environment, state);
      return;
    default:
      return;
  }
}

function foldPresenceExpr(node: IRNode, state: PresenceState): IRNode {
  switch (node.kind) {
    case "Binary":
      return {
        ...node,
        left: foldPresenceExpr(node.left, state),
        right: foldPresenceExpr(node.right, state),
      };
    case "Unary":
      return { ...node, operand: foldPresenceExpr(node.operand, state) };
    case "Conditional":
      return {
        ...node,
        condition: foldPresenceExpr(node.condition, state),
        consequent: foldPresenceExpr(node.consequent, state),
        alternate: foldPresenceExpr(node.alternate, state),
      };
    case "NullishCoalescing":
      return {
        ...node,
        left: foldPresenceExpr(node.left, state),
        right: foldPresenceExpr(node.right, state),
      };
    case "Call":
      return {
        ...node,
        callee: foldPresenceExpr(node.callee, state),
        args: node.args.map((arg) => foldPresenceExpr(arg, state)),
      };
    case "Assignment":
      return {
        ...node,
        target:
          node.target.kind === "Identifier"
            ? node.target
            : {
                ...node.target,
                object: foldPresenceExpr(node.target.object, state),
                property:
                  typeof node.target.property === "string"
                    ? node.target.property
                    : foldPresenceExpr(node.target.property, state),
              },
        value: foldPresenceExpr(node.value, state),
      };
    case "PrefixIncDec":
    case "PostfixIncDec":
      if (node.target.kind === "Identifier") return node;
      return {
        ...node,
        target: {
          ...node.target,
          object: foldPresenceExpr(node.target.object, state),
          property:
            typeof node.target.property === "string"
              ? node.target.property
              : foldPresenceExpr(node.target.property, state),
        },
      };
    case "MemberAccess":
      return {
        ...node,
        object: foldPresenceExpr(node.object, state),
        property:
          typeof node.property === "string"
            ? node.property
            : foldPresenceExpr(node.property, state),
      };
    case "LoadField":
      return {
        ...node,
        object: foldPresenceExpr(node.object, state),
      };
    case "StoreField":
      return {
        ...node,
        object: foldPresenceExpr(node.object, state),
        value: foldPresenceExpr(node.value, state),
      };
    case "CheckPresence": {
      const object = foldPresenceExpr(node.object, state);
      const key = presenceKey({ object, layoutId: node.layoutId, field: node.field });
      if (key != null && state.has(key)) {
        return {
          kind: "BooleanLiteral",
          value: state.get(key) === true,
          loc: node.loc,
        };
      }
      return { ...node, object };
    }
    case "SetPresence":
    case "ClearPresence":
      return {
        ...node,
        object: foldPresenceExpr(node.object, state),
      };
    case "ObjectLiteral":
      return {
        ...node,
        properties: node.properties.map((property) => ({
          key: property.key,
          value: foldPresenceExpr(property.value, state),
        })),
      };
    case "ArrayLiteral":
      return {
        ...node,
        elements: node.elements.map((element) => foldPresenceExpr(element, state)),
      };
    case "TemplateLiteral":
      return {
        ...node,
        expressions: node.expressions.map((expr) => foldPresenceExpr(expr, state)),
      };
    case "TaggedTemplate":
      return {
        ...node,
        tag: foldPresenceExpr(node.tag, state),
        expressions: node.expressions.map((expr) => foldPresenceExpr(expr, state)),
      };
    case "Closure":
      return {
        ...node,
        environment: foldPresenceExpr(node.environment, state),
      };
    default:
      return node;
  }
}

function applyPresenceEffects(node: IRNode, state: PresenceState): void {
  switch (node.kind) {
    case "SetPresence": {
      const key = presenceKey(node);
      if (key != null) state.set(key, true);
      break;
    }
    case "ClearPresence": {
      const key = presenceKey(node);
      if (key != null) state.set(key, false);
      break;
    }
    case "StoreField": {
      const key = node.optional ? presenceKey(node) : null;
      if (key != null) state.set(key, true);
      break;
    }
    default:
      break;
  }
  clearPresenceStateOnCall(node, state);
}

function foldPresenceBlock(
  statements: TopLevelStmt[],
  state: PresenceState = new Map(),
): TopLevelStmt[] {
  const out: TopLevelStmt[] = [];
  for (const stmt of statements) {
    switch (stmt.kind) {
      case "decl": {
        const initializer = foldPresenceExpr(stmt.initializer, state);
        const next = { ...stmt, initializer };
        out.push(next);
        clearPresenceStateOnCall(initializer, state);
        break;
      }
      case "expr": {
        const ir = foldPresenceExpr(stmt.ir, state);
        out.push({ ...stmt, ir });
        applyPresenceEffects(ir, state);
        break;
      }
      case "if": {
        const condition = foldPresenceExpr(stmt.condition, state);
        const thenState = new Map(state);
        const elseState = new Map(state);
        const then = foldPresenceBlock(stmt.then, thenState);
        const elseBranch = stmt.else ? foldPresenceBlock(stmt.else, elseState) : undefined;
        out.push({ ...stmt, condition, then, else: elseBranch });
        state.clear();
        break;
      }
      case "for": {
        const init = foldPresenceBlock(stmt.init, new Map(state));
        const condition = foldPresenceExpr(stmt.condition, state);
        const update = stmt.update ? foldPresenceExpr(stmt.update, state) : null;
        const body = foldPresenceBlock(stmt.body, new Map(state));
        out.push({ ...stmt, init, condition, update, body });
        state.clear();
        break;
      }
      case "forIn": {
        const object = foldPresenceExpr(stmt.object, state);
        const body = foldPresenceBlock(stmt.body, new Map(state));
        out.push({ ...stmt, object, body });
        state.clear();
        break;
      }
      case "forOf": {
        const iterable = foldPresenceExpr(stmt.iterable, state);
        const body = foldPresenceBlock(stmt.body, new Map(state));
        out.push({ ...stmt, iterable, body });
        state.clear();
        break;
      }
      case "while":
      case "doWhile": {
        const condition = foldPresenceExpr(stmt.condition, state);
        const body = foldPresenceBlock(stmt.body, new Map(state));
        out.push({ ...stmt, condition, body });
        state.clear();
        break;
      }
      case "switch": {
        const discriminant = foldPresenceExpr(stmt.discriminant, state);
        const clauses = stmt.clauses.map((clause) =>
          clause.type === "case"
            ? {
                ...clause,
                value: foldPresenceExpr(clause.value, state),
                body: foldPresenceBlock(clause.body, new Map(state)),
              }
            : {
                ...clause,
                body: foldPresenceBlock(clause.body, new Map(state)),
              }
        );
        out.push({ ...stmt, discriminant, clauses });
        state.clear();
        break;
      }
      case "try": {
        const tryBody = foldPresenceBlock(stmt.tryBody, new Map(state));
        const catchClause = stmt.catchClause
          ? {
              ...stmt.catchClause,
              body: foldPresenceBlock(stmt.catchClause.body, new Map()),
            }
          : undefined;
        const finallyBlock = stmt.finallyBlock
          ? foldPresenceBlock(stmt.finallyBlock, new Map(state))
          : undefined;
        out.push({ ...stmt, tryBody, catchClause, finallyBlock });
        state.clear();
        break;
      }
      case "throw": {
        const expression = foldPresenceExpr(stmt.expression, state);
        out.push({ ...stmt, expression });
        state.clear();
        break;
      }
      case "function": {
        const body = foldPresenceBlock(stmt.body, new Map());
        out.push({ ...stmt, body });
        break;
      }
      case "return": {
        const value = stmt.value ? foldPresenceExpr(stmt.value, state) : undefined;
        out.push({ ...stmt, value });
        state.clear();
        break;
      }
      case "break":
      case "continue":
        out.push(stmt);
        break;
    }
  }
  return out;
}

function runStage(
  stage: OptimizerStage,
  current: TopLevelStmt[],
  state: OptimizationState,
): TopLevelStmt[] {
  switch (stage) {
    case "canonicalize":
    case "const-prop":
    case "dce":
    case "cfg-simplify":
    case "counted-loop-detect":
      return optimizeBlock(current, new Map(), state, stage);
    case "escape-analysis":
      return scalarReplaceObjects(current);
    case "presence-fold":
      return foldPresenceBlock(current);
    case "redundant-presence-elim":
      return foldPresenceBlock(current);
    case "typed-field-scalar":
      return scalarReplaceObjects(current);
    case "ssa-build":
      // SSA construction is modeled in MIR builders per-loop hint.
      return current;
    case "ssa-verify":
      verifyHintMir(state);
      return current;
    case "licm":
    case "strength-reduction":
    case "induction-simplify":
    case "inline-restricted":
      // Reserved stages: deterministic no-op for unsupported nodes in this phase.
      return current;
  }
}

export function optimizeProgram(params: OptimizeProgramParams): OptimizerOutput {
  if (params.optLevel === "O0") {
    return {
      statements: params.statements,
      hints: new Map(),
    };
  }

  const closureMutatedNames = new Set<string>();
  collectClosureMutatedNames(params.statements, closureMutatedNames);

  const state: OptimizationState = {
    sourceFile: params.sourceFile,
    level: params.optLevel,
    exactLiteralOf: params.exactLiteralOf,
    hints: new Map(),
    hintIndex: 0,
    closureMutatedNames,
  };

  let current = params.statements;
  const stages = stagesForLevel(params.optLevel);
  for (const [at, stage] of stages.entries()) {
    params.count?.(at, stages.length);
    try {
      current = runStage(stage, current, state);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.startsWith("[opt:")) throw error;
      throw new Error(`[opt:${stage}] ${message} at ${params.sourceFile}:?:?`);
    }
  }

  return {
    statements: current,
    hints: state.hints,
  };
}

export type { OptLevel } from "./types.ts";
