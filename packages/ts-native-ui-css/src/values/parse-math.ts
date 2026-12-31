import type { ParsedLengthValue, ParsedNumberValue } from "../types";
import { isAlpha, isDigit, isWhitespace } from "../utils/char";
import { lower, startsWithIgnoreCase, trim } from "../utils/string";
import { len, num } from "./factories";
import { viewportUnit } from "./viewport-unit";

// Funcoes matematicas de CSS Values 4 (`calc()`, `min()`, `max()`, `clamp()`, `round()`, `abs()`).
//
// O texto e compilado UMA vez, no parse da folha, para um programa pos-fixo em um array
// plano de numeros (sem array de objetos-no: a forma fixa que o compilador nativo exige).
// O valor que sai e um `ParsedLengthValue` de forma fixa com unidade sentinela "calc" e
// `value` = indice do programa no registro deste modulo, internado pelo texto (parsear a
// mesma folha de novo nao faz o registro crescer). Quando todos os operandos sao absolutos
// (px/pt/in/cm/mm/q/pc/numero) a conta e feita no parse e sai um `px` comum.
//
// Layout do programa: [tipoDoResultado, temRelativo, temPorcentagem, op0, arg0, op1, arg1...]
//   tipoDoResultado: 0 numero, 1 dimensao (comprimento ou porcentagem).
// Operacoes (op, arg):
const MATH_PUSH_NUMBER = 1;
const MATH_PUSH_PX = 2;
const MATH_PUSH_PERCENT = 3;
const MATH_PUSH_EM = 4;
const MATH_PUSH_REM = 5;
const MATH_PUSH_VW = 6;
const MATH_PUSH_VH = 7;
const MATH_PUSH_VMIN = 8;
const MATH_PUSH_VMAX = 9;
const MATH_ADD = 10;
const MATH_SUB = 11;
const MATH_MUL = 12;
const MATH_DIV = 13;
const MATH_MIN = 14;
const MATH_MAX = 15;
const MATH_CLAMP = 16;
const MATH_PUSH_CH = 17;
const MATH_PUSH_LH = 18;
// arg: 0 para o mais perto (no meio, para cima), 1 para cima, 2 para baixo, 3 para o zero.
export const MATH_ROUND = 19;
export const MATH_ABS = 20;
const MATH_PUSH_EX = 21;
const MATH_HEADER = 3;
const MATH_MAX_DEPTH = 32;

const mathProgramTexts: string[] = [];
const mathPrograms: number[][] = [];

interface MathState {
  text: string;
  pos: number;
  code: number[];
  failed: boolean;
  relative: boolean;
  percent: boolean;
  // Inside a function of angles, where an angle is a number in radians.
  angles: boolean;
}

// Tipos de operando: 0 numero, 1 dimensao.
function mathFail(state: MathState): number {
  state.failed = true;
  return -1;
}

function mathSkipWs(state: MathState): void {
  while (state.pos < state.text.length && isWhitespace(state.text.charCodeAt(state.pos))) state.pos += 1;
}

function mathEmit(state: MathState, op: number, arg: number): void {
  state.code.push(op);
  state.code.push(arg);
}

// Comeca pelo nome de uma funcao matematica (sem diferenciar caixa)?
export function isMathFunctionText(raw: string): boolean {
  const text = trim(raw);
  if (text.length < 5 || text.charCodeAt(text.length - 1) !== 41) return false;
  return mathFunctionAt(text, 0) >= 0;
}

// O texto (ja em minusculas ou nao) COMECA por uma funcao matematica? Serve para reconhecer
// o valor que nao fechou e caiu em palavra-chave.
export function startsWithMathFunction(text: string): boolean {
  return mathFunctionAt(text, 0) >= 0;
}

// A funcao que comeca em `at`: o lugar dela na lista, ou -1.
const mathFunctions: string[] = ["calc(", "min(", "max(", "clamp(", "round(", "abs(", "sqrt(", "pow(", "sin(", "cos(", "tan("];
const FN_CALC = 0, FN_CLAMP = 3, FN_ROUND = 4, FN_ABS = 5, FN_SQRT = 6, FN_POW = 7, FN_SIN = 8;
// The units of an angle, and what each is in radians.
const angleUnits: string[] = ["deg", "rad", "grad", "turn"], radians: number[] = [Math.PI / 180, 1, Math.PI / 200, Math.PI * 2];
const mathFunctionCodes: number[] = [0, MATH_MIN, MATH_MAX, MATH_CLAMP, MATH_ROUND, MATH_ABS];
function mathFunctionAt(text: string, at: number): number {
  for (let i = 0; i < mathFunctions.length; i++) if (startsWithIgnoreCase(text, at, mathFunctions[i]!)) return i;
  return -1;
}

// O modo de `round()`, quando a funcao comeca por ele.
const roundingModes: string[] = ["nearest", "up", "down", "to-zero"];
function mathRounding(state: MathState): number {
  const comma = state.text.indexOf(",", state.pos), mode = comma < 0 ? -1 : roundingModes.indexOf(lower(trim(state.text.slice(state.pos, comma))));
  if (mode < 0) return 0;
  state.pos = comma + 1;
  return mode;
}

// O multiplo de `step` que o modo escolhe.
export function roundTo(value: number, step: number, mode: number): number {
  const size = step < 0 ? -step : step;
  if (size === 0) return 0;
  const low = Math.floor(value / size) * size;
  if (low === value) return value;
  const high = low + size;
  if (mode === 1 || (mode === 3 && value < 0) || (mode === 0 && high - value <= value - low)) return high;
  return low;
}

// As unidades: das absolutas, por quanto se multiplica e divide para dar px; das outras, a operacao que empilha.
const mathUnits: string[] = ["px", "pt", "in", "cm", "mm", "q", "pc", "%", "em", "rem", "vw", "vh", "vmin", "vmax", "ch", "lh", "ex"];
const mathUnitTimes: number[] = [1, 4, 96, 96, 96, 96, 16], mathUnitOver: number[] = [1, 3, 1, 2.54, 25.4, 101.6, 1];
const mathUnitCodes: number[] = [MATH_PUSH_PERCENT, MATH_PUSH_EM, MATH_PUSH_REM, MATH_PUSH_VW, MATH_PUSH_VH, MATH_PUSH_VMIN, MATH_PUSH_VMAX, MATH_PUSH_CH, MATH_PUSH_LH, MATH_PUSH_EX];

// Valor numerico com unidade opcional. Devolve o tipo (0 numero, 1 dimensao) e empilha.
function mathParseLeaf(state: MathState): number {
  const text = state.text;
  const start = state.pos;
  let i = start;
  if (i < text.length && (text.charCodeAt(i) === 43 || text.charCodeAt(i) === 45)) i += 1;
  let digits = 0;
  while (i < text.length && isDigit(text.charCodeAt(i))) {
    i += 1;
    digits += 1;
  }
  if (i < text.length && text.charCodeAt(i) === 46) {
    i += 1;
    while (i < text.length && isDigit(text.charCodeAt(i))) {
      i += 1;
      digits += 1;
    }
  }
  if (digits === 0) return mathFail(state);
  const numberText = text.slice(start, i);
  const value = mathReadNumber(numberText);
  const unitStart = i;
  while (i < text.length && (isAlpha(text.charCodeAt(i)) || text.charCodeAt(i) === 37)) i += 1;
  const unit = viewportUnit(lower(text.slice(unitStart, i)));
  state.pos = i;
  if (unit.length === 0) {
    mathEmit(state, MATH_PUSH_NUMBER, value);
    return 0;
  }
  const angle = state.angles ? angleUnits.indexOf(unit) : -1;
  if (angle >= 0) {
    mathEmit(state, MATH_PUSH_NUMBER, value * radians[angle]!);
    return 0;
  }
  const kind = mathUnits.indexOf(unit);
  if (kind < 0) return mathFail(state);
  if (kind < mathUnitTimes.length) {
    mathEmit(state, MATH_PUSH_PX, value * mathUnitTimes[kind]! / mathUnitOver[kind]!);
    return 1;
  }
  const op = mathUnitCodes[kind - mathUnitTimes.length]!;
  if (op === MATH_PUSH_PERCENT) state.percent = true;
  state.relative = true;
  mathEmit(state, op, value);
  return 1;
}

function mathReadNumber(text: string): number {
  let i = 0;
  let sign = 1;
  if (text.charCodeAt(0) === 45) {
    sign = -1;
    i = 1;
  } else if (text.charCodeAt(0) === 43) i = 1;
  let whole = 0;
  while (i < text.length && isDigit(text.charCodeAt(i))) {
    whole = whole * 10 + (text.charCodeAt(i) - 48);
    i += 1;
  }
  if (i < text.length && text.charCodeAt(i) === 46) {
    i += 1;
    let scale = 0.1;
    while (i < text.length && isDigit(text.charCodeAt(i))) {
      whole = whole + (text.charCodeAt(i) - 48) * scale;
      scale = scale * 0.1;
      i += 1;
    }
  }
  return sign * whole;
}

// `sqrt()`, `pow()` and the trigonometric ones take numbers, that have no unit that depends on the screen: they are worked out here, and the
// program only has the result.
function mathParseNumberFunction(state: MathState, kind: number, depth: number): number {
  state.pos += mathFunctions[kind]!.length;
  const around = state.angles;
  state.angles = kind >= FN_SIN;
  const values: number[] = [];
  while (true) {
    const from = state.code.length, argument = mathParseSum(state, depth + 1);
    if (argument !== 0) return mathFail(state);
    const program: number[] = [0, 0, 0];
    for (let i = from; i < state.code.length; i++) program.push(state.code[i]!);
    while (state.code.length > from) state.code.pop();
    values.push(runMathProgram(program, emptyContext));
    mathSkipWs(state);
    const next = state.pos < state.text.length ? state.text.charCodeAt(state.pos) : 0;
    state.pos += 1;
    if (next === 41) break;
    if (next !== 44) return mathFail(state);
  }
  state.angles = around;
  if (values.length !== (kind === FN_POW ? 2 : 1)) return mathFail(state);
  const value = values[0]!;
  const out = kind === FN_SQRT ? Math.sqrt(value) : kind === FN_POW ? Math.pow(value, values[1]!) : kind === FN_SIN ? Math.sin(value) : kind === FN_SIN + 1 ? Math.cos(value) : Math.tan(value);
  // Not a number, as of the root of a negative one: the declaration is not one.
  if (out - out !== 0) return mathFail(state);
  mathEmit(state, MATH_PUSH_NUMBER, out);
  return 0;
}

// <fator> := numero[unidade] | ( <soma> ) | calc( <soma> ) | min( ... ) | max( ... ) | clamp( ... ) | round( ... ) | abs( ... )
function mathParseFactor(state: MathState, depth: number): number {
  if (depth > MATH_MAX_DEPTH) return mathFail(state);
  mathSkipWs(state);
  if (state.pos >= state.text.length) return mathFail(state);
  const code = state.text.charCodeAt(state.pos);
  if (code === 40) {
    state.pos += 1;
    const inner = mathParseSum(state, depth + 1);
    if (inner < 0) return inner;
    mathSkipWs(state);
    if (state.pos >= state.text.length || state.text.charCodeAt(state.pos) !== 41) return mathFail(state);
    state.pos += 1;
    return inner;
  }
  const kind = mathFunctionAt(state.text, state.pos);
  if (kind >= FN_SQRT) return mathParseNumberFunction(state, kind, depth);
  if (kind >= 0) {
    state.pos += mathFunctions[kind]!.length;
    const rounding = kind === FN_ROUND ? mathRounding(state) : 0;
    let argCount = 0;
    let argType = -1;
    while (true) {
      const argument = mathParseSum(state, depth + 1);
      if (argument < 0) return argument;
      if (argType >= 0 && argument !== argType) return mathFail(state);
      argType = argument;
      argCount += 1;
      mathSkipWs(state);
      const next = state.pos < state.text.length ? state.text.charCodeAt(state.pos) : 0;
      state.pos += 1;
      if (next === 41) break;
      if (next !== 44) return mathFail(state);
    }
    // Sem passo, `round()` e de um numero ao inteiro.
    if (kind === FN_ROUND && argCount === 1 && argType === 0) {
      mathEmit(state, MATH_PUSH_NUMBER, 1);
      argCount = 2;
    }
    const wanted = kind === FN_CLAMP ? 3 : kind === FN_ROUND ? 2 : kind === FN_CALC || kind === FN_ABS ? 1 : argCount;
    if (argCount !== wanted) return mathFail(state);
    if (kind !== FN_CALC) mathEmit(state, mathFunctionCodes[kind]!, kind === FN_ROUND ? rounding : kind === FN_ABS ? 0 : argCount);
    return argType;
  }
  return mathParseLeaf(state);
}

// <produto> := <fator> (('*' | '/') <fator>)*
function mathParseProduct(state: MathState, depth: number): number {
  let left = mathParseFactor(state, depth);
  if (left < 0) return left;
  while (true) {
    mathSkipWs(state);
    if (state.pos >= state.text.length) return left;
    const op = state.text.charCodeAt(state.pos);
    if (op !== 42 && op !== 47) return left;
    state.pos += 1;
    const right = mathParseFactor(state, depth);
    if (right < 0) return right;
    if (op === 42) {
      // um dos lados tem de ser numero
      if (left === 1 && right === 1) return mathFail(state);
      mathEmit(state, MATH_MUL, 0);
      left = left === 1 || right === 1 ? 1 : 0;
    } else {
      // o divisor tem de ser numero
      if (right !== 0) return mathFail(state);
      mathEmit(state, MATH_DIV, 0);
    }
  }
}

// <soma> := <produto> (('+' | '-') <produto>)*  — o operador exige espaco dos dois lados.
function mathParseSum(state: MathState, depth: number): number {
  let left = mathParseProduct(state, depth);
  if (left < 0) return left;
  while (true) {
    mathSkipWs(state);
    if (state.pos >= state.text.length) return left;
    const op = state.text.charCodeAt(state.pos);
    if (op !== 43 && op !== 45) return left;
    if (state.pos === 0 || !isWhitespace(state.text.charCodeAt(state.pos - 1))) return mathFail(state);
    if (state.pos + 1 >= state.text.length || !isWhitespace(state.text.charCodeAt(state.pos + 1))) return mathFail(state);
    state.pos += 1;
    const right = mathParseProduct(state, depth);
    if (right < 0) return right;
    if (right !== left) return mathFail(state);
    mathEmit(state, op === 43 ? MATH_ADD : MATH_SUB, 0);
  }
}

// Compila o texto de uma funcao matematica inteira. null = invalida.
function compileMath(raw: string): number[] | null {
  const text = trim(raw);
  if (!isMathFunctionText(text)) return null;
  const state: MathState = { text, pos: 0, code: [], failed: false, relative: false, percent: false, angles: false };
  const type = mathParseFactor(state, 0);
  if (type < 0 || state.failed) return null;
  mathSkipWs(state);
  if (state.pos !== text.length) return null;
  const program: number[] = [type, state.relative ? 1 : 0, state.percent ? 1 : 0];
  let i = 0;
  while (i < state.code.length) {
    program.push(state.code[i] ?? 0);
    i += 1;
  }
  return program;
}

export interface MathContext {
  basis: number;
  fontSize: number;
  rootFontSize: number;
  viewportWidth: number;
  viewportHeight: number;
  zeroWidth: number;
  lineHeight: number;
  xHeight: number;
}

// Avalia o programa. Pilha local pequena; so roda no caminho do layout quando ha relativo.
function runMathProgram(program: number[], ctx: MathContext): number {
  const stack: number[] = [];
  let i = MATH_HEADER;
  while (i + 1 < program.length) {
    const op = program[i] ?? 0;
    const arg = program[i + 1] ?? 0;
    i += 2;
    if (op === MATH_PUSH_NUMBER || op === MATH_PUSH_PX) stack.push(arg);
    else if (op === MATH_PUSH_PERCENT) stack.push((ctx.basis * arg) / 100);
    else if (op === MATH_PUSH_EM) stack.push(ctx.fontSize * arg);
    else if (op === MATH_PUSH_REM) stack.push(ctx.rootFontSize * arg);
    else if (op === MATH_PUSH_VW) stack.push((ctx.viewportWidth * arg) / 100);
    else if (op === MATH_PUSH_VH) stack.push((ctx.viewportHeight * arg) / 100);
    else if (op === MATH_PUSH_VMIN) stack.push(((ctx.viewportWidth < ctx.viewportHeight ? ctx.viewportWidth : ctx.viewportHeight) * arg) / 100);
    else if (op === MATH_PUSH_VMAX) stack.push(((ctx.viewportWidth > ctx.viewportHeight ? ctx.viewportWidth : ctx.viewportHeight) * arg) / 100);
    else if (op === MATH_PUSH_CH) stack.push(ctx.zeroWidth * arg);
    else if (op === MATH_PUSH_LH) stack.push(ctx.lineHeight * arg);
    else if (op === MATH_PUSH_EX) stack.push(ctx.xHeight * arg);
    else if (op >= MATH_ADD && op <= MATH_DIV) {
      const right = stack.pop() ?? 0;
      const left = stack.pop() ?? 0;
      if (op === MATH_ADD) stack.push(left + right);
      else if (op === MATH_SUB) stack.push(left - right);
      else if (op === MATH_MUL) stack.push(left * right);
      else stack.push(right === 0 ? 0 : left / right);
    } else if (op === MATH_MIN || op === MATH_MAX) {
      let best = stack.pop() ?? 0;
      let k = 1;
      while (k < arg) {
        const other = stack.pop() ?? 0;
        if (op === MATH_MIN) {
          if (other < best) best = other;
        } else if (other > best) best = other;
        k += 1;
      }
      stack.push(best);
    } else if (op === MATH_CLAMP) {
      const high = stack.pop() ?? 0;
      const value = stack.pop() ?? 0;
      const low = stack.pop() ?? 0;
      // clamp(MIN, VAL, MAX) = max(MIN, min(VAL, MAX))
      const capped = value < high ? value : high;
      stack.push(low > capped ? low : capped);
    } else if (op === MATH_ROUND) {
      const step = stack.pop() ?? 0;
      stack.push(roundTo(stack.pop() ?? 0, step, arg));
    } else if (op === MATH_ABS) stack.push(Math.abs(stack.pop() ?? 0));
  }
  return stack.pop() ?? 0;
}

// O lugar do programa na tabela deste processo. Quem guarda um valor lido por outro processo (a folha pronta) guarda o texto e o
// programa, nunca o lugar.
export function internMathProgram(raw: string, program: number[]): number {
  const text = trim(raw);
  let i = 0;
  while (i < mathProgramTexts.length) {
    if (mathProgramTexts[i] === text) return i;
    i += 1;
  }
  mathProgramTexts.push(text);
  mathPrograms.push(program);
  return mathPrograms.length - 1;
}

const emptyContext: MathContext = { basis: 0, fontSize: 0, rootFontSize: 0, viewportWidth: 0, viewportHeight: 0, zeroWidth: 0, lineHeight: 0, xHeight: 0 };

// Funcao matematica com resultado DIMENSAO (comprimento/porcentagem). null = invalida ou de
// outro tipo. Absoluta: devolve `px` direto; senao, o valor sentinela `calc`.
export function parseMathLength(raw: string): ParsedLengthValue | null {
  const program = compileMath(raw);
  if (program === null || program[0] !== 1) return null;
  if (program[1] === 0) return len(runMathProgram(program, emptyContext), "px");
  return len(internMathProgram(raw, program), "calc");
}

// Funcao matematica com resultado NUMERO puro (opacity, flex-grow, z-index...).
export function parseMathNumber(raw: string): ParsedNumberValue | null {
  const program = compileMath(raw);
  if (program === null || program[0] !== 0) return null;
  return num(runMathProgram(program, emptyContext));
}

function programAt(index: number): number[] {
  return mathPrograms[index] ?? [1, 0, 0];
}

// `index` e o `value` de um comprimento de unidade "calc". Contexto: o eixo da porcentagem
// (`basis`), o font-size do elemento e o raiz, e a viewport.
export function evaluateMathValue(
  index: number,
  basis: number,
  fontSize: number,
  rootFontSize: number,
  viewportWidth: number,
  viewportHeight: number,
  // A largura do `0` da fonte (`ch`).
  zeroWidth: number,
  lineHeight: number,
  // The height of the `x` (`ex`).
  xHeight: number,
): number {
  const ctx: MathContext = { basis, fontSize, rootFontSize, viewportWidth, viewportHeight, zeroWidth, lineHeight, xHeight };
  return runMathProgram(programAt(index), ctx);
}

export function mathProgramHasPercent(index: number): boolean {
  return programAt(index)[2] === 1;
}

// O programa (cabeçalho de 3 números e pares operação/argumento), para quem o traduz para outra representação.
export function mathProgramCode(index: number): number[] {
  return programAt(index);
}

export function mathProgramText(index: number): string {
  return mathProgramTexts[index] ?? "";
}
