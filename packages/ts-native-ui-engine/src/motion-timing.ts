// CSS Easing 1 (funcoes de easing) e CSS Animations 1 §4 (modelo de tempo: atraso, iteracoes, direcao,
// preenchimento). Puro: sem estilo, sem elemento, sem relogio global. O motor (`motion.ts`) chama estas
// funcoes com o tempo decorrido; os testes (`motion-timing.test.ts`) as exercitam sozinhas.
//
// Convencoes: tempo em milissegundos; contagem de iteracoes `-1` = `infinite`; direcao 0 normal, 1 reverse,
// 2 alternate, 3 alternate-reverse; preenchimento 0 none, 1 forwards, 2 backwards, 3 both.

export interface NtuiWebMotionEasing {
  // 0 linear, 1 cubic-bezier, 2 steps, 3 linear() por pontos
  kind: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  steps: number;
  // 0 jump-start, 1 jump-end, 2 jump-none, 3 jump-both
  jump: number;
  // kind 3: pares (entrada, saida) em ordem crescente de entrada
  pointsX: number[];
  pointsY: number[];
}

function ntuiWebMotionNewEasing(kind: number): NtuiWebMotionEasing {
  return { kind, x1: 0, y1: 0, x2: 1, y2: 1, steps: 1, jump: 1, pointsX: [], pointsY: [] };
}

function ntuiWebMotionBezier(x1: number, y1: number, x2: number, y2: number): NtuiWebMotionEasing {
  const easing = ntuiWebMotionNewEasing(1);
  easing.x1 = x1;
  easing.y1 = y1;
  easing.x2 = x2;
  easing.y2 = y2;
  return easing;
}

function ntuiWebMotionSteps(count: number, jump: number): NtuiWebMotionEasing {
  const easing = ntuiWebMotionNewEasing(2);
  easing.steps = count;
  easing.jump = jump;
  return easing;
}

const ntuiWebMotionEasingLinear: NtuiWebMotionEasing = ntuiWebMotionNewEasing(0);
const ntuiWebMotionEasingEase: NtuiWebMotionEasing = ntuiWebMotionBezier(0.25, 0.1, 0.25, 1);

function ntuiWebMotionIsSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

function ntuiWebMotionTrim(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && ntuiWebMotionIsSpace(text.charCodeAt(start))) start += 1;
  while (end > start && ntuiWebMotionIsSpace(text.charCodeAt(end - 1))) end -= 1;
  return text.slice(start, end);
}

// Numero decimal puro ("0.25", "-1", ".5", "1e-3" nao); NaN quando nao e numero.
export function ntuiWebMotionParseNumber(text: string): number {
  const source = ntuiWebMotionTrim(text);
  if (source.length === 0) return Number.NaN;
  let i = 0;
  let negative = false;
  const first = source.charCodeAt(0);
  if (first === 43 || first === 45) {
    negative = first === 45;
    i = 1;
  }
  let whole = 0;
  let digits = 0;
  while (i < source.length) {
    const code = source.charCodeAt(i);
    if (code < 48 || code > 57) break;
    whole = whole * 10 + (code - 48);
    digits += 1;
    i += 1;
  }
  let fraction = 0;
  if (i < source.length && source.charCodeAt(i) === 46) {
    i += 1;
    let scale = 0.1;
    while (i < source.length) {
      const code = source.charCodeAt(i);
      if (code < 48 || code > 57) break;
      fraction += (code - 48) * scale;
      scale = scale / 10;
      digits += 1;
      i += 1;
    }
  }
  if (digits === 0 || i !== source.length) return Number.NaN;
  const value = whole + fraction;
  return negative ? -value : value;
}

// "0.3s" | "300ms" | "0" -> milissegundos; NaN quando nao e tempo.
export function ntuiWebMotionParseTime(text: string): number {
  const source = ntuiWebMotionTrim(text).toLowerCase();
  if (source.length === 0) return Number.NaN;
  if (source.length > 2 && source.slice(source.length - 2) === "ms") return ntuiWebMotionParseNumber(source.slice(0, source.length - 2));
  if (source.length > 1 && source.charCodeAt(source.length - 1) === 115) return ntuiWebMotionParseNumber(source.slice(0, source.length - 1)) * 1000;
  return Number.NaN;
}

// Divide em virgulas no nivel de cima (fora de parenteses).
export function ntuiWebMotionSplitList(source: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < source.length) {
    const code = source.charCodeAt(i);
    if (code === 40) depth += 1;
    else if (code === 41 && depth > 0) depth -= 1;
    else if (code === 44 && depth === 0) {
      out.push(ntuiWebMotionTrim(source.slice(start, i)));
      start = i + 1;
    }
    i += 1;
  }
  out.push(ntuiWebMotionTrim(source.slice(start)));
  return out;
}

function ntuiWebMotionParseLinearFunction(inner: string): NtuiWebMotionEasing | undefined {
  const parts = ntuiWebMotionSplitList(inner);
  const xs: number[] = [];
  const ys: number[] = [];
  // posicao explicita (0..1) ou NaN quando falta
  const positions: number[] = [];
  let index = 0;
  while (index < parts.length) {
    const tokens = ntuiWebMotionTrim(parts[index] ?? "").split(" ");
    let output = Number.NaN;
    let first = Number.NaN;
    let second = Number.NaN;
    let seen = 0;
    let t = 0;
    while (t < tokens.length) {
      const token = tokens[t] ?? "";
      t += 1;
      if (token.length === 0) continue;
      if (token.charCodeAt(token.length - 1) === 37) {
        const percent = ntuiWebMotionParseNumber(token.slice(0, token.length - 1)) / 100;
        if (Number.isNaN(percent)) return undefined;
        if (Number.isNaN(first)) first = percent;
        else if (Number.isNaN(second)) second = percent;
        else return undefined;
      } else {
        const number = ntuiWebMotionParseNumber(token);
        if (Number.isNaN(number) || seen > 0) return undefined;
        output = number;
        seen += 1;
      }
    }
    if (Number.isNaN(output)) return undefined;
    xs.push(first);
    ys.push(output);
    positions.push(first);
    if (!Number.isNaN(second)) {
      xs.push(second);
      ys.push(output);
      positions.push(second);
    }
    index += 1;
  }
  if (ys.length < 2) return undefined;
  // posicao do primeiro e do ultimo: 0% e 100% quando faltam; monotonia: nunca menor que o maior anterior
  if (Number.isNaN(xs[0] ?? Number.NaN)) xs[0] = 0;
  if (Number.isNaN(xs[xs.length - 1] ?? Number.NaN)) xs[xs.length - 1] = Math.max(1, xs[xs.length - 2] ?? 1);
  let highest = xs[0] ?? 0;
  let i = 1;
  while (i < xs.length) {
    const x = xs[i] ?? Number.NaN;
    if (!Number.isNaN(x)) {
      if (x < highest) xs[i] = highest;
      highest = xs[i] ?? highest;
    }
    i += 1;
  }
  // lacunas: distribui igualmente entre as posicoes conhecidas vizinhas
  i = 1;
  while (i < xs.length - 1) {
    if (Number.isNaN(xs[i] ?? Number.NaN)) {
      let end = i;
      while (Number.isNaN(xs[end] ?? Number.NaN)) end += 1;
      const lo = xs[i - 1] ?? 0;
      const hi = xs[end] ?? 1;
      let k = i;
      while (k < end) {
        xs[k] = lo + ((hi - lo) * (k - i + 1)) / (end - i + 1);
        k += 1;
      }
      i = end;
    }
    i += 1;
  }
  const easing = ntuiWebMotionNewEasing(3);
  easing.pointsX = xs;
  easing.pointsY = ys;
  return easing;
}

const ntuiWebMotionEasingCacheKeys: string[] = [];
const ntuiWebMotionEasingCacheValues: NtuiWebMotionEasing[] = [];

function ntuiWebMotionParseEasingUncached(spec: string): NtuiWebMotionEasing | undefined {
  const text = ntuiWebMotionTrim(spec).toLowerCase();
  if (text === "linear") return ntuiWebMotionEasingLinear;
  if (text === "ease") return ntuiWebMotionEasingEase;
  if (text === "ease-in") return ntuiWebMotionBezier(0.42, 0, 1, 1);
  if (text === "ease-out") return ntuiWebMotionBezier(0, 0, 0.58, 1);
  if (text === "ease-in-out") return ntuiWebMotionBezier(0.42, 0, 0.58, 1);
  if (text === "step-start") return ntuiWebMotionSteps(1, 0);
  if (text === "step-end") return ntuiWebMotionSteps(1, 1);
  const open = text.indexOf("(");
  if (open < 0 || text.charCodeAt(text.length - 1) !== 41) return undefined;
  const name = text.slice(0, open);
  const inner = text.slice(open + 1, text.length - 1);
  const args = ntuiWebMotionSplitList(inner);
  if (name === "cubic-bezier") {
    if (args.length !== 4) return undefined;
    const x1 = ntuiWebMotionParseNumber(args[0] ?? "");
    const y1 = ntuiWebMotionParseNumber(args[1] ?? "");
    const x2 = ntuiWebMotionParseNumber(args[2] ?? "");
    const y2 = ntuiWebMotionParseNumber(args[3] ?? "");
    if (Number.isNaN(x1) || Number.isNaN(y1) || Number.isNaN(x2) || Number.isNaN(y2)) return undefined;
    // x fora de [0, 1] torna a funcao invalida (Easing 1 §2.2)
    if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) return undefined;
    return ntuiWebMotionBezier(x1, y1, x2, y2);
  }
  if (name === "steps") {
    if (args.length < 1 || args.length > 2) return undefined;
    const count = ntuiWebMotionParseNumber(args[0] ?? "");
    if (Number.isNaN(count) || count !== Math.floor(count) || count < 1) return undefined;
    let jump = 1;
    if (args.length === 2) {
      const word = args[1] ?? "";
      if (word === "jump-start" || word === "start") jump = 0;
      else if (word === "jump-end" || word === "end") jump = 1;
      else if (word === "jump-none") jump = 2;
      else if (word === "jump-both") jump = 3;
      else return undefined;
    }
    // jump-none exige pelo menos 2 degraus
    if (jump === 2 && count < 2) return undefined;
    return ntuiWebMotionSteps(count, jump);
  }
  if (name === "linear") return ntuiWebMotionParseLinearFunction(inner);
  return undefined;
}

// Funcao de easing de um texto CSS. Texto invalido devolve `undefined` (quem chama usa o padrao `ease`).
export function ntuiWebMotionParseEasing(spec: string): NtuiWebMotionEasing | undefined {
  let i = 0;
  while (i < ntuiWebMotionEasingCacheKeys.length) {
    if (ntuiWebMotionEasingCacheKeys[i] === spec) return ntuiWebMotionEasingCacheValues[i];
    i += 1;
  }
  const parsed = ntuiWebMotionParseEasingUncached(spec);
  if (parsed !== undefined && ntuiWebMotionEasingCacheKeys.length < 256) {
    ntuiWebMotionEasingCacheKeys.push(spec);
    ntuiWebMotionEasingCacheValues.push(parsed);
  }
  return parsed;
}

function ntuiWebMotionBezierX(t: number, x1: number, x2: number): number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  return ((ax * t + bx) * t + cx) * t;
}

function ntuiWebMotionBezierY(t: number, y1: number, y2: number): number {
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  return ((ay * t + by) * t + cy) * t;
}

function ntuiWebMotionBezierSolve(x: number, x1: number, y1: number, x2: number, y2: number): number {
  if (x <= 0) {
    // fora do dominio: extrapola pela tangente inicial (como o Chrome)
    if (x1 > 0) return (y1 / x1) * x;
    if (y1 === 0 && x2 > 0) return (y2 / x2) * x;
    return 0;
  }
  if (x >= 1) {
    if (x2 < 1) return 1 + ((y2 - 1) / (x2 - 1)) * (x - 1);
    if (y2 === 1 && x1 < 1) return 1 + ((y1 - 1) / (x1 - 1)) * (x - 1);
    return 1;
  }
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  // Newton com 8 passos
  let t = x;
  let i = 0;
  while (i < 8) {
    const error = ((ax * t + bx) * t + cx) * t - x;
    if (Math.abs(error) < 1e-7) return ntuiWebMotionBezierY(t, y1, y2);
    const derivative = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(derivative) < 1e-6) break;
    t -= error / derivative;
    i += 1;
  }
  // bissecao
  let lo = 0;
  let hi = 1;
  t = x;
  while (i < 60) {
    const current = ntuiWebMotionBezierX(t, x1, x2);
    if (Math.abs(current - x) < 1e-7) break;
    if (x > current) lo = t;
    else hi = t;
    t = (hi - lo) / 2 + lo;
    i += 1;
  }
  return ntuiWebMotionBezierY(t, y1, y2);
}

// Progresso de saida do easing para o de entrada `x` (em [0, 1] nas animacoes; `y` pode passar de [0, 1]).
export function ntuiWebMotionEase(easing: NtuiWebMotionEasing, x: number): number {
  if (easing.kind === 0) return x;
  if (easing.kind === 1) return ntuiWebMotionBezierSolve(x, easing.x1, easing.y1, easing.x2, easing.y2);
  if (easing.kind === 2) {
    const n = easing.steps;
    let step = Math.floor(x * n);
    if (easing.jump === 0 || easing.jump === 3) step += 1;
    let jumps = n;
    if (easing.jump === 2) jumps = n - 1;
    else if (easing.jump === 3) jumps = n + 1;
    if (x >= 0 && step < 0) step = 0;
    if (x <= 1 && step > jumps) step = jumps;
    return step / jumps;
  }
  const xs = easing.pointsX;
  const ys = easing.pointsY;
  const count = ys.length;
  if (count === 0) return x;
  if (x <= (xs[0] ?? 0)) return ys[0] ?? 0;
  if (x >= (xs[count - 1] ?? 1)) return ys[count - 1] ?? 1;
  let i = 1;
  while (i < count) {
    const x1 = xs[i] ?? 1;
    if (x < x1) {
      const x0 = xs[i - 1] ?? 0;
      if (x1 === x0) return ys[i] ?? 1;
      const local = (x - x0) / (x1 - x0);
      const y0 = ys[i - 1] ?? 0;
      return y0 + ((ys[i] ?? 1) - y0) * local;
    }
    i += 1;
  }
  return ys[count - 1] ?? 1;
}

// Easing de um texto, com `ease` quando o texto e invalido; aplicado ao progresso.
export function ntuiWebMotionEaseText(spec: string, x: number): number {
  const easing = ntuiWebMotionParseEasing(spec);
  return ntuiWebMotionEase(easing === undefined ? ntuiWebMotionEasingEase : easing, x);
}

// ---- modelo de tempo ---------------------------------------------------------------------------------

export const NTUI_WEB_MOTION_PHASE_BEFORE = 0;
export const NTUI_WEB_MOTION_PHASE_ACTIVE = 1;
export const NTUI_WEB_MOTION_PHASE_AFTER = 2;

// Saida de `ntuiWebMotionSample`: [fase, iteracao corrente, progresso dirigido (-1 = sem efeito)].
// Literal de proposito: escrita em array literal e confiavel neste codegen.
export const ntuiWebMotionSampleOut: number[] = [0, 0, -1];

// Amostra o modelo de tempo no instante `elapsed` (ms desde o inicio da animacao, ANTES do atraso).
// `iterations` -1 = infinito. O progresso devolvido e o da iteracao corrente, ja dirigido pela direcao
// (reverse/alternate), ANTES da funcao de easing do trecho.
export function ntuiWebMotionSample(
  elapsed: number,
  duration: number,
  delay: number,
  iterations: number,
  direction: number,
  fill: number,
): void {
  const out = ntuiWebMotionSampleOut;
  const infinite = iterations < 0;
  const count = infinite ? 0 : iterations;
  const activeDuration = infinite ? 1e300 : duration * count;
  const activeTime = elapsed - delay;
  let phase = NTUI_WEB_MOTION_PHASE_ACTIVE;
  if (activeTime < 0) phase = NTUI_WEB_MOTION_PHASE_BEFORE;
  else if (!infinite && activeTime >= activeDuration) phase = NTUI_WEB_MOTION_PHASE_AFTER;
  // duracao zero: nao ha fase ativa; o instante do atraso ja e "depois"
  if (phase === NTUI_WEB_MOTION_PHASE_ACTIVE && duration <= 0) phase = NTUI_WEB_MOTION_PHASE_AFTER;
  out[0] = phase;
  let iteration = 0;
  let progress = 0;
  if (phase === NTUI_WEB_MOTION_PHASE_BEFORE) {
    if (fill !== 2 && fill !== 3) {
      out[1] = 0;
      out[2] = -1;
      return;
    }
    iteration = 0;
    progress = 0;
  } else if (phase === NTUI_WEB_MOTION_PHASE_ACTIVE) {
    const overall = activeTime / duration;
    iteration = Math.floor(overall);
    progress = overall - iteration;
  } else {
    if (fill !== 1 && fill !== 3) {
      out[1] = 0;
      out[2] = -1;
      return;
    }
    if (infinite) {
      out[1] = 0;
      out[2] = -1;
      return;
    }
    if (count === 0) {
      iteration = 0;
      progress = 0;
    } else if (count - Math.floor(count) === 0) {
      iteration = count - 1;
      progress = 1;
    } else {
      iteration = Math.floor(count);
      progress = count - Math.floor(count);
    }
  }
  out[1] = iteration;
  out[2] = ntuiWebMotionDirected(progress, iteration, direction);
}

function ntuiWebMotionDirected(progress: number, iteration: number, direction: number): number {
  const odd = iteration - Math.floor(iteration / 2) * 2 === 1;
  if (direction === 1) return 1 - progress;
  if (direction === 2) return odd ? 1 - progress : progress;
  if (direction === 3) return odd ? progress : 1 - progress;
  return progress;
}
