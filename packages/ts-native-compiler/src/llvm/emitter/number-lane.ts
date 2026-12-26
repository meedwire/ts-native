/**
 * Lane de double em registrador FP para expressoes `number` compostas.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 * Nao deve conhecer statements, closures nem o layout de objeto: so avalia uma arvore
 * de operacoes numericas ja decidida por `planNumberLane`.
 *
 * Problema: `(i * 0.5) * 2` boxava o `0.5 * i` do meio (40 B no heap) mesmo com o
 * resultado integral, porque cada operacao era uma chamada `ntsc_number_*_runtime` que
 * devolve um Value. Aqui a arvore inteira e avaliada em d0/d1 (xmm0/xmm1) e so o
 * resultado FINAL vira Value, por `ntsc_number_from_f64` (que normaliza integral para
 * inteiro taggeado, e NaN/+-Infinity para imediato — a mesma saida dos helpers de hoje).
 *
 * Contrato de registradores: d0/d1 nunca ficam vivos atraves de uma chamada. O operando
 * esquerdo espera na PILHA (`f64Push`, 16 bytes) enquanto o direito e avaliado; uma
 * folha (qualquer sub-expressao que nao e operacao da lane) e avaliada pelo `emitExpr`
 * normal e convertida (`ntsc_value_to_double`, com atalho inline para inteiro taggeado e
 * para numero boxeado). Nao ha pool FP nem spill: a pilha de maquina e o spill.
 * O GC varre a pilha de forma conservadora e valida por lookup, entao os bits de um
 * double ali sao inofensivos.
 *
 * Quando entra: a raiz e operacao da lane (aritmetica, comparacao, `Math.*`), a arvore tem
 * pelo menos DUAS operacoes (uma so fica byte-identica ao caminho de Value) e ha evidencia
 * de fracao (literal nao inteiro, divisao, `sqrt`, operando tipado `fractional-number`):
 * aritmetica so inteira continua na lane inteira inline, que e mais barata que
 * double + from_f64. Fora do alvo de 64 bits (armv7, softfp) a lane nao existe.
 *
 * Paridade com os helpers: `+` e comparacoes so entram com os DOIS lados de tipo
 * estatico numerico (um lado `unknown` pode ser string); `- * /` e unario aceitam folha
 * `unknown`, pois o helper de hoje tambem a converte por `ntsc_value_to_double`. `%`
 * fica como folha pelo helper atual. `Math.*` so entra com argumento de tipo numerico
 * (o TS do runtime aplica ToNumber de verdade: `Math.sqrt("4")`).
 */
import type { IRNode } from "../../ir/nodes.ts";
import { HeapKind } from "../../runtime/core-types.ts";
import { NATIVE_TS_MEM_INTRINSICS } from "../../features/ts/catalog.ts";
import type { EmitterContext, Symtab, VarType } from "./context.ts";
import { allocFrameSlot, loadSlot, storeSlot } from "./slots.ts";
import { F64_SLOT_INTRINSIC, f64Int32Enabled, f64SelectEnabled, int32SinkOf, isCompareWrapperOp, numberProofEnabled, type F64WrapperOp } from "./f64-abi.ts";
import { emitTruthyFlag } from "./value-tags.ts";

type F64Arith = "add" | "sub" | "mul" | "div";
type F64Unary = "neg" | "abs" | "sqrt" | "floor" | "ceil" | "trunc" | "round";
type F64Compare = "lt" | "le" | "gt" | "ge" | "eq" | "ne";

/** Deslocamento do double no objeto `HeapKind.Number` (cabecalho de 4 slots de 8 bytes). */
const NUMBER_PAYLOAD_OFFSET = 32;

type LanePlan =
  | { readonly kind: "const"; readonly value: number }
  | { readonly kind: "arith"; readonly op: F64Arith; readonly left: LanePlan; readonly right: LanePlan }
  | { readonly kind: "unary"; readonly op: F64Unary; readonly operand: LanePlan }
  /** `x | 0`, `x >> 0`, `x >>> 0`: ToInt32/ToUint32 exato do double (modulo 2^32; NaN e +-Infinity valem 0); o resultado volta como double inteiro. */
  | { readonly kind: "toInt"; readonly unsigned: boolean; readonly operand: LanePlan }
  | { readonly kind: "minmax"; readonly op: "min" | "max"; readonly left: LanePlan; readonly right: LanePlan }
  | { readonly kind: "leaf"; readonly node: IRNode; readonly maybeUndefined?: true }
  /** `a[i]` de Float64Array/Float32Array: o double do elemento direto no registrador (NaN fora do array). */
  | { readonly kind: "typed"; readonly access: TypedAccess }
  /** Elemento de array tipado cujo endereco (0 = fora do array) ja esta num slot do frame (`a[i] += v`). */
  | { readonly kind: "slot"; readonly slot: string; readonly bits: 32 | 64 }
  /** `mem.readF64/readF32(base, off)`: o double lido direto no registrador. */
  | { readonly kind: "memread"; readonly args: readonly IRNode[]; readonly bits: 32 | 64 }
  /** Slot FP cru da funcao em emissao (parametro/local da convencao FP, f64-abi.ts): o double direto, sem box. */
  | { readonly kind: "f64slot"; readonly id: number }
  /** Chamada direta a funcao de retorno FP: o resultado ja vem em d0, sem box. */
  | { readonly kind: "fcall"; readonly call: CallNode }
  /** `c ? a : b` com ramos numericos e algum ramo cru: os dois ramos terminam em d0 (nenhum ramo boxa). */
  | { readonly kind: "select"; readonly condition: IRNode; readonly consequent: LanePlan; readonly alternate: LanePlan };

/** Plano de uma expressao `number` na lane de double (opaco para quem o recebe de `planLaneValue`). */
export type NumberLanePlan = LanePlan;

type RootPlan =
  | { readonly kind: "value"; readonly plan: LanePlan }
  | { readonly kind: "compare"; readonly op: F64Compare; readonly left: LanePlan; readonly right: LanePlan };

export function numberLaneEnabled(): boolean {
  return process.env.NTSC_F64_LANE !== "0";
}

function float64ToQuadHex(value: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value, true);
  return view.getBigUint64(0, true).toString(16).padStart(16, "0");
}

/**
 * Rotulo do objeto `HeapKind.Number` ESTATICO que guarda `value` (um por valor distinto):
 * serve de Value constante (emitBoxedFloatImmediate) e de constante de double da lane.
 */
export function staticNumberLabel(ctx: EmitterContext, value: number): string {
  const bits = float64ToQuadHex(value);
  let label = ctx.staticNumberObjects.get(bits);
  if (label === undefined) {
    label = `.L_ntsc_static_number_${ctx.labelCounter++}`;
    ctx.asm.addCustomData([
      ctx.asm.dataSlotAlign(),
      `${label}:`,
      ctx.asm.dataSlotInt(HeapKind.Number),
      ctx.asm.dataSlotInt(0),
      ctx.asm.dataSlotInt(0),
      ctx.asm.dataSlotInt(8),
      ctx.asm.dataF64Bits(`0x${bits}`),
    ].join("\n"));
    ctx.staticNumberObjects.set(bits, label);
  }
  return label;
}

export const NUMERIC_TYPES: ReadonlySet<VarType> = new Set<VarType>(["number", "fractional-number"]);
const ARITH_OPS: Readonly<Record<string, F64Arith | undefined>> = { add: "add", sub: "sub", mul: "mul", div: "div" };
/** Codigo de `a[i] op= v` do lowering (`TYPED_ARRAY_UPDATE_OPS`): so as quatro operacoes de ponto flutuante. */
const ARITH_BY_ASSIGN_CODE: Readonly<Record<number, F64Arith | undefined>> = { 0: "add", 1: "sub", 2: "mul", 3: "div" };
const COMPARE_OPS: Readonly<Record<string, F64Compare | undefined>> = {
  lt: "lt", le: "le", gt: "gt", ge: "ge", eq: "eq", strictEq: "eq", ne: "ne", strictNe: "ne",
};
const MATH_UNARY: Readonly<Record<string, F64Unary | undefined>> = {
  abs: "abs", sqrt: "sqrt", floor: "floor", ceil: "ceil", trunc: "trunc", round: "round",
};

interface PlanState {
  ops: number;
  fractional: boolean;
  /** A arvore le um slot FP cru ou chama funcao FP: so a lane sabe avalia-la, entao o limiar de operacoes nao vale. */
  raw: boolean;
}

type CallNode = Extract<IRNode, { kind: "Call" }>;

interface TypedAccess {
  readonly op: "get" | "set" | "update" | "incdec";
  readonly bits: 32 | 64;
  readonly call: CallNode;
}

const TYPED_FLOAT_CALL = /^__ntsc_typed_(get|set|update|incdec)_(f64|f32)$/;
const TYPED_FLOAT_ARITY: Readonly<Record<string, number>> = { get: 2, set: 3, update: 4, incdec: 4 };
/** Funcao do runtime de arrays tipados: endereco do elemento (0 = fora do array). */
const TYPED_ELEMENT_ADDRESS = "__ntsc_typed_element_address";
/** Deslocamento literal que cabe no `ldur/stur` (e no `movsd`) sem pedir temporario ao backend. */
const MEM_OFFSET_MIN = -256;
const MEM_OFFSET_MAX = 255;

function laneAvailable(ctx: EmitterContext): boolean {
  return numberLaneEnabled() && !ctx.rawLaneActive && ctx.asm.hasF64Lane && ctx.asm.wordSize === 8;
}

/** `a[i]` (`get`), `a[i] = v` (`set`), `a[i] op= v` (`update`) ou `a[i]++` (`incdec`) de Float64Array/Float32Array. */
function typedFloatCall(ctx: EmitterContext, node: IRNode, symtab: Symtab): TypedAccess | null {
  if (node.kind !== "Call" || node.callee.kind !== "Identifier") return null;
  if (node.explicitThis === true || node.spreadArgs === true || node.isNew === true) return null;
  const match = TYPED_FLOAT_CALL.exec(node.callee.name);
  if (match === null) return null;
  const op = match[1];
  const width = match[2];
  if (op !== "get" && op !== "set" && op !== "update" && op !== "incdec") return null;
  if (node.args.length !== TYPED_FLOAT_ARITY[op]) return null;
  if (symtab.get(node.callee.name) != null || !ctx.functionNames.has(node.callee.name)) return null;
  if (!ctx.functionNames.has(TYPED_ELEMENT_ADDRESS) || !laneAvailable(ctx)) return null;
  return { op, bits: width === "f32" ? 32 : 64, call: node };
}

/** `mem.readF64/readF32(base, off)` com deslocamento que o backend codifica sem temporario. */
function memFloatRead(ctx: EmitterContext, node: IRNode, symtab: Symtab): 32 | 64 | null {
  if (node.kind !== "Call" || node.callee.kind !== "Identifier" || node.args.length < 1 || node.args.length > 2) return null;
  if (node.explicitThis === true || node.spreadArgs === true || node.isNew === true || symtab.get(node.callee.name) != null) return null;
  const bits = node.callee.name === NATIVE_TS_MEM_INTRINSICS.readF64Native
    ? 64
    : node.callee.name === NATIVE_TS_MEM_INTRINSICS.readF32Native ? 32 : null;
  if (bits === null || !laneAvailable(ctx)) return null;
  const offset = node.args[1];
  if (offset !== undefined && offset.kind === "Literal" && Number.isInteger(offset.value) &&
    (offset.value < MEM_OFFSET_MIN || offset.value > MEM_OFFSET_MAX)) return null;
  return bits;
}

/** `__ntsc_f64_slot(id)`: leitura de um slot FP cru (f64-abi.ts). */
function f64SlotId(node: IRNode): number | null {
  if (node.kind !== "Call" || node.callee.kind !== "Identifier" || node.callee.name !== F64_SLOT_INTRINSIC) return null;
  const arg = node.args[0];
  return arg !== undefined && arg.kind === "Literal" ? arg.value : null;
}

function isPlainDirectCall(node: CallNode): boolean {
  return node.isNew !== true && node.spreadArgs !== true && node.explicitThis !== true && node.thisArg === undefined;
}

/** Chamada direta (nao sombreada) a funcao PRIVADA de retorno FP: o resultado vem em d0. */
function f64ReturnCall(ctx: EmitterContext, node: IRNode, symtab: Symtab): CallNode | null {
  if (node.kind !== "Call" || node.callee.kind !== "Identifier" || !isPlainDirectCall(node)) return null;
  const abi = ctx.f64Abi.get(node.callee.name);
  if (abi === undefined || !abi.returnsFp) return null;
  if (symtab.get(node.callee.name) != null || !ctx.functionNames.has(node.callee.name)) return null;
  return node;
}

/** Chamada a funcao que so repassa os operandos a um intrinseco aritmetico de `native:number` (ou o proprio intrinseco). */
function f64WrapperCall(ctx: EmitterContext, node: IRNode, symtab: Symtab): { readonly call: CallNode; readonly op: F64WrapperOp } | null {
  if (node.kind !== "Call" || node.callee.kind !== "Identifier" || !isPlainDirectCall(node)) return null;
  const op = ctx.f64Wrappers.get(node.callee.name);
  if (op === undefined || symtab.get(node.callee.name) != null) return null;
  if (node.args.length !== (op === "normalize" ? 1 : 2)) return null;
  return { call: node, op };
}

function isNumeric(ctx: EmitterContext, node: IRNode): boolean {
  return NUMERIC_TYPES.has(ctx.inferVarType(node));
}

/** `a[i]` com `a: number[]`: `number`, ou `undefined` fora do array (prova do checker no lowering). */
function isNumberElement(ctx: EmitterContext, node: IRNode): boolean {
  return node.kind === "MemberAccess" && node.numberElement === true && numberLaneEnabled() && ctx.asm.hasF64Lane && ctx.asm.wordSize === 8;
}

/**
 * Numerico para a lane: tipo estatico numerico ou leitura de elemento Float64/Float32 (fora do array o
 * `undefined` do Node vira NaN em `+ - * /`, em `< <= > >=` e em `Math.*`, que e o que o valor daria).
 */
function isLaneNumeric(ctx: EmitterContext, node: IRNode, symtab: Symtab): boolean {
  if (isNumeric(ctx, node)) return true;
  if (f64SlotId(node) !== null || f64ReturnCall(ctx, node, symtab) !== null) return true;
  const wrapper = f64WrapperCall(ctx, node, symtab);
  if (wrapper !== null && !isCompareWrapperOp(wrapper.op)) return true;
  if (isNumberElement(ctx, node)) return true;
  if ((node.kind === "MemberAccess" || node.kind === "LoadField") && node.numberField === true && numberProofEnabled(ctx.asm.wordSize)) return true;
  const typed = typedFloatCall(ctx, node, symtab);
  return typed !== null && typed.op === "get";
}

/**
 * Funcoes `Math` que o lowering reescreve para o runtime em TS. `__ntsc_math_x(valor)` aplica ToNumber de
 * verdade: so entra na lane com argumento de tipo numerico. `__ntsc_math_x_f64(numero)` ja recebe um numero
 * (ToNumber feito pelo chamador): aceita qualquer folha e, no armv7, e chamada de verdade (corpo em software).
 * `floor/ceil/min/max` ficam como `Math.x` no IR.
 */
const RUNTIME_MATH_CALLS: Readonly<Record<string, { readonly op: string; readonly alreadyNumber: boolean } | undefined>> = {
  __ntsc_math_abs: { op: "abs", alreadyNumber: false },
  __ntsc_math_sqrt: { op: "sqrt", alreadyNumber: false },
  __ntsc_math_round: { op: "round", alreadyNumber: false },
  __ntsc_math_trunc: { op: "trunc", alreadyNumber: false },
  __ntsc_math_abs_f64: { op: "abs", alreadyNumber: true },
  __ntsc_math_sqrt_f64: { op: "sqrt", alreadyNumber: true },
  __ntsc_math_round_f64: { op: "round", alreadyNumber: true },
  __ntsc_math_trunc_f64: { op: "trunc", alreadyNumber: true },
};

/** `Math.<name>(...)` com o `Math` global (nao sombreado), em qualquer das formas do IR. */
function mathCallName(ctx: EmitterContext, node: IRNode, symtab: Symtab): string | null {
  if (node.kind !== "Call" || node.explicitThis === true) return null;
  const callee = node.callee;
  if (callee.kind === "Identifier") {
    const entry = RUNTIME_MATH_CALLS[callee.name];
    return entry !== undefined && symtab.get(callee.name) == null && ctx.functionNames.has(callee.name) ? entry.op : null;
  }
  if (callee.kind !== "MemberAccess" || typeof callee.property !== "string") return null;
  if (callee.object.kind !== "Identifier" || callee.object.name !== "Math") return null;
  if (symtab.get("Math") != null) return null;
  return callee.property;
}

/** O argumento ja e um numero (`*_f64`): a folha pode ter qualquer tipo estatico. */
function mathArgIsAlreadyNumber(node: IRNode): boolean {
  return node.kind === "Call" && node.callee.kind === "Identifier" && RUNTIME_MATH_CALLS[node.callee.name]?.alreadyNumber === true;
}

/**
 * Plano da sub-arvore, ou null se algum no nao pode ser avaliado na lane. `needNumeric`:
 * uma folha so entra se o tipo estatico for numerico (senao `unknown` tambem entra).
 */
function planNode(
  ctx: EmitterContext,
  node: IRNode,
  symtab: Symtab,
  needNumeric: boolean,
  state: PlanState,
): LanePlan | null {
  const typed = typedFloatCall(ctx, node, symtab);
  if (typed !== null && typed.op === "get") {
    // A leitura do elemento e fracionaria por natureza e conta como uma operacao: `a[i] > 0.5` e
    // `a[i] + b[i]` entram sem precisar de uma segunda conta.
    state.fractional = true;
    state.ops++;
    return { kind: "typed", access: typed };
  }
  if (isNumberElement(ctx, node)) {
    state.fractional = true;
    state.ops++;
    return { kind: "leaf", node, maybeUndefined: true };
  }
  const slotId = f64SlotId(node);
  if (slotId !== null) {
    state.fractional = true;
    state.raw = true;
    state.ops++;
    return { kind: "f64slot", id: slotId };
  }
  const fcall = f64ReturnCall(ctx, node, symtab);
  if (fcall !== null) {
    state.fractional = true;
    state.raw = true;
    state.ops++;
    return { kind: "fcall", call: fcall };
  }
  const wrapper = f64WrapperCall(ctx, node, symtab);
  if (wrapper !== null) {
    const [first, second] = wrapper.call.args;
    if (first === undefined || isCompareWrapperOp(wrapper.op)) return planLeaf(ctx, node, needNumeric, state);
    if (wrapper.op === "normalize") {
      // Na lane o resultado ja sai normalizado (`ntsc_number_from_f64`): `normalize(x)` e o proprio x.
      const inner = planNode(ctx, first, symtab, needNumeric, state);
      if (inner !== null && inner.kind !== "leaf" && inner.kind !== "const") return inner;
      return planLeaf(ctx, node, needNumeric, state);
    }
    if (second === undefined) return planLeaf(ctx, node, needNumeric, state);
    const arith: F64Arith = wrapper.op;
    if (arith === "add" && !(isLaneNumeric(ctx, first, symtab) && isLaneNumeric(ctx, second, symtab))) {
      return planLeaf(ctx, node, needNumeric, state);
    }
    const strictOperands = arith === "add";
    const left = planNode(ctx, first, symtab, strictOperands, state);
    const right = left === null ? null : planNode(ctx, second, symtab, strictOperands, state);
    if (left === null || right === null) return planLeaf(ctx, node, needNumeric, state);
    state.ops++;
    if (arith === "div") state.fractional = true;
    return { kind: "arith", op: arith, left, right };
  }
  if (node.kind === "Conditional" && f64SelectEnabled()) {
    const outerRaw = state.raw;
    state.raw = false;
    const consequent = planNode(ctx, node.consequent, symtab, true, state);
    const alternate = consequent === null ? null : planNode(ctx, node.alternate, symtab, true, state);
    const branchRaw = state.raw;
    state.raw = outerRaw || (branchRaw && consequent !== null && alternate !== null);
    if (consequent !== null && alternate !== null && branchRaw) {
      state.ops++;
      return { kind: "select", condition: node.condition, consequent, alternate };
    }
    return planLeaf(ctx, node, needNumeric, state);
  }
  const memBits = memFloatRead(ctx, node, symtab);
  if (memBits !== null && node.kind === "Call") {
    state.fractional = true;
    state.ops++;
    return { kind: "memread", args: node.args, bits: memBits };
  }
  if (node.kind === "Literal") {
    if (!Number.isInteger(node.value) || Object.is(node.value, -0)) state.fractional = true;
    return { kind: "const", value: node.value };
  }
  if (node.kind === "Unary" && node.op === "neg") {
    if (node.operand.kind === "Literal") {
      const value = -node.operand.value;
      if (!Number.isInteger(value) || Object.is(value, -0)) state.fractional = true;
      return { kind: "const", value };
    }
    const operand = planNode(ctx, node.operand, symtab, false, state);
    if (operand === null) return null;
    state.ops++;
    return { kind: "unary", op: "neg", operand };
  }
  if (node.kind === "Binary" && f64Int32Enabled()) {
    const sink = int32SinkOf(node);
    if (sink !== null) {
      // So uma operacao da lane como operando: um operando simples ja tem o caminho inteiro inline do Value.
      const operand = planNode(ctx, sink.operand, symtab, false, state);
      if (operand !== null && operand.kind !== "leaf" && operand.kind !== "const") {
        state.ops++;
        return { kind: "toInt", unsigned: sink.unsigned, operand };
      }
      return planLeaf(ctx, node, needNumeric, state);
    }
  }
  if (node.kind === "Binary") {
    const op = ARITH_OPS[node.op];
    if (op !== undefined) {
      // `+` e polimorfico: so com os dois lados provadamente numericos.
      // O resultado de `- * /` ja e numero: o operando mais externo so exige tipo numerico de si mesmo, nao dos filhos.
      const strict = op === "add";
      if (op === "add" && !(isLaneNumeric(ctx, node.left, symtab) && isLaneNumeric(ctx, node.right, symtab))) {
        return planLeaf(ctx, node, needNumeric, state);
      }
      const left = planNode(ctx, node.left, symtab, strict, state);
      const right = left === null ? null : planNode(ctx, node.right, symtab, strict, state);
      if (left === null || right === null) return planLeaf(ctx, node, needNumeric, state);
      state.ops++;
      if (op === "div" || ctx.inferVarType(node) === "fractional-number") state.fractional = true;
      return { kind: "arith", op, left, right };
    }
  }
  const math = mathCallName(ctx, node, symtab);
  if (node.kind === "Call" && math !== null) {
    const unary = MATH_UNARY[math];
    if (unary !== undefined && node.args.length === 1) {
      const operand = planNode(ctx, node.args[0]!, symtab, !mathArgIsAlreadyNumber(node), state);
      if (operand !== null) {
        state.ops++;
        if (unary === "sqrt" || ctx.inferVarType(node) === "fractional-number") state.fractional = true;
        return { kind: "unary", op: unary, operand };
      }
    } else if ((math === "min" || math === "max") && node.args.length === 2) {
      const left = planNode(ctx, node.args[0]!, symtab, true, state);
      const right = left === null ? null : planNode(ctx, node.args[1]!, symtab, true, state);
      if (left !== null && right !== null) {
        state.ops++;
        return { kind: "minmax", op: math, left, right };
      }
    }
  }
  return planLeaf(ctx, node, needNumeric, state);
}

function planLeaf(ctx: EmitterContext, node: IRNode, needNumeric: boolean, state: PlanState): LanePlan | null {
  const type = ctx.inferVarType(node);
  if (type === "fractional-number") state.fractional = true;
  if (NUMERIC_TYPES.has(type) || (!needNumeric && type === "unknown")) return { kind: "leaf", node };
  if ((node.kind === "MemberAccess" || node.kind === "LoadField") && node.numberField === true && numberProofEnabled(ctx.asm.wordSize)) return { kind: "leaf", node };
  return null;
}

interface CompareParts {
  readonly left: IRNode;
  readonly right: IRNode;
  readonly op: F64Compare;
  /** A comparacao e uma chamada (intrinseco `native:number` ou wrapper), nao um operador `<`. */
  readonly viaCall: boolean;
}

/** Operandos e operacao de `a < b` (operador) ou de uma chamada a intrinseco/wrapper de comparacao. */
function compareParts(ctx: EmitterContext, node: IRNode, symtab: Symtab): CompareParts | null {
  if (node.kind === "Binary") {
    const op = COMPARE_OPS[node.op];
    return op === undefined ? null : { left: node.left, right: node.right, op, viaCall: false };
  }
  const wrapper = f64WrapperCall(ctx, node, symtab);
  if (wrapper === null || !isCompareWrapperOp(wrapper.op)) return null;
  const [left, right] = wrapper.call.args;
  return left === undefined || right === undefined ? null : { left, right, op: wrapper.op, viaCall: true };
}

/** Plano da raiz, ou null: nao e uma expressao da lane, tem menos de duas operacoes ou nao tem evidencia de fracao. */
function planRoot(ctx: EmitterContext, node: IRNode, symtab: Symtab): RootPlan | null {
  const state: PlanState = { ops: 0, fractional: false, raw: false };
  let root: RootPlan | null = null;
  const parts = compareParts(ctx, node, symtab);
  const arithWrapper = f64WrapperCall(ctx, node, symtab);
  if (parts !== null) {
    const { left: leftNode, right: rightNode, op: compareOp, viaCall } = parts;
    // Chamada a intrinseco/wrapper de comparacao: so com os dois lados de tipo numerico provado (um lado `unknown` pode ser string).
    if (viaCall && !(isLaneNumeric(ctx, leftNode, symtab) && isLaneNumeric(ctx, rightNode, symtab))) return null;
    const left = planNode(ctx, leftNode, symtab, true, state);
    const right = left === null ? null : planNode(ctx, rightNode, symtab, true, state);
    if (left === null || right === null) return null;
    const op = compareOp;
    // `buf[9] === buf[9]` e `true` no Node (`undefined === undefined`) e com NaN seria `false`: igualdade
    // nao aceita leitura de elemento como operando direto (fora do array o valor e `undefined`).
    const maybeUndefined = (plan: LanePlan): boolean => plan.kind === "typed" || (plan.kind === "leaf" && plan.maybeUndefined === true);
    if ((op === "eq" || op === "ne") && (maybeUndefined(left) || maybeUndefined(right))) return null;
    state.ops++;
    root = { kind: "compare", op, left, right };
  } else if (
    (node.kind === "Binary" && ARITH_OPS[node.op] !== undefined) ||
    (node.kind === "Unary" && node.op === "neg") ||
    (node.kind === "Call" && mathCallName(ctx, node, symtab) !== null) ||
    (node.kind === "Binary" && f64Int32Enabled() && int32SinkOf(node) !== null) ||
    arithWrapper !== null
  ) {
    const plan = planNode(ctx, node, symtab, false, state);
    if (plan === null || plan.kind === "leaf" || plan.kind === "const") return null;
    root = { kind: "value", plan };
  }
  if (root === null) return null;
  // `Math.sqrt/abs/round/trunc(x)` com `x` numerico: uma operacao ja basta. O caminho de Value e uma
  // chamada ao TS do runtime (dezenas de boxes no sqrt); a lane e a instrucao de maquina + 1 box.
  const runtimeMath = node.kind === "Call" && node.callee.kind === "Identifier" && RUNTIME_MATH_CALLS[node.callee.name] !== undefined;
  if (runtimeMath && state.ops >= 1) return root;
  // Slot cru ou retorno FP na arvore: nao ha Value para reaproveitar, so a lane avalia (nenhum limiar vale).
  if (state.raw) return root;
  // Sem evidencia estatica de fracao a arvore entra igual (`+` so com operandos provadamente numericos; `- * /` aplicam ToNumber);
  // `NTSC_F64_EVIDENCE=1` volta a exigir fracao evidente (comparacao A/B).
  if (state.ops < 2 || (!state.fractional && (process.env.NTSC_F64_EVIDENCE === "1" || ctx.asm.wordSize !== 8))) return null;
  return root;
}

function callRuntime(ctx: EmitterContext, symbol: string, args: readonly string[]): void {
  const volatileTemps = ctx.asm.callerSavedTempRegs();
  for (const reg of volatileTemps) ctx.asm.push(reg);
  for (const arg of args) ctx.asm.push(arg);
  for (let i = args.length - 1; i >= 0; i--) ctx.asm.pop(ctx.asm.arg(i));
  ctx.asm.call(symbol);
  for (let i = volatileTemps.length - 1; i >= 0; i--) ctx.asm.pop(volatileTemps[i]!);
}

/** d0 = o double do Value em `value`. Inteiro taggeado e numero boxeado inline; o resto no helper. */
export function emitValueToD0(ctx: EmitterContext, value: string): void {
  const id = ctx.ifLabelCounter++;
  const notInt = `.L_f64_notint_${id}`;
  const slow = `.L_f64_slow_${id}`;
  const done = `.L_f64_done_${id}`;
  // Rascunho em registradores de argumento: nenhuma chamada acontece aqui e o pool de
  // temps pode estar esgotado (um temp a mais devolveria um registrador vivo).
  const flag = ctx.asm.arg(2);
  const scratch = ctx.asm.arg(3);
  ctx.asm.isIntValue(flag, value);
  ctx.asm.jumpIfZero(flag, notInt);
  ctx.asm.unboxIntValue(scratch, value);
  ctx.asm.f64FromGpr(scratch);
  ctx.asm.jump(done);
  ctx.asm.emitLabel(notInt);
  ctx.asm.isRefValue(flag, value);
  ctx.asm.jumpIfZero(flag, slow);
  ctx.asm.loadHeapKind(scratch, value);
  ctx.asm.xorImm(scratch, scratch, HeapKind.Number);
  ctx.asm.jumpIfNonZero(scratch, slow);
  ctx.asm.f64Load(value, NUMBER_PAYLOAD_OFFSET);
  ctx.asm.jump(done);
  ctx.asm.emitLabel(slow);
  callRuntime(ctx, "ntsc_value_to_double", [value]);
  ctx.asm.emitLabel(done);
}

/** Registrador (inteiro cru) com o endereco do elemento `array[index]` do array tipado, 0 se `index` nao e indice dele. */
function emitTypedElementAddress(ctx: EmitterContext, call: CallNode, symtab: Symtab): string {
  const lookup: IRNode = {
    kind: "Call",
    callee: { kind: "Identifier", name: TYPED_ELEMENT_ADDRESS, loc: call.loc },
    args: call.args.slice(0, 2),
    loc: call.loc,
  };
  const value = ctx.emitExpr(lookup, symtab);
  ctx.asm.unboxIntValue(value, value);
  return value;
}

/** d0 = double do elemento em `[address]`, ou NaN quando `address` e 0 (o `undefined` do Node em contexto numerico). */
function emitElementLoad(ctx: EmitterContext, address: string, bits: 32 | 64): void {
  const id = ctx.ifLabelCounter++;
  const outside = `.L_f64_elem_out_${id}`;
  const done = `.L_f64_elem_done_${id}`;
  ctx.asm.jumpIfZero(address, outside);
  ctx.asm.loadFloatArg(0, address, 0, bits);
  if (bits === 32) ctx.asm.promoteFloatReturnF32ToF64();
  ctx.asm.jump(done);
  ctx.asm.emitLabel(outside);
  ctx.asm.f64LoadStatic(staticNumberLabel(ctx, NaN), NUMBER_PAYLOAD_OFFSET, 0);
  ctx.asm.emitLabel(done);
}

/** Grava d0 (arredondado a float se `bits` e 32) em `[endereco do slot]`; endereco 0 (fora do array) nao grava. */
function emitElementStoreFromSlot(ctx: EmitterContext, slot: string, bits: 32 | 64): void {
  const skip = `.L_f64_elem_skip_${ctx.ifLabelCounter++}`;
  const address = ctx.asm.arg(2);
  loadSlot(ctx, address, slot);
  ctx.asm.jumpIfZero(address, skip);
  ctx.asm.storeFloatReturn(address, 0, bits);
  ctx.asm.emitLabel(skip);
}

/**
 * Plano do valor que vai para uma escrita de double (`mem.writeF64/F32`, `a[i] = v`): qualquer expressao
 * numerica serve, ate uma folha ou constante (nao ha limiar de operacoes: o que se evita e o box do argumento).
 */
export function planLaneValue(ctx: EmitterContext, node: IRNode, symtab: Symtab): NumberLanePlan | null {
  if (!laneAvailable(ctx)) return null;
  return planNode(ctx, node, symtab, false, { ops: 0, fractional: false, raw: false });
}

/** Avalia o plano em d0 (chamado depois de `planLaneValue`). */
export function emitLaneValue(ctx: EmitterContext, plan: NumberLanePlan, symtab: Symtab): void {
  ctx.runtimeNumberHelpersUsed = true;
  emitPlan(ctx, plan, symtab);
}

/** Grava d0 em `[address]` (registrador com o endereco cru); o deslocamento tem de caber em `ldur/stur`. */
export function emitLaneStore(ctx: EmitterContext, address: string, offset: number, bits: 32 | 64): void {
  ctx.asm.storeFloatReturn(address, offset, bits);
}

/**
 * `a[i] = v`, `a[i] op= v` (`+ - * /`) e `a[i]++`/`--` de Float64Array/Float32Array quando o valor da
 * expressao nao e lido: o endereco do elemento vem de `__ntsc_typed_element_address` (que valida o indice
 * como o Node: inteiro em [0, length)), o novo valor e calculado em d0 e gravado, sem box. Fora do array a
 * escrita e ignorada (o operando ainda e avaliado). Devolve null quando nao se aplica (o chamador emite a
 * chamada de funcao de sempre).
 */
export function tryEmitTypedElementWrite(ctx: EmitterContext, node: IRNode, symtab: Symtab): string | null {
  if (ctx.discardedExpr !== node) return null;
  const access = typedFloatCall(ctx, node, symtab);
  if (access === null || access.op === "get") return null;
  const [array, index, third, fourth] = access.call.args;
  if (array === undefined || index === undefined || third === undefined) return null;
  const fresh = (): PlanState => ({ ops: 0, fractional: false, raw: false });
  let rest: ((slot: string) => LanePlan) | null = null;
  if (access.op === "set") {
    const value = planNode(ctx, third, symtab, false, fresh());
    if (value === null) return null;
    rest = () => value;
  } else if (access.op === "update") {
    const op = third.kind === "Literal" ? ARITH_BY_ASSIGN_CODE[third.value] : undefined;
    if (op === undefined || fourth === undefined) return null;
    const operand = planNode(ctx, fourth, symtab, false, fresh());
    if (operand === null) return null;
    rest = (slot) => ({ kind: "arith", op, left: { kind: "slot", slot, bits: access.bits }, right: operand });
  } else {
    if (third.kind !== "Literal") return null;
    const delta = third.value;
    rest = (slot) => ({
      kind: "arith",
      op: "add",
      left: { kind: "slot", slot, bits: access.bits },
      right: { kind: "const", value: delta },
    });
  }
  const slot = allocFrameSlot(ctx);
  const plan = rest(slot);
  ctx.runtimeNumberHelpersUsed = true;
  const address = emitTypedElementAddress(ctx, access.call, symtab);
  storeSlot(ctx, slot, address);
  ctx.asm.releaseTemp(address);
  emitPlan(ctx, plan, symtab);
  emitElementStoreFromSlot(ctx, slot, access.bits);
  const out = ctx.asm.temp();
  ctx.asm.emitUndefinedValue(out);
  return out;
}

/** Avalia o plano deixando o resultado em d0. */
function emitPlan(ctx: EmitterContext, plan: LanePlan, symtab: Symtab): void {
  switch (plan.kind) {
    case "const":
      ctx.asm.f64LoadStatic(staticNumberLabel(ctx, plan.value), NUMBER_PAYLOAD_OFFSET, 0);
      return;
    case "leaf": {
      const value = ctx.emitExpr(plan.node, symtab);
      emitValueToD0(ctx, value);
      ctx.asm.releaseTemp(value);
      return;
    }
    case "typed": {
      const address = emitTypedElementAddress(ctx, plan.access.call, symtab);
      emitElementLoad(ctx, address, plan.access.bits);
      ctx.asm.releaseTemp(address);
      return;
    }
    case "slot":
      loadSlot(ctx, ctx.asm.arg(2), plan.slot);
      emitElementLoad(ctx, ctx.asm.arg(2), plan.bits);
      return;
    case "memread": {
      const { addrReg, constOff } = ctx.emitMemAddress(plan.args, symtab);
      ctx.asm.loadFloatArg(0, addrReg, constOff, plan.bits);
      if (plan.bits === 32) ctx.asm.promoteFloatReturnF32ToF64();
      ctx.asm.releaseTemp(addrReg);
      return;
    }
    case "f64slot": {
      const offset = ctx.f64SlotOffsets.get(plan.id);
      if (offset === undefined) throw new Error(`[emit] slot FP ${plan.id} sem deslocamento em ${ctx.currentFunctionName ?? "(main)"}`);
      emitFrameF64Load(ctx, offset);
      return;
    }
    case "fcall":
      ctx.emitF64Call(plan.call, symtab);
      return;
    case "select":
      emitSelect(ctx, plan, symtab);
      return;
    case "unary":
      emitPlan(ctx, plan.operand, symtab);
      ctx.asm.f64Unary(plan.op);
      return;
    case "toInt":
      emitPlan(ctx, plan.operand, symtab);
      emitToInt32(ctx, plan.unsigned);
      return;
    case "arith":
    case "minmax":
      emitBinaryOperands(ctx, plan.left, plan.right, symtab);
      if (plan.kind === "arith") ctx.asm.f64Arith(plan.op);
      else ctx.asm.f64MinMax(plan.op);
      return;
  }
}

/** 2^63: |d0| abaixo disso converte direto para inteiro de 64 bits; o resto reduz modulo 2^32 antes. */
const INT64_LIMIT = 2 ** 63;
const TWO_POW_32 = 2 ** 32;

/**
 * d0 = ToInt32(d0) (ou ToUint32), como double. Faixa |d0| < 2^63: `fcvtzs`/`cvttsd2si` trunca, e os 32 bits baixos do
 * inteiro truncado SAO o resultado (ToInt32 = truncar e reduzir modulo 2^32). Fora da faixa e NaN (a comparacao e
 * falsa) reduz-se em ponto flutuante, sem chamada: r = x - floor(x / 2^32) * 2^32 e EXATO (x e multiplo de 2^11, os
 * produtos por potencias de 2 sao exatos, e r < 2^32 cabe em 53 bits) e cai em [0, 2^32); +-Infinity da NaN (inf - inf)
 * e NaN converte para 0 nas duas arquiteturas (os 32 bits baixos de 0x8000000000000000 sao 0). Os helpers de Value
 * (`ntsc_value_to_i32_runtime`) saturam em 2^63 e NAO servem aqui.
 */
function emitToInt32(ctx: EmitterContext, unsigned: boolean): void {
  const id = ctx.ifLabelCounter++;
  const slow = `.L_f64_toint_slow_${id}`;
  const flag = ctx.asm.arg(2);
  ctx.asm.f64LoadStatic(staticNumberLabel(ctx, INT64_LIMIT), NUMBER_PAYLOAD_OFFSET, 1);
  ctx.asm.f64Compare(flag, "lt");
  ctx.asm.jumpIfZero(flag, slow);
  ctx.asm.f64LoadStatic(staticNumberLabel(ctx, -INT64_LIMIT), NUMBER_PAYLOAD_OFFSET, 1);
  ctx.asm.f64Compare(flag, "gt");
  ctx.asm.jumpIfZero(flag, slow);
  ctx.asm.f64ToInt64(ctx.asm.returnReg);
  if (unsigned) ctx.asm.toUint32(ctx.asm.returnReg, ctx.asm.returnReg);
  else ctx.asm.toInt32(ctx.asm.returnReg, ctx.asm.returnReg);
  const done = `.L_f64_toint_done_${id}`;
  ctx.asm.jump(done);
  ctx.asm.emitLabel(slow);
  ctx.asm.f64Push();
  ctx.asm.f64LoadStatic(staticNumberLabel(ctx, 1 / TWO_POW_32), NUMBER_PAYLOAD_OFFSET, 1);
  ctx.asm.f64Arith("mul");
  ctx.asm.f64Unary("floor");
  ctx.asm.f64LoadStatic(staticNumberLabel(ctx, TWO_POW_32), NUMBER_PAYLOAD_OFFSET, 1);
  ctx.asm.f64Arith("mul");
  ctx.asm.f64Move01();
  ctx.asm.f64Pop(0);
  ctx.asm.f64Arith("sub");
  ctx.asm.f64ToInt64(ctx.asm.returnReg);
  if (unsigned) ctx.asm.toUint32(ctx.asm.returnReg, ctx.asm.returnReg);
  else ctx.asm.toInt32(ctx.asm.returnReg, ctx.asm.returnReg);
  ctx.asm.emitLabel(done);
  ctx.asm.f64FromGpr(ctx.asm.returnReg);
}

/** d0 = o double do slot FP cru em `[frame + offset]` (offset negativo, dentro de +-255: sem temporario do backend). */
export function emitFrameF64Load(ctx: EmitterContext, offset: number): void {
  ctx.asm.loadFloatArg(0, ctx.asm.frameReg, offset, 64);
}

/** Grava d0 no slot FP cru em `[frame + offset]`. */
export function emitFrameF64Store(ctx: EmitterContext, offset: number): void {
  ctx.asm.storeFloatReturn(ctx.asm.frameReg, offset, 64);
}

/** Boxa d0 (inteiro taggeado se integral; so aloca se fracionario) e devolve o registrador do Value. */
export function emitBoxD0(ctx: EmitterContext): string {
  ctx.runtimeNumberHelpersUsed = true;
  callRuntime(ctx, "ntsc_number_from_f64", []);
  const out = ctx.asm.temp();
  if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
  return out;
}

/** d0 = `node` como double: pelo plano da lane se houver (sem box), senao pelo Value convertido. */
export function emitExprToD0(ctx: EmitterContext, node: IRNode, symtab: Symtab): void {
  const plan = planLaneValue(ctx, node, symtab);
  if (plan !== null) {
    emitLaneValue(ctx, plan, symtab);
    return;
  }
  ctx.runtimeNumberHelpersUsed = true;
  const value = ctx.emitExpr(node, symtab);
  emitValueToD0(ctx, value);
  ctx.asm.releaseTemp(value);
}

/** `c ? a : b`: o teste primeiro (d0 nao esta vivo), depois um ramo que termina em d0. */
function emitSelect(ctx: EmitterContext, plan: Extract<LanePlan, { kind: "select" }>, symtab: Symtab): void {
  const id = ctx.ifLabelCounter++;
  const elseLabel = `.L_f64_select_else_${id}`;
  const doneLabel = `.L_f64_select_done_${id}`;
  const compare = planRoot(ctx, plan.condition, symtab);
  if (compare !== null && compare.kind === "compare") {
    emitBinaryOperands(ctx, compare.left, compare.right, symtab);
    const flag = ctx.asm.temp();
    ctx.asm.f64Compare(flag, compare.op);
    ctx.asm.jumpIfZero(flag, elseLabel);
    ctx.asm.releaseTemp(flag);
  } else {
    const value = ctx.emitExpr(plan.condition, symtab);
    const flag = emitTruthyFlag(ctx, plan.condition, symtab, value);
    ctx.asm.jumpIfZero(flag, elseLabel);
    if (flag !== value) ctx.asm.releaseTemp(flag);
    ctx.asm.releaseTemp(value);
  }
  emitPlan(ctx, plan.consequent, symtab);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(elseLabel);
  emitPlan(ctx, plan.alternate, symtab);
  ctx.asm.emitLabel(doneLabel);
}

/** d0 = esquerdo, d1 = direito. Um operando constante dispensa a pilha. */
function emitBinaryOperands(ctx: EmitterContext, left: LanePlan, right: LanePlan, symtab: Symtab): void {
  if (right.kind === "const") {
    emitPlan(ctx, left, symtab);
    ctx.asm.f64LoadStatic(staticNumberLabel(ctx, right.value), NUMBER_PAYLOAD_OFFSET, 1);
    return;
  }
  if (left.kind === "const") {
    emitPlan(ctx, right, symtab);
    ctx.asm.f64Move01();
    ctx.asm.f64LoadStatic(staticNumberLabel(ctx, left.value), NUMBER_PAYLOAD_OFFSET, 0);
    return;
  }
  emitPlan(ctx, left, symtab);
  ctx.asm.f64Push();
  emitPlan(ctx, right, symtab);
  ctx.asm.f64Move01();
  ctx.asm.f64Pop(0);
}

/**
 * Emite a expressao inteira na lane de double e devolve o registrador do Value (resultado
 * boxeado uma vez, ou booleano), ou null quando a expressao nao entra na lane.
 */
function emitCompareFlag(ctx: EmitterContext, root: Extract<RootPlan, { kind: "compare" }>, symtab: Symtab): string {
  ctx.runtimeNumberHelpersUsed = true;
  emitBinaryOperands(ctx, root.left, root.right, symtab);
  const flag = ctx.asm.temp();
  ctx.asm.f64Compare(flag, root.op);
  return flag;
}
/** A comparison that the lane takes, as 1 or 0 for a jump. */
export function tryEmitNumberLaneFlag(ctx: EmitterContext, node: IRNode, symtab: Symtab): string | null {
  if (!numberLaneEnabled() || ctx.rawLaneActive || !ctx.asm.hasF64Lane || ctx.asm.wordSize !== 8) return null;
  const root = planRoot(ctx, node, symtab);
  return root === null || root.kind !== "compare" ? null : emitCompareFlag(ctx, root, symtab);
}

export function tryEmitNumberLane(ctx: EmitterContext, node: IRNode, symtab: Symtab): string | null {
  if (!numberLaneEnabled() || ctx.rawLaneActive || !ctx.asm.hasF64Lane || ctx.asm.wordSize !== 8) return null;
  const root = planRoot(ctx, node, symtab);
  if (root === null) return null;
  if (root.kind === "compare") {
    const out = emitCompareFlag(ctx, root, symtab);
    ctx.asm.boxBoolValue(out, out);
    return out;
  }
  ctx.runtimeNumberHelpersUsed = true;
  emitPlan(ctx, root.plan, symtab);
  callRuntime(ctx, "ntsc_number_from_f64", []);
  const out = ctx.asm.temp();
  if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
  return out;
}
