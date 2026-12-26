/**
 * Lane inteira INLINE para aritmetica, comparacao e coercao de numero.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 * (contratos de manutencao e paridade)
 *
 * Problema que este modulo resolve: `a + b` com tipo desconhecido (o caso normal
 * em codigo real) era emitido como CHAMADA a `ntsc_number_add_runtime`, e a
 * chamada custa muito mais que a conta. Um quadro do app `pos-poc` no host
 * faz ~832 mil operacoes aritmeticas/comparacoes e ~2,5 milhoes de chamadas a
 * `ntsc_value_to_double`. Cada `x + 1` saia com ~66 instrucoes: 7 push + 7 pop de
 * temps caller-saved, `bl add_runtime` (que por sua vez chama value_to_double
 * DUAS vezes e from_f64), mais outro push/pop e `bl normalize_int_runtime`.
 * Medicao e metodo em
 * `documentation/history/2026-08-22-lane-inteira-inline-no-emissor.md`.
 *
 * Conserto: emitir INLINE o caminho de inteiro taggeado — que e o caso real em
 * >99% das operacoes de layout — e cair na chamada de runtime so quando os
 * operandos nao sao inteiros taggeados (numero fracionario boxeado, string,
 * imediato) ou quando saem da faixa em que a conta inteira exata e IDENTICA a
 * aritmetica de double que o helper faria (ver `taggedOperandBits`).
 *
 * Contrato de representacao (o que torna o teste barato): o Value de inteiro
 * taggeado e `(n << 3) | 1` — bit 0 LIGADO. Todo o resto tem bit 0 zerado:
 * referencias de heap sao alinhadas a 8, e os imediatos (undefined 0x02,
 * null 0x0a, false 0x12, true 0x1a, NaN 0x22, +Inf 0x2a, -Inf 0x32) sao pares.
 * Logo `((a & b) & 1) === 1` decide "os DOIS sao inteiros taggeados" com duas
 * instrucoes, sem tocar em memoria.
 *
 * Este modulo NAO conhece IR: recebe registradores ja emitidos e callbacks para
 * o caminho lento. Quem decide QUANDO usar a lane e o `expr.ts`.
 */
import type { EmitterContext } from "./context.ts";

/**
 * Interruptor global. `NTSC_INLINE_NUMBER_FASTPATH=0` desliga a lane inteira e a
 * emissao volta a ser byte-identica a de antes deste modulo existir — serve para
 * bissectar um miscompile suspeito sem reverter commit.
 */
export function inlineNumberFastPathEnabled(): boolean {
  return process.env.NTSC_INLINE_NUMBER_FASTPATH !== "0";
}

export interface GuardedIntFastPathOptions {
  /** Value da esquerda (registrador ja emitido). */
  readonly left: string;
  /** Value da direita (registrador ja emitido). */
  readonly right: string;
  /**
   * Registrador de resultado. E usado como RASCUNHO do teste de guarda antes do
   * desvio — os dois caminhos escrevem o resultado nele depois.
   */
  readonly dest: string;
  /** Verdadeiro quando o operando e provadamente um inteiro taggeado (literal). */
  readonly leftIsTaggedInt: boolean;
  readonly rightIsTaggedInt: boolean;
  /** Prefixo do label (so aparece no .s, ajuda a ler o dump). */
  readonly labelPrefix: string;
  /** Emite o caminho de runtime, deixando o resultado em `dest`. */
  readonly emitSlow: () => void;
  /**
   * Emite o caminho inteiro inline, deixando o resultado em `dest`. Recebe o
   * label do caminho lento para poder DESISTIR no meio (transbordo do payload).
   */
  readonly emitFast: (slowLabel: string) => void;
}

/**
 * Emite:
 *
 *     and   dest, left, right      ; so quando os dois sao desconhecidos
 *     and   dest, dest, #1
 *     cbnz  dest, .fast
 *   .slow:
 *     <emitSlow()>
 *     b     .done
 *   .fast:
 *     <emitFast(.slow)>
 *   .done:
 *
 * O caminho lento fica no fallthrough de proposito: assim o caminho RAPIDO
 * termina em `.done` sem salto extra (o desvio da guarda ja o levou ate la).
 */
export function emitGuardedIntFastPath(
  ctx: EmitterContext,
  options: GuardedIntFastPathOptions,
): void {
  // `dest` e rascunho da guarda E do resultado; se ele for o MESMO registrador de
  // um dos operandos, a lane nao pode rodar. No x86_64 as operacoes de tres
  // enderecos viram `mov dst,a; op dst,b` (arch/x86_64.ts), entao
  // `and dest, left, right` com dest === right destroi `right` antes de le-lo — a
  // guarda passaria a testar so um lado e o caminho rapido rodaria sobre um Value
  // que talvez nem seja inteiro. Alias e possivel de verdade: `dest` vem de um
  // `ctx.asm.temp()` cru e o pool RECICLA registradores vivos quando satura (o
  // pool do x86_64 tem 4 slots). Na duvida, so o caminho lento.
  if (options.dest === options.left || options.dest === options.right) {
    options.emitSlow();
    return;
  }
  const id = ctx.ifLabelCounter++;
  const slowLabel = `.L_${options.labelPrefix}_slow_${id}`;
  const fastLabel = `.L_${options.labelPrefix}_fast_${id}`;
  const doneLabel = `.L_${options.labelPrefix}_done_${id}`;

  if (options.leftIsTaggedInt && options.rightIsTaggedInt) {
    ctx.asm.jump(fastLabel);
  } else {
    if (options.leftIsTaggedInt) {
      ctx.asm.andImm(options.dest, options.right, 1);
    } else if (options.rightIsTaggedInt) {
      ctx.asm.andImm(options.dest, options.left, 1);
    } else {
      ctx.asm.and(options.dest, options.left, options.right);
      ctx.asm.andImm(options.dest, options.dest, 1);
    }
    ctx.asm.jumpIfNonZero(options.dest, fastLabel);
  }

  ctx.asm.emitLabel(slowLabel);
  options.emitSlow();
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(fastLabel);
  options.emitFast(slowLabel);
  ctx.asm.emitLabel(doneLabel);
}

/**
 * Quantos bits (COM sinal) a PALAVRA TAGGEADA de um operando pode ocupar para
 * que a lane inteira inline produza exatamente o mesmo bit que o helper de
 * runtime produziria.
 *
 * Duas restricoes, e vale a mais apertada:
 *
 * 1. PARIDADE COM DOUBLE. `ntsc_number_*_runtime` calcula `double(x) op double(y)`:
 *    `number` de TypeScript E double. Um resultado inteiro exato acima de 2^53
 *    seria MAIS preciso que o JavaScript — divergencia silenciosa, a classe de
 *    bug que mais custou tempo neste compilador. Com a palavra taggeada (8v+1)
 *    limitada a 55 bits com sinal, |v| <= 2^51 e |x+y| <= 2^52: os dois
 *    operandos E o resultado sao exatamente representaveis em double, logo
 *    `fl(double(x) op double(y)) === x op y`.
 * 2. CABER NO PAYLOAD. No armv7 o payload taggeado tem 29 bits; com a palavra
 *    limitada a 31 bits com sinal, |v| <= 2^27 e a soma cabe em 2^28 — dentro do
 *    payload, sem precisar de teste de transbordo no resultado.
 *
 * Limitar os OPERANDOS (em vez de checar o resultado) e o que permite fazer a
 * conta direto na palavra taggeada, sem destaggear e sem registrador extra —
 * decisivo no armv7, onde o pool tem 5 temps e a lane com dois rascunhos
 * estourava ("temp allocation exhausted").
 */
export function taggedOperandBits(wordSize: 4 | 8): number {
  return Math.min(wordSize * 8 - 1, 55);
}

/**
 * `dest = left <op> right` direto na palavra TAGGEADA, com bailout para
 * `slowLabel` quando algum operando sai da faixa de `taggedOperandBits`.
 *
 * Identidades usadas (tag de inteiro = `(v << 3) | 1`):
 *
 *     (8x+1) + (8y+1) - 1 = 8(x+y) + 1
 *     (8x+1) - (8y+1) + 1 = 8(x-y) + 1
 *
 * Ou seja: nenhum destag, nenhum retag, e `dest` e o UNICO registrador escrito
 * (ele serve de rascunho dos dois testes de faixa antes de receber o resultado).
 */
export function emitTaggedIntArith(
  ctx: EmitterContext,
  params: {
    readonly op: "add" | "sub";
    readonly left: string;
    readonly right: string;
    readonly dest: string;
    readonly slowLabel: string;
    /** Operando provadamente dentro da faixa (literal inteiro pequeno). */
    readonly leftInRange?: boolean;
    readonly rightInRange?: boolean;
  },
): void {
  const wordBits = ctx.asm.wordSize * 8;
  const shift = wordBits - taggedOperandBits(ctx.asm.wordSize);
  const checkRange = (reg: string): void => {
    ctx.asm.shlImm(params.dest, reg, shift);
    ctx.asm.shrImm(params.dest, params.dest, shift);
    ctx.asm.branchCmp(params.dest, reg, "strictNe", params.slowLabel);
  };
  if (params.leftInRange !== true) checkRange(params.left);
  if (params.rightInRange !== true) checkRange(params.right);
  if (params.op === "add") {
    ctx.asm.add(params.dest, params.left, params.right);
    ctx.asm.addImm(params.dest, params.dest, -1);
  } else {
    ctx.asm.sub(params.dest, params.left, params.right);
    ctx.asm.addImm(params.dest, params.dest, 1);
  }
}

/**
 * Guarda da lane inteira para UM valor: cai em `slowLabel` a menos que `value`
 * seja um inteiro taggeado cujo payload seja exatamente representavel em double
 * (mesmo criterio de `taggedOperandBits`, pelo mesmo motivo: o helper de
 * runtime passa por `ntsc_value_to_double`, e acima de 2^53 essa conversao
 * arredonda). Cai POR FALLTHROUGH no caminho rapido.
 *
 * `scratch` e clobberado; nao pode ser `value`.
 */
export function emitExactTaggedIntGuard(
  ctx: EmitterContext,
  params: {
    readonly value: string;
    readonly scratch: string;
    readonly slowLabel: string;
    readonly labelPrefix: string;
  },
): void {
  const wordBits = ctx.asm.wordSize * 8;
  const id = ctx.ifLabelCounter++;
  const taggedLabel = `.L_${params.labelPrefix}_tagged_${id}`;
  ctx.asm.andImm(params.scratch, params.value, 1);
  ctx.asm.jumpIfNonZero(params.scratch, taggedLabel);
  ctx.asm.jump(params.slowLabel);
  ctx.asm.emitLabel(taggedLabel);
  if (wordBits > taggedOperandBits(ctx.asm.wordSize)) {
    // A palavra taggeada tem de caber na mesma faixa exata dos operandos
    // aritmeticos: acima dela `ntsc_value_to_double` arredonda e o resultado
    // de ToInt32/ToUint32 muda.
    const shift = wordBits - taggedOperandBits(ctx.asm.wordSize);
    ctx.asm.shlImm(params.scratch, params.value, shift);
    ctx.asm.shrImm(params.scratch, params.scratch, shift);
    ctx.asm.branchCmp(params.scratch, params.value, "strictNe", params.slowLabel);
  }
}
