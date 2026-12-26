/**
 * Plano da convencao FP interna: `number` em d{k}/xmm{k} (argumentos) e d0/xmm0 (retorno)
 * para funcoes PRIVADAS cujas referencias sao todas chamadas diretas.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 * Nao deve emitir assembly nem conhecer o `AssemblyBuilder`: so le a IR e devolve (a) o mapa
 * de funcoes elegiveis e (b) o corpo reescrito, em que a leitura de um parametro/local FP
 * vira a chamada intrinseca `__ntsc_f64_slot(id)` (so a lane de double sabe emiti-la).
 *
 * Fecha o mundo: como TODA referencia a funcao e uma chamada direta conhecida, nao existe
 * chamador "Value" a atender; a convencao e uma especializacao, sem ponto de entrada duplo.
 * A regra de ouro e a do custo: um parametro/retorno FP so existe se NENHUM uso o obriga a
 * virar Value (cada leitura em contexto Value reboxaria); na duvida a funcao fica como esta.
 */
import type { IRFunctionDeclaration, IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { NATIVE_TS_MEM_INTRINSICS, NATIVE_TS_NUMBER_INTRINSICS } from "../../features/ts/catalog.ts";

/** Leitura de um slot FP cru (parametro ou local) da funcao em emissao: `__ntsc_f64_slot(id)`. */
export const F64_SLOT_INTRINSIC = "__ntsc_f64_slot";
/** Gravacao de um slot FP cru: `__ntsc_f64_set(id, valor)` (so em posicao de statement). */
export const F64_SET_INTRINSIC = "__ntsc_f64_set";

export type F64CompareWrapperOp = "lt" | "le" | "gt" | "ge" | "eq" | "ne";
export type F64WrapperOp = "add" | "sub" | "mul" | "div" | "normalize" | F64CompareWrapperOp;

/** A operacao do wrapper e uma comparacao (resultado booleano, operandos numericos). */
export function isCompareWrapperOp(op: F64WrapperOp | undefined): op is F64CompareWrapperOp {
  return op === "lt" || op === "le" || op === "gt" || op === "ge" || op === "eq" || op === "ne";
}

export interface F64FunctionAbi {
  /** Indices (em `params`) dos parametros FP, em ordem: o k-esimo vai em d{k}/xmm{k}. */
  readonly fpParams: readonly number[];
  /** O resultado vai em d0/xmm0 e nenhum caminho cai no fim do corpo. */
  readonly returnsFp: boolean;
  /** Quantidade de slots FP de locais (ids a partir de `fpParams.length`). */
  readonly localSlots: number;
}

export interface F64AbiPlan {
  readonly functions: ReadonlyMap<string, F64FunctionAbi>;
  /** Corpo reescrito das funcoes de `functions`. */
  readonly bodies: ReadonlyMap<string, TopLevelStmt[]>;
  /** Funcoes (e intrinsecos) que so repassam os dois primeiros argumentos a um intrinseco `native:number`. */
  readonly wrappers: ReadonlyMap<string, F64WrapperOp>;
}

export interface F64AbiOptions {
  readonly enabled: boolean;
  readonly locals: boolean;
  readonly select: boolean;
  /** A funcao tem simbolo proprio nao exportado (`functionSymbols` do contexto). */
  readonly isPrivate: (name: string) => boolean;
  /** O tipo estatico do no (campo tipado, elemento, chamada de metodo) e `number`: prova do checker, sem consultar nomes de variavel. */
  readonly isNumberTyped: (node: IRNode) => boolean;
  /** Registradores de argumento do alvo (o env ocupa um). */
  readonly argRegCount: number;

}

/**
 * Chaves de ambiente (lidas na compilacao). Default OFF ate a fixture-mae passar nos 4 modos:
 * `NTSC_F64_ABI=0` desliga retorno/argumento FP (ligado por padrao); `NTSC_F64_LOCALS=0` desliga locais crus;
 * `NTSC_F64_LOCAL_EVIDENCE=1` volta a exigir fracao evidente nos locais crus; `NTSC_F64_RANKED_SLOTS=0` volta ao tudo-ou-nada do orcamento de slots; `NTSC_F64_SELECT=0` tira `c ? a : b` da lane. `NTSC_F64_LANE=0` desliga a lane inteira (pre-requisito).
 */
export function f64AbiEnabled(): boolean {
  return process.env.NTSC_F64_LANE !== "0" && process.env.NTSC_F64_ABI !== "0";
}
export function f64LocalsEnabled(): boolean {
  return f64AbiEnabled() && process.env.NTSC_F64_LOCALS !== "0";
}
/** Provas do checker (`numberField`, `decl.numberTyped`) valem so em palavra de 64 bits; `NTSC_F64_NUMBER_FIELD=0` as desliga. */
export function numberProofEnabled(wordSize: number): boolean {
  return wordSize === 8 && process.env.NTSC_F64_NUMBER_FIELD !== "0";
}
/** `NTSC_F64_CMP=0` tira `lt/le/gt/ge/eq/ne` (intrinseco `native:number` e wrappers) da lane e da convencao FP. */
export function f64CompareEnabled(): boolean {
  return f64AbiEnabled() && process.env.NTSC_F64_CMP !== "0";
}
/** `NTSC_F64_INT32=0` tira `x | 0`, `x >> 0`, `x >>> 0` (e `^ 0`) da lane: voltam ao caminho de Value. */
export function f64Int32Enabled(): boolean {
  return f64AbiEnabled() && process.env.NTSC_F64_INT32 !== "0";
}
export function f64SelectEnabled(): boolean {
  return f64AbiEnabled() && process.env.NTSC_F64_SELECT !== "0";
}

/**
 * `x | 0`, `0 | x`, `x ^ 0`, `x >> 0` ou `x >>> 0` (a conversao para int32/uint32 do idioma): o operando e a outra
 * metade; o operador de bit com 0 e a identidade sobre o inteiro, entao o resultado e so ToInt32/ToUint32 do operando.
 */
export function int32SinkOf(node: Extract<IRNode, { kind: "Binary" }>): { readonly operand: IRNode; readonly unsigned: boolean } | null {
  const isZero = (n: IRNode): boolean => n.kind === "Literal" && n.value === 0 && !Object.is(n.value, -0);
  switch (node.op) {
    case "bor": case "bxor":
      if (isZero(node.right)) return { operand: node.left, unsigned: false };
      return isZero(node.left) ? { operand: node.right, unsigned: false } : null;
    case "shr": return isZero(node.right) ? { operand: node.left, unsigned: false } : null;
    case "ushr": return isZero(node.right) ? { operand: node.left, unsigned: true } : null;
    default: return null;
  }
}

export const EMPTY_F64_ABI_PLAN: F64AbiPlan = { functions: new Map(), bodies: new Map(), wrappers: new Map() };

const MAX_FP_PARAMS = 6;
/** O primeiro slot de frame de um local FP tem de ficar a +-255 bytes do frame (sem temporario do backend). */
const MAX_FRAME_SLOTS_FOR_RAW = 28;
/** Cada nivel de laco multiplica o peso de um uso por esta base (limitado por `MAX_WEIGHT_DEPTH`). */
const LOOP_WEIGHT_BASE = 8;
const MAX_WEIGHT_DEPTH = 3;
const DEFINITION_WEIGHT = 16;

/** `NTSC_F64_RANKED_SLOTS=0` volta ao tudo-ou-nada (`clear()`) quando os locais cru passam do teto de slots. */
export function rankedBudgetEnabled(): boolean {
  return process.env.NTSC_F64_RANKED_SLOTS !== "0";
}

const WRAPPED_INTRINSICS: ReadonlyMap<string, F64WrapperOp> = new Map<string, F64WrapperOp>([
  [NATIVE_TS_NUMBER_INTRINSICS.addNative, "add"],
  [NATIVE_TS_NUMBER_INTRINSICS.subNative, "sub"],
  [NATIVE_TS_NUMBER_INTRINSICS.mulNative, "mul"],
  [NATIVE_TS_NUMBER_INTRINSICS.divNative, "div"],
  [NATIVE_TS_NUMBER_INTRINSICS.normalizeIntNative, "normalize"],
  [NATIVE_TS_NUMBER_INTRINSICS.ltNative, "lt"],
  [NATIVE_TS_NUMBER_INTRINSICS.leNative, "le"],
  [NATIVE_TS_NUMBER_INTRINSICS.gtNative, "gt"],
  [NATIVE_TS_NUMBER_INTRINSICS.geNative, "ge"],
  [NATIVE_TS_NUMBER_INTRINSICS.strictEqNative, "eq"],
  [NATIVE_TS_NUMBER_INTRINSICS.strictNeNative, "ne"],
]);

/** Intrinsecos de `native:number` conhecidos como operacao da lane (comparacoes so com `NTSC_F64_CMP` ligado). */
function wrappedIntrinsic(name: string): F64WrapperOp | undefined {
  const op = WRAPPED_INTRINSICS.get(name);
  return isCompareWrapperOp(op) && !f64CompareEnabled() ? undefined : op;
}

const MATH_UNARY_NAMES: ReadonlySet<string> = new Set(["abs", "sqrt", "floor", "ceil", "trunc", "round"]);
const RUNTIME_MATH_UNARY: ReadonlySet<string> = new Set([
  "__ntsc_math_abs", "__ntsc_math_sqrt", "__ntsc_math_round", "__ntsc_math_trunc",
  "__ntsc_math_abs_f64", "__ntsc_math_sqrt_f64", "__ntsc_math_round_f64", "__ntsc_math_trunc_f64",
]);

type CallNode = Extract<IRNode, { kind: "Call" }>;

/** Como o pai consome um operando: `lane` = operando de uma operacao da lane de double. */
type Role = "lane" | "value" | "stmt";

// ---------------------------------------------------------------------------
// Travessia tipada da IR
// ---------------------------------------------------------------------------

/** Copia rasa de `node` com cada filho substituido por `f(filho)`; devolve o proprio no se nada mudou. */
export function mapNodeChildren(node: IRNode, f: (child: IRNode) => IRNode): IRNode {
  switch (node.kind) {
    case "Literal": case "StringLiteral": case "BooleanLiteral": case "NullLiteral":
    case "UndefinedLiteral": case "NewError": case "Identifier":
      return node;
    case "ObjectLiteral": {
      let changed = false;
      const properties = node.properties.map((p) => {
        const value = f(p.value);
        if (value !== p.value) changed = true;
        return value === p.value ? p : { key: p.key, value };
      });
      return changed ? { ...node, properties } : node;
    }
    case "ArrayLiteral": {
      const elements = node.elements.map(f);
      return elements.some((e, i) => e !== node.elements[i]) ? { ...node, elements } : node;
    }
    case "TemplateLiteral": {
      const expressions = node.expressions.map(f);
      return expressions.some((e, i) => e !== node.expressions[i]) ? { ...node, expressions } : node;
    }
    case "TaggedTemplate": {
      const tag = f(node.tag);
      const expressions = node.expressions.map(f);
      return tag !== node.tag || expressions.some((e, i) => e !== node.expressions[i]) ? { ...node, tag, expressions } : node;
    }
    case "Binary": {
      const left = f(node.left);
      const right = f(node.right);
      return left !== node.left || right !== node.right ? { ...node, left, right } : node;
    }
    case "Unary": {
      const operand = f(node.operand);
      return operand !== node.operand ? { ...node, operand } : node;
    }
    case "Assignment": {
      const target = f(node.target);
      const value = f(node.value);
      if (target === node.target && value === node.value) return node;
      if (target.kind !== "Identifier" && target.kind !== "MemberAccess") return { ...node, value };
      return { ...node, target, value };
    }
    case "PostfixIncDec": case "PrefixIncDec": {
      const target = f(node.target);
      if (target === node.target || (target.kind !== "Identifier" && target.kind !== "MemberAccess")) return node;
      return { ...node, target };
    }
    case "MemberAccess": {
      const object = f(node.object);
      const property = typeof node.property === "string" ? node.property : f(node.property);
      return object !== node.object || property !== node.property ? { ...node, object, property } : node;
    }
    case "LoadField": case "CheckPresence": case "SetPresence": case "ClearPresence": {
      const object = f(node.object);
      return object !== node.object ? { ...node, object } : node;
    }
    case "StoreField": {
      const object = f(node.object);
      const value = f(node.value);
      return object !== node.object || value !== node.value ? { ...node, object, value } : node;
    }
    case "NullishCoalescing": {
      const left = f(node.left);
      const right = f(node.right);
      return left !== node.left || right !== node.right ? { ...node, left, right } : node;
    }
    case "Call": {
      const callee = f(node.callee);
      const args = node.args.map(f);
      const thisArg = node.thisArg === undefined ? undefined : f(node.thisArg);
      const changed = callee !== node.callee || args.some((a, i) => a !== node.args[i]) || thisArg !== node.thisArg;
      if (!changed) return node;
      return thisArg === undefined ? { ...node, callee, args } : { ...node, callee, args, thisArg };
    }
    case "AwaitExpression": {
      const operand = f(node.operand);
      return operand !== node.operand ? { ...node, operand } : node;
    }
    case "Conditional": {
      const condition = f(node.condition);
      const consequent = f(node.consequent);
      const alternate = f(node.alternate);
      return condition !== node.condition || consequent !== node.consequent || alternate !== node.alternate
        ? { ...node, condition, consequent, alternate }
        : node;
    }
    case "Closure": {
      const environment = f(node.environment);
      return environment !== node.environment ? { ...node, environment } : node;
    }
  }
}

/** Copia rasa de `stmt` com as expressoes e as listas filhas transformadas; o proprio `stmt` se nada mudou. */
export function mapStmtChildren(
  stmt: TopLevelStmt,
  fe: (n: IRNode) => IRNode,
  fs: (list: TopLevelStmt[]) => TopLevelStmt[],
): TopLevelStmt {
  switch (stmt.kind) {
    case "expr": {
      const ir = fe(stmt.ir);
      return ir !== stmt.ir ? { ...stmt, ir } : stmt;
    }
    case "decl": {
      const initializer = fe(stmt.initializer);
      return initializer !== stmt.initializer ? { ...stmt, initializer } : stmt;
    }
    case "return": {
      if (stmt.value === undefined) return stmt;
      const value = fe(stmt.value);
      return value !== stmt.value ? { ...stmt, value } : stmt;
    }
    case "throw": {
      const expression = fe(stmt.expression);
      return expression !== stmt.expression ? { ...stmt, expression } : stmt;
    }
    case "if": {
      const condition = fe(stmt.condition);
      const thenBody = fs(stmt.then);
      const elseBody = stmt.else === undefined ? undefined : fs(stmt.else);
      if (condition === stmt.condition && thenBody === stmt.then && elseBody === stmt.else) return stmt;
      return elseBody === undefined ? { ...stmt, condition, then: thenBody } : { ...stmt, condition, then: thenBody, else: elseBody };
    }
    case "for": {
      const init = fs(stmt.init);
      const condition = fe(stmt.condition);
      const update = stmt.update === null ? null : fe(stmt.update);
      const body = fs(stmt.body);
      if (init === stmt.init && condition === stmt.condition && update === stmt.update && body === stmt.body) return stmt;
      return { ...stmt, init, condition, update, body };
    }
    case "forIn": {
      const object = fe(stmt.object);
      const body = fs(stmt.body);
      return object !== stmt.object || body !== stmt.body ? { ...stmt, object, body } : stmt;
    }
    case "forOf": {
      const iterable = fe(stmt.iterable);
      const body = fs(stmt.body);
      return iterable !== stmt.iterable || body !== stmt.body ? { ...stmt, iterable, body } : stmt;
    }
    case "while": case "doWhile": {
      const condition = fe(stmt.condition);
      const body = fs(stmt.body);
      return condition !== stmt.condition || body !== stmt.body ? { ...stmt, condition, body } : stmt;
    }
    case "switch": {
      const discriminant = fe(stmt.discriminant);
      let changed = discriminant !== stmt.discriminant;
      const clauses = stmt.clauses.map((clause) => {
        const body = fs(clause.body);
        if (clause.type === "default") {
          if (body !== clause.body) changed = true;
          return body === clause.body ? clause : { ...clause, body };
        }
        const value = fe(clause.value);
        if (body !== clause.body || value !== clause.value) changed = true;
        return body === clause.body && value === clause.value ? clause : { ...clause, value, body };
      });
      return changed ? { ...stmt, discriminant, clauses } : stmt;
    }
    case "try": {
      const tryBody = fs(stmt.tryBody);
      const catchBody = stmt.catchClause === undefined ? undefined : fs(stmt.catchClause.body);
      const finallyBlock = stmt.finallyBlock === undefined ? undefined : fs(stmt.finallyBlock);
      if (tryBody === stmt.tryBody && catchBody === stmt.catchClause?.body && finallyBlock === stmt.finallyBlock) return stmt;
      const next = { ...stmt, tryBody };
      if (stmt.catchClause !== undefined && catchBody !== undefined) next.catchClause = { ...stmt.catchClause, body: catchBody };
      if (finallyBlock !== undefined) next.finallyBlock = finallyBlock;
      return next;
    }
    case "function": {
      const body = fs(stmt.body);
      return body !== stmt.body ? { ...stmt, body } : stmt;
    }
    default:
      return stmt;
  }
}

function mapList(list: TopLevelStmt[], fs: (stmt: TopLevelStmt) => TopLevelStmt): TopLevelStmt[] {
  const next = list.map(fs);
  return next.some((s, i) => s !== list[i]) ? next : list;
}

// ---------------------------------------------------------------------------
// Varredura reflexiva (referencias, declaracoes): nao precisa conhecer cada no
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface RefFacts {
  /** Chamadas diretas validas por funcao. */
  readonly direct: Map<string, number>;
  /** Funcoes com alguma referencia que nao seja chamada direta valida. */
  readonly bad: Set<string>;
  /** Nomes que alguma declaracao/parametro/variavel de laco reutiliza em qualquer ponto. */
  readonly declared: Set<string>;
}

function collectRefFacts(statements: readonly TopLevelStmt[], decls: ReadonlyMap<string, IRFunctionDeclaration>): RefFacts {
  const facts: RefFacts = { direct: new Map(), bad: new Set(), declared: new Set() };
  const visit = (value: unknown, rawLane: boolean): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item, rawLane);
      return;
    }
    if (!isRecord(value)) return;
    const lane = rawLane || value.rawLane === true;
    const kind = value.kind;
    if (kind === "Identifier" && typeof value.name === "string" && decls.has(value.name)) facts.bad.add(value.name);
    if (kind === "Closure" && typeof value.functionName === "string") facts.bad.add(value.functionName);
    if (kind === "decl" && typeof value.name === "string") facts.declared.add(value.name);
    if ((kind === "forIn" || kind === "forOf") && typeof value.variable === "string") facts.declared.add(value.variable);
    if (kind === "function") {
      if (typeof value.name === "string" && !decls.has(value.name)) facts.declared.add(value.name);
      if (Array.isArray(value.params)) for (const p of value.params) if (typeof p === "string") facts.declared.add(p);
    }
    if (isRecord(value.catchClause) && typeof value.catchClause.variable === "string") facts.declared.add(value.catchClause.variable);
    if (kind === "Call" && isRecord(value.callee) && value.callee.kind === "Identifier" && typeof value.callee.name === "string") {
      const name = value.callee.name;
      const decl = decls.get(name);
      if (decl !== undefined) {
        const args = Array.isArray(value.args) ? value.args : [];
        const shapeOk = value.isNew !== true && value.spreadArgs !== true && value.explicitThis !== true &&
          value.thisArg === undefined && args.length === decl.params.length && !lane;
        if (shapeOk) facts.direct.set(name, (facts.direct.get(name) ?? 0) + 1);
        else facts.bad.add(name);
      }
      for (const [key, child] of Object.entries(value)) if (key !== "callee" && key !== "loc") visit(child, lane);
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      if (key === "loc") continue;
      // O nome de uma declaracao de funcao nao e uma referencia.
      if (kind === "function" && (key === "name" || key === "params")) continue;
      visit(child, lane);
    }
  };
  for (const stmt of statements) visit(stmt, false);
  return facts;
}

function containsKind(statements: readonly TopLevelStmt[], kinds: ReadonlySet<string>): boolean {
  const visit = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(visit);
    if (!isRecord(value)) return false;
    if (typeof value.kind === "string" && kinds.has(value.kind)) return true;
    for (const [key, child] of Object.entries(value)) if (key !== "loc" && visit(child)) return true;
    return false;
  };
  return statements.some(visit);
}

function usesIdentifierNamed(statements: readonly TopLevelStmt[], names: ReadonlySet<string>): boolean {
  const visit = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(visit);
    if (!isRecord(value)) return false;
    if (value.kind === "Identifier" && typeof value.name === "string" && names.has(value.name)) return true;
    for (const [key, child] of Object.entries(value)) if (key !== "loc" && visit(child)) return true;
    return false;
  };
  return statements.some(visit);
}

/** Todo caminho de `stmts` termina em `return` com valor ou `throw` (nunca cai no fim). */
function terminatesWithValue(stmts: readonly TopLevelStmt[]): boolean {
  const last = stmts[stmts.length - 1];
  if (last === undefined) return false;
  if (last.kind === "return") return last.value !== undefined;
  if (last.kind === "throw") return true;
  if (last.kind === "if") return last.else !== undefined && terminatesWithValue(last.then) && terminatesWithValue(last.else);
  return false;
}

/** Os `return` do corpo (em qualquer profundidade, sem entrar em funcoes aninhadas); `value` ausente vira `null`. */
function collectReturns(statements: readonly TopLevelStmt[]): Array<IRNode | null> {
  const out: Array<IRNode | null> = [];
  const visit = (stmt: TopLevelStmt): TopLevelStmt => {
    if (stmt.kind === "return") {
      out.push(stmt.value ?? null);
      return stmt;
    }
    if (stmt.kind === "function") return stmt;
    return mapStmtChildren(stmt, (n) => n, (list) => { for (const s of list) visit(s); return list; });
  };
  for (const stmt of statements) visit(stmt);
  return out;
}

// ---------------------------------------------------------------------------
// Nomes unicos de locais (a analise e por nome; blocos irmaos reusam `const t`)
// ---------------------------------------------------------------------------

const UNIQUE_MARK = "\u0001";

function originalName(name: string): string {
  const at = name.indexOf(UNIQUE_MARK);
  return at < 0 ? name : name.slice(0, at);
}

/** Copia do corpo em que cada `decl` ganha um nome unico e cada leitura/escrita resolvida a ela o acompanha. */
function uniquifyLocals(params: readonly string[], body: readonly TopLevelStmt[]): TopLevelStmt[] {
  let counter = 0;
  type Scope = Map<string, string>;
  const lookup = (chain: readonly Scope[], name: string): string => {
    for (let i = chain.length - 1; i >= 0; i--) {
      const hit = chain[i]?.get(name);
      if (hit !== undefined) return hit;
    }
    return name;
  };
  const expr = (node: IRNode, chain: readonly Scope[]): IRNode => {
    if (node.kind === "Identifier") {
      const next = lookup(chain, node.name);
      return next === node.name ? node : { ...node, name: next };
    }
    return mapNodeChildren(node, (child) => expr(child, chain));
  };
  const list = (stmts: readonly TopLevelStmt[], chain: readonly Scope[], own: Scope | null): TopLevelStmt[] => {
    const scope: Scope = own ?? new Map<string, string>();
    const inner = own === null ? [...chain, scope] : chain;
    return stmts.map((stmt) => statement(stmt, inner, scope));
  };
  const statement = (stmt: TopLevelStmt, chain: readonly Scope[], scope: Scope): TopLevelStmt => {
    switch (stmt.kind) {
      case "decl": {
        const initializer = expr(stmt.initializer, chain);
        const unique = `${stmt.name}${UNIQUE_MARK}${counter++}`;
        scope.set(stmt.name, unique);
        return { ...stmt, name: unique, initializer };
      }
      case "for": {
        const forScope: Scope = new Map<string, string>();
        const forChain = [...chain, forScope];
        const init = list(stmt.init, forChain, forScope);
        return {
          ...stmt,
          init,
          condition: expr(stmt.condition, forChain),
          update: stmt.update === null ? null : expr(stmt.update, forChain),
          body: list(stmt.body, forChain, null),
        };
      }
      case "forIn": case "forOf": {
        const loopScope: Scope = new Map<string, string>([[stmt.variable, stmt.variable]]);
        const loopChain = [...chain, loopScope];
        return stmt.kind === "forIn"
          ? { ...stmt, object: expr(stmt.object, chain), body: list(stmt.body, loopChain, null) }
          : { ...stmt, iterable: expr(stmt.iterable, chain), body: list(stmt.body, loopChain, null) };
      }
      case "switch": {
        const switchScope: Scope = new Map<string, string>();
        const switchChain = [...chain, switchScope];
        return {
          ...stmt,
          discriminant: expr(stmt.discriminant, chain),
          clauses: stmt.clauses.map((clause) => clause.type === "default"
            ? { ...clause, body: list(clause.body, switchChain, switchScope) }
            : { ...clause, value: expr(clause.value, switchChain), body: list(clause.body, switchChain, switchScope) }),
        };
      }
      default:
        return mapStmtChildren(stmt, (n) => expr(n, chain), (inner) => list(inner, chain, null));
    }
  };
  const root: Scope = new Map<string, string>(params.map((p) => [p, p]));
  return list(body, [root], null);
}

/** Desfaz `uniquifyLocals` nos nomes que continuam Value. */
function restoreNames(body: readonly TopLevelStmt[]): TopLevelStmt[] {
  const expr = (node: IRNode): IRNode => {
    if (node.kind === "Identifier") return node.name.includes(UNIQUE_MARK) ? { ...node, name: originalName(node.name) } : node;
    return mapNodeChildren(node, expr);
  };
  const stmt = (s: TopLevelStmt): TopLevelStmt => {
    const mapped = mapStmtChildren(s, expr, (l) => mapList(l, stmt));
    return mapped.kind === "decl" && mapped.name.includes(UNIQUE_MARK) ? { ...mapped, name: originalName(mapped.name) } : mapped;
  };
  return body.map(stmt);
}

// ---------------------------------------------------------------------------
// Plano
// ---------------------------------------------------------------------------

interface Candidate {
  /** Com locais habilitados, a declaracao de trabalho (corpo com nomes unicos); senao a original. */
  readonly decl: IRFunctionDeclaration;
  fp: boolean[];
  returnsFp: boolean;
  /** A funcao usa a convencao FP (parametro ou retorno); falso = so candidata a locais crus. */
  convention: boolean;
  /** Locais (nomes unicos) que ficam em slot cru. */
  locals: Set<string>;
}

function noteDeclaredNames(body: readonly TopLevelStmt[], into: Set<string>): void {
  const visit = (stmt: TopLevelStmt): TopLevelStmt => {
    if (stmt.kind === "decl") into.add(stmt.name);
    return mapStmtChildren(stmt, (n) => n, (list) => { for (const s of list) visit(s); return list; });
  };
  for (const stmt of body) visit(stmt);
}

/**
 * Peso de cada local de `names` no corpo: a caixa que um local cru evita nasce em cada DEFINICAO (declaracao ou atribuicao,
 * simples ou composta), nao nas leituras (ler um local Value nao aloca); por isso cada definicao pesa `DEFINITION_WEIGHT`
 * vezes mais que uma leitura, e ambos sobem `LOOP_WEIGHT_BASE` vezes por laco que os envolve.
 */
/** Uma definicao cujo valor ja existe (literal, copia de outro local) nao cria caixa; as demais (aritmetica, chamada) criam. */
function definitionWeight(value: IRNode): number {
  return value.kind === "Literal" || value.kind === "Identifier" ? 1 : DEFINITION_WEIGHT;
}

function localUseWeights(body: readonly TopLevelStmt[], names: ReadonlySet<string>): Map<string, number> {
  const weights = new Map<string, number>();
  const add = (name: string, depth: number, weight: number): void => {
    if (names.has(name)) weights.set(name, (weights.get(name) ?? 0) + weight * LOOP_WEIGHT_BASE ** Math.min(depth, MAX_WEIGHT_DEPTH));
  };
  const expr = (node: IRNode, depth: number): IRNode => {
    if (node.kind === "Identifier") add(node.name, depth, 1);
    else if (node.kind === "Assignment" && node.target.kind === "Identifier") {
      add(node.target.name, depth, node.op === "assign" ? definitionWeight(node.value) : DEFINITION_WEIGHT);
      expr(node.value, depth);
    } else mapNodeChildren(node, (child) => expr(child, depth));
    return node;
  };
  const stmt = (s: TopLevelStmt, depth: number): TopLevelStmt => {
    if (s.kind === "decl") add(s.name, depth, definitionWeight(s.initializer));
    const inner = s.kind === "for" || s.kind === "while" || s.kind === "doWhile" || s.kind === "forOf" || s.kind === "forIn" ? depth + 1 : depth;
    return mapStmtChildren(s, (n) => expr(n, inner), (list) => { for (const child of list) stmt(child, inner); return list; });
  };
  for (const s of body) stmt(s, 0);
  return weights;
}

/** Nomes das declaracoes locais que o checker provou `number` (`decl.numberTyped`): operandos numericos mesmo fora do slot cru. */
function numberTypedLocalNames(body: readonly TopLevelStmt[], wordSize: number): Set<string> {
  const out = new Set<string>();
  if (!numberProofEnabled(wordSize)) return out;
  const visit = (stmt: TopLevelStmt): TopLevelStmt => {
    if (stmt.kind === "decl" && stmt.numberTyped === true) out.add(stmt.name);
    return mapStmtChildren(stmt, (n) => n, (list) => { for (const s of list) visit(s); return list; });
  };
  for (const stmt of body) visit(stmt);
  return out;
}

function wrapperOp(decl: IRFunctionDeclaration): F64WrapperOp | null {
  if (decl.body.length !== 1) return null;
  const only = decl.body[0];
  if (only === undefined || only.kind !== "return" || only.value === undefined || only.value.kind !== "Call") return null;
  const call = only.value;
  if (call.callee.kind !== "Identifier") return null;
  const op = wrappedIntrinsic(call.callee.name);
  if (op === undefined) return null;
  const needed = op === "normalize" ? 1 : 2;
  if (decl.params.length < needed || call.args.length < needed || call.args.length > decl.params.length) return null;
  for (let i = 0; i < call.args.length; i++) {
    const arg = call.args[i];
    if (arg === undefined || arg.kind !== "Identifier" || arg.name !== decl.params[i]) return null;
  }
  return op;
}

function mathLaneArgs(node: CallNode): readonly IRNode[] | null {
  const callee = node.callee;
  if (node.explicitThis === true || node.spreadArgs === true || node.isNew === true) return null;
  if (callee.kind === "Identifier") return RUNTIME_MATH_UNARY.has(callee.name) && node.args.length === 1 ? node.args : null;
  if (callee.kind !== "MemberAccess" || typeof callee.property !== "string") return null;
  if (callee.object.kind !== "Identifier" || callee.object.name !== "Math") return null;
  if (MATH_UNARY_NAMES.has(callee.property) && node.args.length === 1) return node.args;
  if ((callee.property === "min" || callee.property === "max") && node.args.length === 2) return node.args;
  return null;
}

type AssignOpKind = "add" | "sub" | "mul" | "div";

/** `=` (null) e `+= -= *= /=` (a operacao); qualquer outro operador de atribuicao e `undefined`. */
function compoundKind(op: string): AssignOpKind | null | undefined {
  switch (op) {
    case "assign": return null;
    case "addAssign": return "add";
    case "subAssign": return "sub";
    case "mulAssign": return "mul";
    case "divAssign": return "div";
    default: return undefined;
  }
}

class Planner {
  private readonly candidates = new Map<string, Candidate>();
  private readonly decls = new Map<string, IRFunctionDeclaration>();
  readonly wrappers = new Map<string, F64WrapperOp>();

  constructor(
    private readonly statements: readonly TopLevelStmt[],
    private readonly options: F64AbiOptions,
  ) {}

  run(): F64AbiPlan {
    const functions: IRFunctionDeclaration[] = [];
    for (const stmt of this.statements) if (stmt.kind === "function") functions.push(stmt);
    if (!this.options.enabled) return EMPTY_F64_ABI_PLAN;
    for (const fn of functions) this.decls.set(fn.name, fn);
    for (const name of WRAPPED_INTRINSICS.keys()) {
      const op = wrappedIntrinsic(name);
      if (op !== undefined) this.wrappers.set(name, op);
    }
    for (const fn of functions) {
      const op = wrapperOp(fn);
      if (op !== null) this.wrappers.set(fn.name, op);
    }

    const facts = collectRefFacts(this.statements, this.decls);
    for (const fn of functions) {
      if (this.options.locals && this.localsEligible(fn)) {
        const work: IRFunctionDeclaration = { ...fn, body: uniquifyLocals(fn.params, fn.body) };
        const locals = new Set<string>();
        noteDeclaredNames(work.body, locals);
        this.candidates.set(fn.name, { decl: work, fp: fn.params.map(() => false), returnsFp: false, convention: false, locals });
      }
      if (!this.structurallyEligible(fn, facts)) continue;
      const regLimit = this.options.argRegCount - 1;
      const fp = fn.params.map((_, i) => i < regLimit && fn.paramTypes?.[i] === "number");
      let seen = 0;
      for (let i = 0; i < fp.length; i++) {
        if (!fp[i]) continue;
        seen++;
        if (seen > MAX_FP_PARAMS) fp[i] = false;
      }
      if (fn.params.length + 2 > MAX_FRAME_SLOTS_FOR_RAW) continue;
      const hasTry = containsKind(fn.body, new Set(["try"]));
      const returnsFp = fn.returnType === "number" && fn.returnTypeSource === "checker" && !hasTry &&
        terminatesWithValue(fn.body) && collectReturns(fn.body).every((value) => value !== null);
      const existing = this.candidates.get(fn.name);
      const locals = existing?.locals ?? new Set<string>();
      this.candidates.set(fn.name, { decl: existing?.decl ?? fn, fp, returnsFp, convention: true, locals });
    }

    // Ponto fixo decrescente: cada decisao so piora quando uma dependencia piora.
    for (let round = 0; round < 64; round++) {
      let changed = false;
      for (const cand of this.candidates.values()) {
        if (this.refine(cand)) changed = true;
      }
      if (!changed) break;
    }

    const abis = new Map<string, F64FunctionAbi>();
    const bodies = new Map<string, TopLevelStmt[]>();
    for (const cand of this.candidates.values()) {
      const fpParams: number[] = [];
      cand.fp.forEach((isFp, i) => { if (isFp) fpParams.push(i); });
      const convention = cand.convention && (fpParams.length > 0 || cand.returnsFp);
      if (!convention && cand.locals.size === 0) continue;
      abis.set(cand.decl.name, { fpParams: convention ? fpParams : [], returnsFp: convention && cand.returnsFp, localSlots: cand.locals.size });
      bodies.set(cand.decl.name, this.rewriteBody(cand));
    }
    return { functions: abis, bodies, wrappers: this.wrappers };
  }

  private structurallyEligible(fn: IRFunctionDeclaration, facts: RefFacts): boolean {
    if (!this.options.isPrivate(fn.name)) return false;
    if (fn.ffi !== undefined || fn.rawAbi !== undefined || fn.rawLane === true || fn.isAsync === true) return false;
    if (fn.bindsThis === true || fn.restIndex !== undefined) return false;
    if (fn.rawJniParamAbiKinds !== undefined || fn.rawJniReturnAbiKind !== undefined || fn.rawJniReturnKind !== undefined) return false;
    if (fn.name.startsWith("__ntsc_") || fn.name.startsWith("ntsc_")) return false;
    if (facts.bad.has(fn.name) || facts.declared.has(fn.name)) return false;
    if ((facts.direct.get(fn.name) ?? 0) === 0) return false;
    if (new Set(fn.params).size !== fn.params.length) return false;
    if (usesIdentifierNamed(fn.body, new Set(["arguments"]))) return false;
    return true;
  }

  /** Reavalia uma funcao; devolve se alguma decisao piorou. */
  private refine(cand: Candidate): boolean {
    let changed = false;
    const fn = cand.decl;
    const tracked = new Set<string>();
    fn.params.forEach((p, i) => { if (cand.fp[i]) tracked.add(p); });
    if (cand.locals.size > 0) {
      for (let inner = 0; inner < 32 && cand.locals.size > 0; inner++) {
        const all = new Set<string>([...tracked, ...cand.locals]);
        const { bad, trees } = this.analyze(fn, all, cand.locals, cand.returnsFp);
        let dropped = false;
        for (const name of [...cand.locals]) {
          if (!bad.has(name) && process.env.NTSC_F64_ABI_DEBUG !== undefined && process.env.NTSC_F64_LOCAL_EVIDENCE === "1" && !this.hasFractionEvidence(name, trees, cand.locals, tracked)) {
            process.stderr.write(`F64WHY ${fn.name} ${originalName(name)} no-fraction-evidence\n`);
          }
          if (bad.has(name) || (process.env.NTSC_F64_LOCAL_EVIDENCE === "1" && !this.hasFractionEvidence(name, trees, cand.locals, tracked))) {
            cand.locals.delete(name);
            dropped = true;
            changed = true;
          }
        }
        // O corte espera a analise convergir: derrubar primeiro os `bad` evita gastar o orcamento com quem sairia de qualquer jeito.
        if (fn.params.length + 2 + cand.locals.size > MAX_FRAME_SLOTS_FOR_RAW && (!dropped || !rankedBudgetEnabled())) {
          if (rankedBudgetEnabled()) {
            // Orcamento ordenado: fica com os locais de maior peso (usos, mais pesados em laco) ate o teto, em vez de
            // perder todos (o precipicio fazia a funcao inteira voltar a boxar os locais que ja funcionavam).
            const keep = Math.max(0, MAX_FRAME_SLOTS_FOR_RAW - fn.params.length - 2);
            const weights = localUseWeights(fn.body, cand.locals);
            const ranked = [...cand.locals].sort((a, b) => (weights.get(b) ?? 0) - (weights.get(a) ?? 0) || (a < b ? -1 : a > b ? 1 : 0));
            if (process.env.NTSC_F64_ABI_DEBUG !== undefined) process.stderr.write(`F64BUDGET ${fn.name} keep=${keep} candidates=${ranked.length} dropped=${ranked.slice(keep).map(originalName).join(",")}\n`);
            for (const name of ranked.slice(keep)) cand.locals.delete(name);
            dropped = true;
          } else {
            cand.locals.clear();
          }
          changed = true;
        }
        if (!dropped) break;
      }
    }
    if (tracked.size > 0) {
      const bad = this.analyze(fn, new Set<string>([...tracked, ...cand.locals]), cand.locals, cand.returnsFp).bad;
      fn.params.forEach((p, i) => {
        if (cand.fp[i] && bad.has(p)) { cand.fp[i] = false; changed = true; }
      });
    }
    if (cand.returnsFp) {
      const stillTracked = new Set<string>();
      fn.params.forEach((p, i) => { if (cand.fp[i]) stillTracked.add(p); });
      const numeric = new Set<string>([...this.numericParams(fn), ...cand.locals, ...this.typedLocals(fn)]);
      const fresh = collectReturns(fn.body).every((value) => value !== null && this.isFreshNumber(value, new Set<string>([...stillTracked, ...cand.locals]), numeric));
      if (!fresh) { cand.returnsFp = false; changed = true; }
    }
    return changed;
  }

  private typedLocals(fn: IRFunctionDeclaration): Set<string> {
    // O plano so existe com a lane de double (alvo de 64 bits): as provas do checker valem.
    return numberTypedLocalNames(fn.body, 8);
  }

  private numericParams(fn: IRFunctionDeclaration): Set<string> {
    const out = new Set<string>();
    fn.params.forEach((p, i) => { if (fn.paramTypes?.[i] === "number") out.add(p); });
    return out;
  }

  private callAbi(name: string): Candidate | undefined {
    const cand = this.candidates.get(name);
    return cand !== undefined && cand.convention ? cand : undefined;
  }

  /** A funcao pode ter locais em slot cru: corpo simples (sem closure, `try`, `this`, rest, async) e quadro pequeno. */
  private localsEligible(fn: IRFunctionDeclaration): boolean {
    if (fn.ffi !== undefined || fn.rawAbi !== undefined || fn.rawLane === true || fn.isAsync === true) return false;
    if (fn.bindsThis === true || fn.restIndex !== undefined) return false;
    if (fn.rawJniParamAbiKinds !== undefined || fn.rawJniReturnAbiKind !== undefined || fn.rawJniReturnKind !== undefined) return false;
    if (fn.name.startsWith("__ntsc_") || fn.name.startsWith("ntsc_")) return false;
    if (fn.params.length > this.options.argRegCount - 1) return false;
    if (containsKind(fn.body, new Set(["try", "Closure", "AwaitExpression", "function"]))) return false;
    if (usesIdentifierNamed(fn.body, new Set(["arguments"]))) return false;
    return true;
  }

  /** O no e, sintaticamente, um `number` (a lane aceita `+` e comparacao so assim). */
  private isNumeric(node: IRNode, numeric: ReadonlySet<string>): boolean {
    switch (node.kind) {
      case "Literal": return true;
      case "Identifier": return numeric.has(node.name);
      case "Unary": return node.op === "neg";
      case "Binary": {
        if (node.op === "sub" || node.op === "mul" || node.op === "div") return true;
        if (node.op === "add") return this.isNumeric(node.left, numeric) && this.isNumeric(node.right, numeric);
        return this.isInt32Sink(node, numeric);
      }
      case "Conditional": return this.isNumeric(node.consequent, numeric) && this.isNumeric(node.alternate, numeric);
      case "Call": {
        if (mathLaneArgs(node) !== null) return true;
        if (node.callee.kind !== "Identifier") return this.options.isNumberTyped(node);
        const op = this.wrappers.get(node.callee.name);
        if (isCompareWrapperOp(op)) return false;
        if (op !== undefined && op !== "normalize" && node.args.length === 2) {
          return op !== "add" || (this.isNumeric(node.args[0] ?? node, numeric) && this.isNumeric(node.args[1] ?? node, numeric));
        }
        const decl = this.decls.get(node.callee.name);
        if (decl !== undefined) return decl.returnType === "number" && decl.returnTypeSource === "checker";
        return this.options.isNumberTyped(node);
      }
      case "LoadField": case "MemberAccess": return this.options.isNumberTyped(node);
      default: return false;
    }
  }

  /** `x | 0` (e afins) cujo operando e uma operacao da lane: a lane o avalia como um no `toInt` (sem box). */
  private isInt32Sink(node: Extract<IRNode, { kind: "Binary" }>, numeric: ReadonlySet<string>): boolean {
    if (!f64Int32Enabled()) return false;
    const sink = int32SinkOf(node);
    if (sink === null) return false;
    return this.isLaneOperation(sink.operand, numeric);
  }

  /** O no e uma operacao da lane (aritmetica, `Math.*`, negacao, ou um `x | 0` aninhado) e nao uma folha. */
  private isLaneOperation(node: IRNode, numeric: ReadonlySet<string>): boolean {
    switch (node.kind) {
      case "Unary": return node.op === "neg";
      case "Binary":
        if (node.op === "sub" || node.op === "mul" || node.op === "div") return true;
        if (node.op === "add") return this.isNumeric(node.left, numeric) && this.isNumeric(node.right, numeric);
        return this.isInt32Sink(node, numeric);
      case "Call": return mathLaneArgs(node) !== null;
      default: return false;
    }
  }

  /** `return` de um valor produzido na hora (aritmetica da lane): reboxar um Value ja existente custaria uma caixa a mais. */
  private isFreshNumber(node: IRNode, tracked: ReadonlySet<string>, numeric: ReadonlySet<string>): boolean {
    switch (node.kind) {
      case "Literal": return true;
      case "Identifier": return tracked.has(node.name);
      case "Unary": return node.op === "neg";
      case "Binary":
        if (node.op === "sub" || node.op === "mul" || node.op === "div") return true;
        if (node.op === "add") return this.isNumeric(node.left, numeric) && this.isNumeric(node.right, numeric);
        return this.isInt32Sink(node, numeric);
      case "Conditional":
        return this.options.select && this.isFreshNumber(node.consequent, tracked, numeric) && this.isFreshNumber(node.alternate, tracked, numeric);
      case "Call": {
        if (mathLaneArgs(node) !== null) return true;
        if (node.callee.kind !== "Identifier") return false;
        const op = this.wrappers.get(node.callee.name);
        if (op === "normalize") return node.args.length >= 1 && this.isFreshNumber(node.args[0] ?? node, tracked, numeric);
        if (isCompareWrapperOp(op)) return false;
        if (op !== undefined) return node.args.length === 2;
        return this.callAbi(node.callee.name)?.returnsFp === true;
      }
      default: return false;
    }
  }

  /** Parametros de `tracked` com algum uso que obrigaria uma leitura Value (ou uma escrita). */
  private analyze(
    fn: IRFunctionDeclaration,
    tracked: ReadonlySet<string>,
    locals: ReadonlySet<string>,
    returnsFp: boolean,
  ): { readonly bad: Set<string>; readonly trees: Map<string, IRNode[]> } {
    const bad = new Set<string>();
    const trees = new Map<string, IRNode[]>();
    let parentKind = "";
    const mark = (name: string, reason: string): void => {
      if (process.env.NTSC_F64_ABI_DEBUG !== undefined && !bad.has(name)) process.stderr.write(`F64WHY ${fn.name} ${originalName(name)} ${reason}\n`);
      bad.add(name);
    };
    const numeric = new Set<string>([...this.numericParams(fn), ...locals, ...this.typedLocals(fn)]);
    const declaredInside = new Set<string>();
    const noteDeclared = (value: unknown): void => {
      if (Array.isArray(value)) { for (const item of value) noteDeclared(item); return; }
      if (!isRecord(value)) return;
      if (value.kind === "decl" && typeof value.name === "string") declaredInside.add(value.name);
      if ((value.kind === "forIn" || value.kind === "forOf") && typeof value.variable === "string") declaredInside.add(value.variable);
      if (value.kind === "function" && Array.isArray(value.params)) for (const p of value.params) if (typeof p === "string") declaredInside.add(p);
      if (isRecord(value.catchClause) && typeof value.catchClause.variable === "string") declaredInside.add(value.catchClause.variable);
      for (const [key, child] of Object.entries(value)) if (key !== "loc") noteDeclared(child);
    };
    noteDeclared(fn.body);
    for (const name of tracked) if (!locals.has(name) && declaredInside.has(name)) mark(name, "redeclared");

    /** Todo valor atribuido a um local tem de nascer na hora (aritmetica da lane); e a arvore guarda a evidencia de fracao. */
    const noteLocalValue = (name: string, value: IRNode, compound: AssignOpKind | null): void => {
      const list = trees.get(name) ?? [];
      list.push(value);
      trees.set(name, list);
      const ok = compound === null || compound === "add" ? this.isNumeric(value, numeric) : true;
      if (!ok) mark(name, `not-fresh:${value.kind}${value.kind === "Call" && value.callee.kind === "Identifier" ? ":" + value.callee.name : ""}`);
    };

    const scan = (node: IRNode, roleIn: Role): void => {
      const role: Role = roleIn === "stmt" && node.kind !== "Assignment" ? "value" : roleIn;
      const savedParent = parentKind;
      parentKind = node.kind === "Call" && node.callee.kind === "Identifier" ? `Call:${node.callee.name}` : node.kind;
      try {
      switch (node.kind) {
        case "Identifier":
          if (tracked.has(node.name) && role !== "lane") mark(node.name, `value-read:${savedParent}`);
          return;
        case "Binary": {
          if (node.op === "sub" || node.op === "mul" || node.op === "div") {
            scan(node.left, "lane");
            scan(node.right, "lane");
            return;
          }
          if (f64Int32Enabled()) {
            const sink = int32SinkOf(node);
            if (sink !== null) {
              // O operando de `x | 0` e lido pela lane se for uma operacao dela; senao (folha) e leitura Value.
              const laneOperand = this.isLaneOperation(sink.operand, numeric);
              scan(sink.operand, laneOperand ? "lane" : "value");
              scan(sink.operand === node.left ? node.right : node.left, "value");
              return;
            }
          }
          const bothNumeric = this.isNumeric(node.left, numeric) && this.isNumeric(node.right, numeric);
          const laneOp = node.op === "add" || node.op === "lt" || node.op === "le" || node.op === "gt" || node.op === "ge" ||
            node.op === "eq" || node.op === "strictEq" || node.op === "ne" || node.op === "strictNe";
          const childRole: Role = laneOp && bothNumeric ? "lane" : "value";
          scan(node.left, childRole);
          scan(node.right, childRole);
          return;
        }
        case "Unary":
          scan(node.operand, node.op === "neg" ? "lane" : "value");
          return;
        case "Conditional":
          scan(node.condition, "value");
          scan(node.consequent, this.options.select ? role : "value");
          scan(node.alternate, this.options.select ? role : "value");
          return;
        case "Assignment": case "PostfixIncDec": case "PrefixIncDec": {
          if (node.kind === "Assignment" && node.target.kind === "Identifier" && locals.has(node.target.name)) {
            const name = node.target.name;
            const compound = compoundKind(node.op);
            if (role !== "stmt" || compound === undefined) mark(name, "assign-form");
            else noteLocalValue(name, node.value, compound);
            scan(node.value, "lane");
            return;
          }
          if (node.target.kind === "Identifier" && tracked.has(node.target.name)) mark(node.target.name, "param-assign");
          if (node.kind === "Assignment") scan(node.value, "value");
          if (node.target.kind !== "Identifier") scan(node.target, "value");
          return;
        }
        case "Call": {
          const math = mathLaneArgs(node);
          if (math !== null) { for (const arg of math) scan(arg, "lane"); return; }
          if (node.callee.kind === "Identifier") {
            const name = node.callee.name;
            // emitMemIntrinsic keeps the address in a frame slot while the
            // third operand is evaluated in f64. Only the final F32 store
            // narrows it. The pointer and byte offset remain ordinary values.
            if ((name === NATIVE_TS_MEM_INTRINSICS.writeF32Native ||
                 name === NATIVE_TS_MEM_INTRINSICS.writeF64Native) &&
                node.args.length === 3 && !node.spreadArgs && !node.explicitThis && !node.isNew) {
              const offset = node.args[1];
              const direct = offset?.kind !== "Literal" || (offset.value >= -256 && offset.value <= 255);
              node.args.forEach((arg, i) => scan(arg, direct && i === 2 ? "lane" : "value"));
              return;
            }
            const op = this.wrappers.get(name);
            if (op !== undefined) {
              if (op === "normalize") {
                node.args.forEach((arg, i) => scan(arg, i === 0 ? role : "value"));
                return;
              }
              const first = node.args[0];
              const second = node.args[1];
              const pair = first !== undefined && second !== undefined && node.args.length === 2;
              const both = pair && ((op !== "add" && !isCompareWrapperOp(op)) || (this.isNumeric(first, numeric) && this.isNumeric(second, numeric)));
              node.args.forEach((arg) => scan(arg, both ? "lane" : "value"));
              return;
            }
            const cand = this.callAbi(name);
            if (cand !== undefined) {
              node.args.forEach((arg, i) => scan(arg, cand.fp[i] === true ? "lane" : "value"));
              return;
            }
          }
          scan(node.callee, "value");
          if (node.thisArg !== undefined) scan(node.thisArg, "value");
          for (const arg of node.args) scan(arg, "value");
          return;
        }
        default:
          mapNodeChildren(node, (child) => { scan(child, "value"); return child; });
      }
      } finally { parentKind = savedParent; }
    };
    const scanStmt = (stmt: TopLevelStmt): TopLevelStmt => {
      if (stmt.kind === "return" && stmt.value !== undefined) {
        scan(stmt.value, returnsFp ? "lane" : "value");
        return stmt;
      }
      if (stmt.kind === "decl" && locals.has(stmt.name)) {
        noteLocalValue(stmt.name, stmt.initializer, null);
        scan(stmt.initializer, "lane");
        return stmt;
      }
      if (stmt.kind === "expr") {
        scan(stmt.ir, "stmt");
        return stmt;
      }
      if (stmt.kind === "for") {
        for (const s of stmt.init) scanStmt(s);
        scan(stmt.condition, "value");
        if (stmt.update !== null) scan(stmt.update, "stmt");
        for (const s of stmt.body) scanStmt(s);
        return stmt;
      }
      mapStmtChildren(stmt, (n) => { scan(n, "value"); return n; }, (list) => { for (const s of list) scanStmt(s); return list; });
      return stmt;
    };
    for (const stmt of fn.body) scanStmt(stmt);
    return { bad, trees };
  }

  /** O local tem algum valor atribuido com fracao evidente (literal fracionario, divisao, sqrt, retorno FP, parametro/local FP). */
  private hasFractionEvidence(
    name: string,
    trees: ReadonlyMap<string, readonly IRNode[]>,
    locals: ReadonlySet<string>,
    tracked: ReadonlySet<string>,
  ): boolean {
    const seen = new Set<string>();
    const visitName = (local: string): boolean => {
      if (seen.has(local)) return false;
      seen.add(local);
      return (trees.get(local) ?? []).some(visitNode);
    };
    const visitNode = (node: IRNode): boolean => {
      if (node.kind === "Literal") return !Number.isInteger(node.value);
      if (node.kind === "Identifier") return tracked.has(node.name) ? !locals.has(node.name) : locals.has(node.name) && visitName(node.name);
      if (node.kind === "Binary" && node.op === "div") return true;
      if (node.kind === "Call" && node.callee.kind === "Identifier") {
        const op = this.wrappers.get(node.callee.name);
        if (op === "div") return true;
        if (this.callAbi(node.callee.name)?.returnsFp === true) return true;
        if (node.callee.name.includes("sqrt")) return true;
      }
      if (node.kind === "Call" && node.callee.kind === "MemberAccess" && node.callee.property === "sqrt") return true;
      let found = false;
      mapNodeChildren(node, (child) => { if (!found && visitNode(child)) found = true; return child; });
      return found;
    };
    return visitName(name);
  }

  /** Corpo com as leituras dos parametros/locais FP trocadas pela leitura do slot cru (e as escritas dos locais, pela gravacao). */
  private rewriteBody(cand: Candidate): TopLevelStmt[] {
    const ids = new Map<string, number>();
    let next = 0;
    cand.decl.params.forEach((p, i) => { if (cand.fp[i]) ids.set(p, next++); });
    for (const name of cand.locals) ids.set(name, next++);
    const intrinsic = (name: string, args: IRNode[], loc: IRNode["loc"]): IRNode => {
      const call: IRNode = { kind: "Call", callee: { kind: "Identifier", name }, args };
      return loc === undefined ? call : { ...call, loc };
    };
    const readSlot = (id: number, loc: IRNode["loc"]): IRNode => intrinsic(F64_SLOT_INTRINSIC, [{ kind: "Literal", value: id }], loc);
    const setSlot = (id: number, value: IRNode, loc: IRNode["loc"]): IRNode =>
      intrinsic(F64_SET_INTRINSIC, [{ kind: "Literal", value: id }, value], loc);
    const rewriteExpr = (node: IRNode): IRNode => {
      if (node.kind === "Identifier") {
        const id = ids.get(node.name);
        return id === undefined ? node : readSlot(id, node.loc);
      }
      if (node.kind === "Assignment" && node.target.kind === "Identifier" && cand.locals.has(node.target.name)) {
        const id = ids.get(node.target.name);
        const compound = compoundKind(node.op);
        if (id === undefined || compound === undefined) return node;
        const value = rewriteExpr(node.value);
        const stored: IRNode = compound === null
          ? value
          : { kind: "Binary", op: compound, left: readSlot(id, node.loc), right: value };
        return setSlot(id, stored, node.loc);
      }
      return mapNodeChildren(node, rewriteExpr);
    };
    const rewriteStmt = (stmt: TopLevelStmt): TopLevelStmt => {
      if (stmt.kind === "decl" && cand.locals.has(stmt.name)) {
        const id = ids.get(stmt.name);
        if (id !== undefined) return { kind: "expr", ir: setSlot(id, rewriteExpr(stmt.initializer), stmt.initializer.loc) };
      }
      return mapStmtChildren(stmt, rewriteExpr, (list) => mapList(list, rewriteStmt));
    };
    const rewritten = cand.decl.body.map(rewriteStmt);
    return restoreNames(rewritten);
  }
}

/** Decide quais funcoes usam a convencao FP e devolve o corpo reescrito delas. */
export function planF64Abi(statements: readonly TopLevelStmt[], options: F64AbiOptions): F64AbiPlan {
  return new Planner(statements, options).run();
}
