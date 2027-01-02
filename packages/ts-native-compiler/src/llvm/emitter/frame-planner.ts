/**
 * Function-frame local slot planner used to pre-allocate deterministic frame size.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import { NATIVE_LOGICAL_MEMBER_INTRINSIC } from "../../features/ts/catalog.ts";
import { assignmentActs } from "./write-order.ts";
import type {
  IRNode,
  IRObjectLiteral,
  TopLevelStmt,
} from "../../ir/nodes.ts";
import { NATIVE_TS_ARRAY_INTRINSICS } from "../../features/ts/catalog.ts";

interface PlannedMeta {
  objectLiteral?: IRObjectLiteral;
  objectKeys?: string[];
  arrayElements?: IRNode[];
}

/** Parametros do `function` declarado com esse nome (0 se nao ha): o emissor reserva um slot por parametro. */
type DirectCalleeParamCount = (name: string) => number;

const NO_DIRECT_CALLEES: DirectCalleeParamCount = () => 0;

class PlanningScope {
  private readonly parent: PlanningScope | null;
  private readonly bindings = new Map<string, PlannedMeta>();

  /** Aridade dos callees diretos: herdada do escopo raiz. */
  readonly directCalleeParamCount: DirectCalleeParamCount;

  constructor(
    parent: PlanningScope | null = null,
    directCalleeParamCount: DirectCalleeParamCount = parent?.directCalleeParamCount ?? NO_DIRECT_CALLEES,
  ) {
    this.parent = parent;
    this.directCalleeParamCount = directCalleeParamCount;
  }

  child(): PlanningScope {
    return new PlanningScope(this);
  }

  get(name: string): PlannedMeta | undefined {
    const local = this.bindings.get(name);
    if (local) return local;
    return this.parent?.get(name);
  }

  set(name: string, meta: PlannedMeta): void {
    this.bindings.set(name, { ...meta });
  }
}

function cloneMeta(meta: PlannedMeta | undefined): PlannedMeta {
  if (!meta) return {};
  return {
    objectLiteral: meta.objectLiteral,
    objectKeys: meta.objectKeys ? [...meta.objectKeys] : undefined,
    arrayElements: meta.arrayElements ? [...meta.arrayElements] : undefined,
  };
}

function inferMetaFromExpr(expr: IRNode, scope: PlanningScope): PlannedMeta {
  if (expr.kind === "ObjectLiteral") {
    return {
      objectLiteral: expr,
      objectKeys: expr.properties.map((p) => p.key),
    };
  }
  if (expr.kind === "ArrayLiteral") {
    return {
      arrayElements: [...expr.elements],
    };
  }
  if (expr.kind === "Identifier") {
    return cloneMeta(scope.get(expr.name));
  }
  return {};
}

function resolveForInKeys(node: IRNode, scope: PlanningScope): string[] | null {
  if (node.kind === "ObjectLiteral") {
    return node.properties.map((p) => p.key);
  }

  if (node.kind === "Identifier") {
    const meta = scope.get(node.name);
    return meta?.objectKeys ? [...meta.objectKeys] : null;
  }

  if (
    node.kind === "MemberAccess" &&
    node.object.kind === "Identifier" &&
    typeof node.property === "string"
  ) {
    const meta = scope.get(node.object.name);
    const lit = meta?.objectLiteral;
    if (!lit) return null;
    const prop = lit.properties.find((p) => p.key === node.property);
    if (!prop || prop.value.kind !== "ObjectLiteral") return null;
    return prop.value.properties.map((p) => p.key);
  }

  return null;
}

function resolveForOfElements(node: IRNode, scope: PlanningScope): IRNode[] | null {
  if (node.kind === "ArrayLiteral") {
    return [...node.elements];
  }
  if (node.kind === "Identifier") {
    const meta = scope.get(node.name);
    return meta?.arrayElements ? [...meta.arrayElements] : null;
  }
  return null;
}

function estimateExprLocalSlots(expr: IRNode | undefined, scope: PlanningScope): number {
  const directCalleeParamCount = scope.directCalleeParamCount;
  if (!expr) return 0;
  let total = 0;
  const seen = new Set<object>();

  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (seen.has(value)) return;
    seen.add(value);

    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }

    const maybeNode = value as { kind?: string; op?: string; args?: unknown; callee?: IRNode; target?: IRNode; value?: IRNode };
    // Literal de objeto com campos: o objeto em construcao vive num slot do frame
    // (runtime-core.ts emitObjectAlloc).
    if (maybeNode.kind === "ObjectLiteral") total += 1;
    if (maybeNode.kind === "ArrayLiteral") total += 1;
    if (maybeNode.kind === "Binary" && maybeNode.op === "in") total += 2;
    // Compound member writes preserve receiver, computed key, old value, RHS and
    // result across nested calls. Identifier bitwise writes preserve old/RHS.
    if (maybeNode.kind === "Assignment" && maybeNode.op !== "assign") {
      if (maybeNode.target?.kind === "MemberAccess") total += 5;
      else if (maybeNode.target?.kind === "Identifier" &&
        (maybeNode.op === "bandAssign" || maybeNode.op === "borAssign" || maybeNode.op === "bxorAssign" ||
          maybeNode.op === "shlAssign" || maybeNode.op === "shrAssign" || maybeNode.op === "ushrAssign" ||
          maybeNode.op === "modAssign" || maybeNode.op === "powAssign" ||
          // expr.ts guarda lhs e rhs em slots do frame quando o rhs esgota o pool (`x += f()`, KNOWN_ISSUES 335);
          // contar sempre e conservador: sobra slot, nunca falta.
          maybeNode.op === "addAssign" || maybeNode.op === "subAssign" || maybeNode.op === "mulAssign" ||
          maybeNode.op === "divAssign")) total += 2;
    }
    // `object.key++` keeps the receiver, the key, the old value and the result (expr.ts emitPropertyIncDec).
    if ((maybeNode.kind === "PostfixIncDec" || maybeNode.kind === "PrefixIncDec") && maybeNode.target?.kind === "MemberAccess") total += 4;
    // `object[key] = value()` keeps the object, the key and the value (expr.ts stageMember).
    if (maybeNode.kind === "Assignment" && maybeNode.op === "assign" && maybeNode.target?.kind === "MemberAccess" && maybeNode.value !== undefined &&
      assignmentActs({ kind: "Assignment", op: "assign", target: maybeNode.target, value: maybeNode.value })) total += 3;
    // ArraySetLength stages receiver/RHS plus two bounded scratch words.
    if ((maybeNode.kind === "Assignment" || maybeNode.kind === "PostfixIncDec" || maybeNode.kind === "PrefixIncDec") &&
      maybeNode.target?.kind === "MemberAccess" &&
      (maybeNode.target.property === "length" ||
        (typeof maybeNode.target.property !== "string" && maybeNode.target.property.kind === "StringLiteral" &&
          maybeNode.target.property.value === "length"))) total += 4;
    if (maybeNode.kind === "Call" && Array.isArray(maybeNode.args)) {
      // args + 1: o alvo da chamada (closure/array do push) sobrevive a avaliacao dos
      // args num slot do frame (expr.ts emitInvokeClosure/call generico,
      // runtime-core.ts emitNativeArrayPush) — sem contar esse slot o orcamento
      // estourava em funcoes grandes ("local slot budget exceeded (279)").
      // Chamada direta a `function` declarada: o emissor reserva um slot por PARAMETRO
      // do callee (omitidos viram undefined, prepareCallArgumentSlots), nao so por
      // argumento passado. Sombreamento por binding local so faz o emissor usar menos.
      const directArity = maybeNode.callee?.kind === "Identifier" && !(maybeNode as { isNew?: boolean }).isNew
        ? directCalleeParamCount(maybeNode.callee.name)
        : 0;
      total += Math.max(maybeNode.args.length, directArity) + 1;
      // An element of a typed array keeps its operands (typed-element.ts); `op=` and `++` also the old and new values.
      // `??=` through a receiver evaluated once (logical-member.ts) has the same shape as `op=`.
      if ("typedElement" in maybeNode || keepsOperands(maybeNode.callee)) total += maybeNode.args.length === 4 ? 20 : maybeNode.args.length;
      // A receiver call keeps the chosen function, its `this` and the invocation
      // environment separately while evaluating arguments (emitMethodCallEnvironment).
      if ("thisArg" in maybeNode && maybeNode.thisArg) total += "builtin" in maybeNode ? 3 : 2;
      // A function that is a value may be a method of a class, which gets bound (emitBindUnboundClassMethod).
      else if (directArity === 0 && !(maybeNode.callee?.kind === "Identifier" && maybeNode.callee.name.startsWith("__ntsc_"))) total += 1;
      // Splice stages each operand plus nine bounded scratch words. The regular
      // Call budget already accounts for the operands and one scratch word.
      if (maybeNode.callee?.kind === "Identifier" && maybeNode.callee.name === NATIVE_TS_ARRAY_INTRINSICS.spliceNative) total += 8;
      // `new C(...)`: the class seen at emit time builds statically; otherwise
      // the callee, the argument list and the `__construct` call each take a slot
      // (expr.ts emitDynamicConstruct), and a spread list two more.
      if ((maybeNode as { isNew?: boolean }).isNew) total += maybeNode.args.length + 6;
    }

    for (const [key, child] of Object.entries(value)) {
      if (key === "loc") continue;
      visit(child);
    }
  };

  visit(expr);
  return total;
}

/** The element calls the emitter expands whatever their `typedElement` (typed-element.ts, logical-member.ts). */
function keepsOperands(callee: IRNode | undefined): boolean {
  return callee?.kind === "Identifier" && (callee.name === NATIVE_LOGICAL_MEMBER_INTRINSIC || /^__ntsc_typed_(update|incdec)/.test(callee.name));
}

// 64 slots (512 bytes) para o jmp_buf da ativacao + 1 para o old jmp_buf +
// 1 para o retorno do setjmp. Mantido em sincronia com emitTryStatement.
export const TRY_ACTIVATION_RECORD_SLOTS = 66;

function estimateBlockLocalSlots(
  statements: TopLevelStmt[],
  scope: PlanningScope,
  nativeObjectsGetObjectName: string | null,
): number {
  let total = 0;
  for (const stmt of statements) {
    total += estimateStmtLocalSlots(stmt, scope, nativeObjectsGetObjectName);
  }
  return total;
}

function estimateForInResolvedBranch(
  stmt: Extract<TopLevelStmt, { kind: "forIn" }>,
  keys: string[],
  scope: PlanningScope,
  nativeObjectsGetObjectName: string | null,
): number {
  const branchScope = scope.child();
  let total = 0;

  for (const _key of keys) {
    const iterScope = branchScope.child();
    if (!stmt.reuseVariable) {
      total += 1;
      iterScope.set(stmt.variable, {});
    }
    total += estimateBlockLocalSlots(stmt.body, iterScope, nativeObjectsGetObjectName);
  }

  return total;
}

function estimateForInRuntimeBranch(
  stmt: Extract<TopLevelStmt, { kind: "forIn" }>,
  scope: PlanningScope,
  nativeObjectsGetObjectName: string | null,
): number {
  const runtimeScope = scope.child();
  let total = 0;

  let bodyScope = runtimeScope;
  if (!stmt.reuseVariable) {
    total += 1;
    bodyScope = runtimeScope.child();
    bodyScope.set(stmt.variable, {});
  }

  total += estimateBlockLocalSlots(stmt.body, bodyScope, nativeObjectsGetObjectName);
  return total;
}

/** The jumps that may leave a `try`: the emitter writes its `finally` once for each of them, besides the usual end. */
function jumpCount(statements: readonly TopLevelStmt[]): number {
  let count = 0;
  for (const stmt of statements) {
    if (stmt.kind === "return" || stmt.kind === "break" || stmt.kind === "continue") count += 1;
    else if (stmt.kind === "if") count += jumpCount(stmt.then) + jumpCount(stmt.else ?? []);
    else if (stmt.kind === "for" || stmt.kind === "forIn" || stmt.kind === "forOf" || stmt.kind === "while" || stmt.kind === "doWhile") count += jumpCount(stmt.body);
    else if (stmt.kind === "switch") for (const clause of stmt.clauses) count += jumpCount(clause.body);
    else if (stmt.kind === "try") {
      const inner = jumpCount(stmt.tryBody) + jumpCount(stmt.catchClause?.body ?? []);
      count += inner + (1 + inner) * jumpCount(stmt.finallyBlock ?? []);
    }
  }
  return count;
}

function estimateStmtLocalSlots(
  stmt: TopLevelStmt,
  scope: PlanningScope,
  nativeObjectsGetObjectName: string | null,
): number {
  if (stmt.kind === "decl") {
    scope.set(stmt.name, inferMetaFromExpr(stmt.initializer, scope));
    return 1 + estimateExprLocalSlots(stmt.initializer, scope);
  }

  if (stmt.kind === "expr") {
    const ir = stmt.ir;
    if (
      ir.kind === "Assignment" &&
      ir.target.kind === "Identifier" &&
      ir.op === "assign"
    ) {
        scope.set(ir.target.name, inferMetaFromExpr(ir.value, scope));
    }
    return estimateExprLocalSlots(ir, scope);
  }

  if (stmt.kind === "if") {
    let total = estimateExprLocalSlots(stmt.condition, scope);
    total += estimateBlockLocalSlots(stmt.then, scope.child(), nativeObjectsGetObjectName);
    if (stmt.else?.length) {
      total += estimateBlockLocalSlots(
        stmt.else,
        scope.child(),
        nativeObjectsGetObjectName,
      );
    }
    return total;
  }

  if (stmt.kind === "for") {
    const forScope = scope.child();
    let total = estimateExprLocalSlots(stmt.condition, scope) +
      estimateExprLocalSlots(stmt.update ?? undefined, scope);
    total += estimateBlockLocalSlots(stmt.init, forScope, nativeObjectsGetObjectName);
    total += estimateBlockLocalSlots(stmt.body, forScope, nativeObjectsGetObjectName);
    return total;
  }

  if (stmt.kind === "forIn") {
    const forInScope = scope.child();
    const iterableSlots = estimateExprLocalSlots(stmt.object, scope);

    if (stmt.object.kind === "NullishCoalescing") {
      const left = resolveForInKeys(stmt.object.left, forInScope);
      const right = resolveForInKeys(stmt.object.right, forInScope);
      if (left && right) {
        return (
          iterableSlots +
          estimateForInResolvedBranch(
            stmt,
            left,
            forInScope,
            nativeObjectsGetObjectName,
          ) +
          estimateForInResolvedBranch(
            stmt,
            right,
            forInScope,
            nativeObjectsGetObjectName,
          )
        );
      }
    }

    const keys = resolveForInKeys(stmt.object, forInScope);
    if (keys) {
      return iterableSlots + estimateForInResolvedBranch(
        stmt,
        keys,
        forInScope,
        nativeObjectsGetObjectName,
      );
    }

    if (
      stmt.object.kind === "Call" &&
      stmt.object.callee.kind === "Identifier" &&
      nativeObjectsGetObjectName &&
      stmt.object.callee.name === nativeObjectsGetObjectName
    ) {
      return iterableSlots +
        estimateForInRuntimeBranch(stmt, forInScope, nativeObjectsGetObjectName);
    }

    // Conservador para cenários não resolvidos.
    return iterableSlots +
      estimateForInRuntimeBranch(stmt, forInScope, nativeObjectsGetObjectName);
  }

  if (stmt.kind === "forOf") {
    // The emitter runs one indexed loop over the iterable's current contents
    // (statements-loops.ts): the items and index locals, the element, and the
    // body once. Counting the body per element known at compile time gave an
    // empty `[]` that grows by push no slots at all (local slot budget exceeded).
    const iterScope = scope.child();
    const elements = resolveForOfElements(stmt.iterable, scope);
    if (elements !== null && elements.length > 0) iterScope.set(stmt.variable, inferMetaFromExpr(elements[0]!, iterScope));
    return estimateExprLocalSlots(stmt.iterable, scope) + 3 +
      estimateBlockLocalSlots(stmt.body, iterScope, nativeObjectsGetObjectName);
  }

  if (stmt.kind === "while" || stmt.kind === "doWhile") {
    return estimateExprLocalSlots(stmt.condition, scope) +
      estimateBlockLocalSlots(stmt.body, scope.child(), nativeObjectsGetObjectName);
  }

  if (stmt.kind === "switch") {
    const switchScope = scope.child();
    let total = estimateExprLocalSlots(stmt.discriminant, scope);
    for (const clause of stmt.clauses) {
      if (clause.type === "case") {
        total += estimateExprLocalSlots(clause.value, scope);
      }
      total += estimateBlockLocalSlots(
        clause.body,
        switchScope,
        nativeObjectsGetObjectName,
      );
    }
    return total;
  }

  if (stmt.kind === "try") {
    const tryScope = scope.child();
    // Registro de ativacao do try (jmp_buf + old + setjmp-ret) vive no FRAME
    // quando o try esta dentro de funcao: BSS estatico por try-site nao e
    // reentrante e recursao clobberava o contexto salvo (loop de longjmp).
    let total = TRY_ACTIVATION_RECORD_SLOTS;
    total += estimateBlockLocalSlots(stmt.tryBody, tryScope, nativeObjectsGetObjectName);
    if (stmt.catchClause) {
      if (stmt.catchClause.variable) {
        total += 1;
        tryScope.set(stmt.catchClause.variable, {});
      }
      total += estimateBlockLocalSlots(
        stmt.catchClause.body,
        tryScope,
        nativeObjectsGetObjectName,
      );
    }
    if (stmt.finallyBlock?.length) {
      const copies = 1 + jumpCount(stmt.tryBody) + jumpCount(stmt.catchClause?.body ?? []);
      total += copies * estimateBlockLocalSlots(
        stmt.finallyBlock,
        tryScope,
        nativeObjectsGetObjectName,
      );
    }
    return total;
  }

  if (stmt.kind === "throw") {
    return estimateExprLocalSlots(stmt.expression, scope);
  }

  if (stmt.kind === "return") {
    // The value waits in a slot when the `return` leaves a `try`.
    return 1 + estimateExprLocalSlots(stmt.value, scope);
  }

  return 0;
}

/**
 * The planner estimates source-level IR, but lowering can synthesize helper calls and argument scratch slots while
 * emission is in progress. This bounded guard covers the generated calls that are not visible as ordinary Call nodes.
 */
export const SYNTHESIZED_SLOT_GUARD = 64;

export function estimateFunctionLocalSlotBudget(
  statements: TopLevelStmt[],
  nativeObjectsGetObjectName: string | null,
  directCalleeParamCount: DirectCalleeParamCount = NO_DIRECT_CALLEES,
): number {
  const scope = new PlanningScope(null, directCalleeParamCount);
  return estimateBlockLocalSlots(statements, scope, nativeObjectsGetObjectName);
}

/** The most temporaries that one statement of a module needs: each statement starts over (`slots.ts`). */
export function estimateModuleSlotBudget(
  statements: readonly TopLevelStmt[],
  nativeObjectsGetObjectName: string | null,
  directCalleeParamCount: DirectCalleeParamCount = NO_DIRECT_CALLEES,
): number {
  const scope = new PlanningScope(null, directCalleeParamCount);
  let most = 0;
  for (const statement of statements) most = Math.max(most, estimateStmtLocalSlots(statement, scope, nativeObjectsGetObjectName));
  return most + SYNTHESIZED_SLOT_GUARD;
}
